import { openQueue } from '../queue.js';
import { cursor, fail, json, listen, readJson } from './http.js';

const queue = openQueue(process.env.QUEUE_FILE || 'queue-data.json');
const publicTicket = ({ id, topic, status, version }) => ({ id, topic, status, version });
const ticketResponse = (res, status, ticket) =>
  json(res, status, publicTicket(ticket), { ETag: '"' + ticket.version + '"' });

listen('tickets', Number(process.env.PORT ?? 3001), async (req, res, url) => {
  const path = url.pathname;
  if (req.method === 'GET' && path === '/tickets') {
    const { revision, tickets } = queue.snapshot();
    return json(res, 200, { revision, tickets: tickets.map(publicTicket) });
  }
  if (req.method === 'GET' && path === '/changes') {
    const after = cursor(url.searchParams.get('after'));
    return json(res, 200, queue.snapshot().changes.filter(event => event.id > after).slice(0, 100));
  }
  if (req.method === 'POST' && path === '/tickets') {
    const key = req.headers['idempotency-key'];
    if (!key || !/^[a-zA-Z0-9_.-]{1,80}$/.test(key)) fail(400, 'Valid Idempotency-Key required');
    const { topic } = await readJson(req);
    if (typeof topic !== 'string' || !topic.trim() || topic.trim().length > 160) {
      fail(400, 'Topic must contain 1 to 160 characters');
    }
    const { ticket, created } = queue.create(topic.trim(), key);
    return ticketResponse(res, created ? 201 : 200, ticket);
  }
  const route = /^\/tickets\/([a-f0-9-]+)$/.exec(path);
  if (req.method === 'PATCH' && route) {
    const version = /^"([1-9]\d*)"$/.exec(req.headers['if-match'] ?? '');
    if (!version) fail(428, 'Supply If-Match with the quoted ticket version');
    const { status } = await readJson(req);
    if (status !== 'in_progress' && status !== 'resolved') fail(400, 'Invalid status value');
    return ticketResponse(res, 200, queue.transition(route[1], status, Number(version[1])));
  }
  fail(404, 'Route not found');
});
