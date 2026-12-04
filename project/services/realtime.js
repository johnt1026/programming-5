import { cursor, fail, listen, poll, request } from './http.js';

const audit = process.env.AUDIT_URL ?? 'http://127.0.0.1:3003';
const clients = new Set();

function send(client, frame) {
  if (!client.res.write(frame)) client.res.destroy();
}

poll(async () => {
  if (!clients.size) return;
  const subscribers = [...clients];
  const after = Math.min(...subscribers.map(client => client.after));
  const { status, data } = await request(audit + '/history?after=' + after);
  if (status !== 200) return;
  for (const client of subscribers) {
    if (!clients.has(client)) continue;
    for (const event of data) {
      if (event.id <= client.after) continue;
      send(client, 'id: ' + event.id + '\nevent: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n');
      client.after = event.id;
      if (client.res.destroyed) break;
    }
  }
});

listen('realtime', Number(process.env.PORT ?? 3004), async (req, res, url) => {
  if (req.method !== 'GET' || url.pathname !== '/events') fail(404, 'Route not found');
  if (clients.size >= 32) fail(503, 'Event stream capacity reached');
  const after = cursor(req.headers['last-event-id'] ?? url.searchParams.get('after'));
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive'
  });
  const client = { res, after };
  const timer = setInterval(() => send(client, ': heartbeat\n\n'), 15000);
  res.once('close', () => {
    clearInterval(timer);
    clients.delete(client);
  });
  clients.add(client);
  send(client, ': connected\n\n');
});
