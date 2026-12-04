import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('four processes deliver and replay real-time events for accepted ticket changes', { timeout: 15000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'help-queue-'));

  t.after(() => rm(directory, { recursive: true, force: true }));

  const abort = AbortSignal.timeout(10000);

  async function start(name, variables = {}) {
    const script = fileURLToPath(new URL('../services/' + name + '.js', import.meta.url));
    const child = fork(script, { env: { ...process.env, PORT: '0', ...variables } });
    t.after(async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    });
    const [{ address }] = await once(child, 'message', { signal: abort });
    const health = await fetch(address + '/health', { signal: abort });
    assert.equal((await health.json()).service, name);
    return address;
  }

  const tickets = await start('tickets', { QUEUE_FILE: join(directory, 'tickets.json') });
  const workflow = await start('workflow', { TICKETS_URL: tickets });
  const audit = await start('audit', { TICKETS_URL: tickets, AUDIT_FILE: join(directory, 'audit.json') });
  const realtime = await start('realtime', { AUDIT_URL: audit });
  assert.equal(new Set([tickets, workflow, audit, realtime]).size, 4);

  async function subscribe(after) {
    const response = await fetch(realtime + '/events', {
      headers: { 'Last-Event-ID': String(after) },
      signal: abort
    });
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    return {
      async next() {
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end === -1) {
            const chunk = await reader.read();
            assert.equal(chunk.done, false);
            buffer += chunk.value;
            continue;
          }
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = frame.split('\n').find(line => line.startsWith('data: '));
          if (data) return JSON.parse(data.slice(6));
        }
      },
      close: () => reader.cancel()
    };
  }

  const post = (url, body, headers = {}) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: abort
  });
  const stream = await subscribe(0);
  const submit = topic => post(tickets + '/tickets', { topic }, { 'Idempotency-Key': 'sample-request' });
  const created = await submit('Build error');
  assert.equal(created.status, 201);
  const ticket = await created.json();
  assert.equal((await submit('Build error')).status, 200);
  assert.equal((await submit('Different topic')).status, 409);
  assert.deepEqual(await stream.next(), { id: 1, type: 'ticket.created', ticket });

  const base = workflow + '/tickets/' + ticket.id;
  assert.equal((await post(base + '/resolve', { version: 1 })).status, 409);
  const claims = await Promise.all([post(base + '/claim', { version: 1 }), post(base + '/claim', { version: 1 })]);
  assert.deepEqual(claims.map(response => response.status).sort(), [200, 412]);
  const claimEvent = await stream.next();
  assert.equal(claimEvent.type, 'ticket.in_progress');
  assert.equal(claimEvent.id, 2);
  await stream.close();

  const resolved = await post(base + '/resolve', { version: 2 });
  assert.equal(resolved.status, 200);
  const finalTicket = await resolved.json();
  const resumed = await subscribe(claimEvent.id);
  const last = await resumed.next();
  assert.deepEqual(last, { id: 3, type: 'ticket.resolved', ticket: finalTicket });
  await resumed.close();

  const history = await (await fetch(audit + '/history?ticket=' + ticket.id, { signal: abort })).json();
  assert.deepEqual(history.map(event => event.id), [1, 2, 3]);
  const snapshot = await (await fetch(tickets + '/tickets', { signal: abort })).json();
  assert.deepEqual(snapshot, { revision: 3, tickets: [finalTicket] });
});
