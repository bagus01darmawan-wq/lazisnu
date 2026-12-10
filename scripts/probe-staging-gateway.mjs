// Executed inside staging containers with `node --input-type=module - < script`.
// Print only fixed probe names and outcomes; never print tokens or responses.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

async function request(fetcher, url, token, { expectTransport = false, expectedStatus } = {}) {
  try {
    const response = await fetcher(url, {
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (expectedStatus !== undefined) {
      await response.body?.cancel().catch(() => {});
      return response.status === expectedStatus;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return false;
    }
    if (expectTransport) {
      const status = await response.json();
      return status?.status === 'available' && status?.whatsapp === 'experimental';
    }
    await response.body?.cancel().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function probe(role, env = process.env, fetcher = fetch) {
  if (role === 'gateway') {
    const token = env.WA_GATEWAY_DIRECTORY_TOKEN;
    const scoped = env.WA_GATEWAY_QUEUE_TOKEN;
    const admin = env.WA_GATEWAY_TOKEN;
    return {
      gateway_health: await request(fetcher, 'http://127.0.0.1:3100/health/live'),
      backend_ready: await request(fetcher, 'http://127.0.0.1:4001/health/ready'),
      gateway_directory: TOKEN.test(token ?? '') && await request(fetcher, 'http://127.0.0.1:4001/v1/internal/whatsapp-gateway/branches', token),
      ...(scoped === undefined ? {} : {
        gateway_queue_scope: TOKEN.test(scoped) && TOKEN.test(admin ?? '') && scoped !== admin && scoped !== token &&
          await request(fetcher, 'http://127.0.0.1:3100/v1/status', scoped, { expectTransport: true }) &&
          await request(fetcher, 'http://127.0.0.1:3100/v1/branches', scoped, { expectedStatus: 403 }),
      }),
    };
  }
  if (role === 'consumer') {
    const token = env.WA_GATEWAY_QUEUE_TOKEN;
    const valid = env.WA_GATEWAY_QUEUE_URL === 'http://127.0.0.1:3100' && TOKEN.test(token ?? '');
    return {
      gateway_queue: valid && await request(fetcher, 'http://127.0.0.1:3100/v1/status', token, { expectTransport: true }),
    };
  }
  return { invalid_role: false };
}

if (process.argv[1] === '-') {
  const results = await probe(process.argv[2]);
  for (const [name, passed] of Object.entries(results)) console.log(`${name}=${passed ? 'ok' : 'failed'}`);
  if (Object.values(results).some((passed) => !passed)) process.exitCode = 1;
}
