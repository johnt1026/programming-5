import { fail, json, listen, readJson, request } from './http.js';

const tickets = process.env.TICKETS_URL ?? 'http://127.0.0.1:3001';
const statuses = { claim: 'in_progress', resolve: 'resolved' };

listen('workflow', Number(process.env.PORT ?? 3002), async (req, res, url) => {
  const route = /^\/tickets\/([a-f0-9-]+)\/(claim|resolve)$/.exec(url.pathname);
  if (req.method !== 'POST' || !route) fail(404, 'Route not found');
  const { version } = await readJson(req);
  if (!Number.isSafeInteger(version) || version < 1) fail(400, 'A positive ticket version is required');
  const [, id, command] = route;
  const result = await request(tickets + '/tickets/' + id, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'If-Match': '"' + version + '"' },
    body: JSON.stringify({ status: statuses[command] })
  });
  json(res, result.status, result.data, result.etag ? { ETag: result.etag } : {});
});
