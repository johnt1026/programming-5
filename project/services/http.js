import { createServer } from 'node:http';

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export function json(res, status, value, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(value));
}

export async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'Use application/json');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      req.resume();
      fail(413, 'Request exceeds 4096 bytes');
    }
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail(400, 'Invalid JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Expected a JSON object');
  return data;
}

export async function request(url, options = {}) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(2000) });
    return { status: response.status, data: await response.json(), etag: response.headers.get('etag') };
  } catch {
    fail(503, 'Upstream service unavailable');
  }
}

export function listen(name, port, handler) {
  const server = createServer({ requestTimeout: 10000 }, async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, { service: name, status: 'up' });
      }
      await handler(req, res, url);
    } catch (error) {
      if (!error.status) console.error(error);
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy();
      json(res, error.status ?? 500, { error: error.status ? error.message : 'Internal server error' });
    }
  });
  server.listen(port, '127.0.0.1', () => {
    const address = 'http://127.0.0.1:' + server.address().port;
    console.log(name + ' ' + address);
    process.send?.({ address });
  });
  return server;
}

export function cursor(value) {
  if (value == null) return 0;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) fail(400, 'Invalid event cursor');
  return Number(value);
}

export function poll(work) {
  async function tick() {
    try {
      await work();
    } catch (error) {
      if (error.status !== 503) console.error(error);
    } finally {
      setTimeout(tick, 200).unref();
    }
  }
  void tick();
}
