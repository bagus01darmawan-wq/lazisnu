async function main() {
  const port = process.env.WA_GATEWAY_PORT ?? '3100';
  const token = process.env.WA_GATEWAY_TOKEN;
  const environment = process.env.WA_GATEWAY_MONITOR_ENV;
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
      !token || !/^[A-Za-z0-9_-]{43}$/.test(token) || (environment !== 'staging' && environment !== 'production')) {
    throw new Error('Invalid exporter configuration');
  }
  const response = await fetch(`http://127.0.0.1:${port}/v1/ops/metrics`, {
    headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(5_000),
  });
  if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('text/plain') || !response.body) {
    throw new Error('Metrics unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1_048_576) throw new Error('Metrics exceed size limit');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const metrics = Buffer.concat(chunks, bytes).toString('utf8');
  if (!metrics.startsWith(`lazisnu_wa_gateway_snapshot_timestamp_seconds{environment="${environment}"} `)) {
    throw new Error('Invalid gateway metrics');
  }
  process.stdout.write(metrics);
}

main().catch(() => {
  // No URL, secrets, exception body, or partial metrics in stderr.
  process.stderr.write('Gateway metrics unavailable.\n');
  process.exitCode = 1;
});
