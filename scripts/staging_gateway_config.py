#!/usr/bin/env python3
"""Validate resolved staging Compose configuration without printing secrets."""

import base64
import binascii
import hmac
import json
import re
import sys

TOKEN = re.compile(r"^[A-Za-z0-9_-]{43}$")


def _token(value):
    return isinstance(value, str) and TOKEN.fullmatch(value) is not None


def _key(value):
    if not isinstance(value, str):
        return None
    try:
        decoded = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        return None
    if len(decoded) != 32 or base64.b64encode(decoded).decode() != value:
        return None
    return decoded


def validate(config):
    try:
        services = config["services"]
        backend = services["backend-staging"]
        worker = services["worker-staging"]
        gateway = services["whatsapp-gateway-staging"]
        backend_env = backend["environment"]
        worker_env = worker["environment"]
        gateway_env = gateway["environment"]
        if not all(isinstance(env, dict) for env in (backend_env, worker_env, gateway_env)):
            return ["invalid_environment"]
    except (KeyError, TypeError):
        return ["invalid_compose"]

    errors = []
    admin = gateway_env.get("WA_GATEWAY_TOKEN")
    scoped = "WA_GATEWAY_QUEUE_TOKEN" in gateway_env
    queue = gateway_env.get("WA_GATEWAY_QUEUE_TOKEN") if scoped else admin
    directory = gateway_env.get("WA_GATEWAY_DIRECTORY_TOKEN")
    consumers = [backend_env, worker_env]
    if not _token(admin):
        errors.append("invalid_admin_token")
    if (
        not _token(queue)
        or (scoped and _token(admin) and hmac.compare_digest(queue, admin))
        or any(
            not _token(env.get("WA_GATEWAY_QUEUE_TOKEN"))
            or not hmac.compare_digest(queue, env["WA_GATEWAY_QUEUE_TOKEN"])
            for env in consumers
        )
    ):
        errors.append("queue_token_mismatch")
    if (
        not _token(directory)
        or not _token(backend_env.get("WA_GATEWAY_DIRECTORY_TOKEN"))
        or not hmac.compare_digest(directory, backend_env["WA_GATEWAY_DIRECTORY_TOKEN"])
        or (_token(queue) and hmac.compare_digest(directory, queue))
        or (_token(admin) and hmac.compare_digest(directory, admin))
    ):
        errors.append("directory_token_mismatch")
    if scoped and any(env.get("WA_GATEWAY_TOKEN") for env in consumers):
        errors.append("admin_token_in_consumer")
    if any(env.get("WA_GATEWAY_QUEUE_URL") != "http://127.0.0.1:3100" for env in consumers):
        errors.append("invalid_queue_url")
    if gateway_env.get("WA_GATEWAY_DIRECTORY_URL") != "http://127.0.0.1:4001":
        errors.append("invalid_directory_url")
    if gateway_env.get("WA_GATEWAY_EXPERIMENTAL_SOCKET") != "1":
        errors.append("invalid_socket_flag")
    if any(service.get("network_mode") != "service:backend-staging" for service in (worker, gateway)):
        errors.append("invalid_network_mode")
    session_key = _key(gateway_env.get("WA_SESSION_KEY"))
    dashboard_key = _key(gateway_env.get("WA_DASHBOARD_KEY"))
    if session_key is None or dashboard_key is None or hmac.compare_digest(session_key, dashboard_key):
        errors.append("invalid_storage_keys")
    return errors


def main():
    try:
        errors = validate(json.load(sys.stdin))
    except (ValueError, TypeError):
        errors = ["invalid_compose"]
    if errors:
        print("staging_gateway_config=failed " + ",".join(errors), file=sys.stderr)
        return 1
    print("staging_gateway_config=ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
