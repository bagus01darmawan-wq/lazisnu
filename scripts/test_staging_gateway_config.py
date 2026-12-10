import base64
import json
import os
import subprocess
import sys
import unittest

from staging_gateway_config import validate


def fixture():
    queue = "q" * 43
    directory = "d" * 43
    session_key = base64.b64encode(bytes(range(32))).decode()
    dashboard_key = base64.b64encode(bytes(range(1, 33))).decode()
    consumer = {
        "WA_GATEWAY_QUEUE_URL": "http://127.0.0.1:3100",
        "WA_GATEWAY_QUEUE_TOKEN": queue,
    }
    return {
        "services": {
            "backend-staging": {
                "environment": {**consumer, "WA_GATEWAY_DIRECTORY_TOKEN": directory}
            },
            "worker-staging": {
                "environment": dict(consumer),
                "network_mode": "service:backend-staging",
            },
            "whatsapp-gateway-staging": {
                "network_mode": "service:backend-staging",
                "environment": {
                    "WA_GATEWAY_TOKEN": queue,
                    "WA_GATEWAY_DIRECTORY_TOKEN": directory,
                    "WA_GATEWAY_DIRECTORY_URL": "http://127.0.0.1:4001",
                    "WA_GATEWAY_EXPERIMENTAL_SOCKET": "1",
                    "WA_SESSION_KEY": session_key,
                    "WA_DASHBOARD_KEY": dashboard_key,
                },
            },
        }
    }


class StagingGatewayConfigTest(unittest.TestCase):
    def test_valid_configuration(self):
        self.assertEqual(validate(fixture()), [])

    def test_scoped_queue_token_is_accepted_with_distinct_credentials(self):
        data = fixture()
        gateway = data["services"]["whatsapp-gateway-staging"]["environment"]
        gateway["WA_GATEWAY_TOKEN"] = "a" * 43
        gateway["WA_GATEWAY_QUEUE_TOKEN"] = "q" * 43
        self.assertEqual(validate(data), [])

    def test_explicit_queue_token_must_be_distinct_and_nonempty(self):
        for invalid in ("", "q" * 43, "d" * 43):
            with self.subTest(invalid=invalid):
                data = fixture()
                gateway = data["services"]["whatsapp-gateway-staging"]["environment"]
                gateway["WA_GATEWAY_QUEUE_TOKEN"] = invalid
                self.assertTrue(validate(data))

    def test_scoped_consumers_do_not_receive_an_admin_token(self):
        data = fixture()
        services = data["services"]
        services["whatsapp-gateway-staging"]["environment"].update(
            WA_GATEWAY_TOKEN="a" * 43, WA_GATEWAY_QUEUE_TOKEN="q" * 43
        )
        services["worker-staging"]["environment"]["WA_GATEWAY_TOKEN"] = "a" * 43
        self.assertEqual(validate(data), ["admin_token_in_consumer"])

    def test_directory_token_cannot_reuse_admin_with_scoped_queue(self):
        data = fixture()
        data["services"]["whatsapp-gateway-staging"]["environment"].update(
            WA_GATEWAY_TOKEN="d" * 43, WA_GATEWAY_QUEUE_TOKEN="q" * 43
        )
        self.assertEqual(validate(data), ["directory_token_mismatch"])

    def test_mismatched_worker_token_is_rejected_without_exposing_it(self):
        data = fixture()
        secret = "x" * 43
        data["services"]["worker-staging"]["environment"]["WA_GATEWAY_QUEUE_TOKEN"] = secret
        self.assertIn("queue_token_mismatch", validate(data))
        script = os.path.join(os.path.dirname(__file__), "staging_gateway_config.py")
        result = subprocess.run(
            [sys.executable, script], input=json.dumps(data), text=True, capture_output=True, check=False
        )
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(secret, result.stdout + result.stderr)
        self.assertNotIn("q" * 43, result.stdout + result.stderr)

    def test_invalid_directory_or_shared_token_is_rejected(self):
        data = fixture()
        gateway = data["services"]["whatsapp-gateway-staging"]["environment"]
        gateway["WA_GATEWAY_DIRECTORY_TOKEN"] = "q" * 43
        self.assertIn("directory_token_mismatch", validate(data))

    def test_network_flag_and_storage_keys_are_checked(self):
        data = fixture()
        services = data["services"]
        services["worker-staging"]["network_mode"] = "bridge"
        gateway = services["whatsapp-gateway-staging"]["environment"]
        gateway["WA_GATEWAY_EXPERIMENTAL_SOCKET"] = "0"
        gateway["WA_DASHBOARD_KEY"] = gateway["WA_SESSION_KEY"]
        self.assertEqual(
            set(validate(data)),
            {"invalid_network_mode", "invalid_socket_flag", "invalid_storage_keys"},
        )

    def test_missing_configuration_fails_closed(self):
        self.assertEqual(validate({}), ["invalid_compose"])


if __name__ == "__main__":
    unittest.main()
