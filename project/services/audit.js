import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { cursor, fail, json, listen, poll, request } from './http.js';

const tickets = process.env.TICKETS_URL ?? 'http://127.0.0.1:3001';
const file = process.env.AUDIT_FILE || 'audit-data.json';
let history = [];
try {
  history = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

poll(async () => {
  const after = history.at(-1)?.id ?? 0;
  const { status, data } = await request(tickets + '/changes?after=' + after);
  if (status !== 200 || !data.length) return;
  const next = history.concat(data);
  writeFileSync(file + '.tmp', JSON.stringify(next));
  renameSync(file + '.tmp', file);
  history = next;
});

listen('audit', Number(process.env.PORT ?? 3003), async (req, res, url) => {
  if (req.method !== 'GET' || url.pathname !== '/history') fail(404, 'Route not found');
  const after = cursor(url.searchParams.get('after'));
  const ticket = url.searchParams.get('ticket');
  json(res, 200, history.filter(event => event.id > after && (!ticket || event.ticket.id === ticket)).slice(0, 100));
});
