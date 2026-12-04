import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const nextStatus = { waiting: 'in_progress', in_progress: 'resolved' };

export class QueueError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function openQueue(path) {
  let state = { revision: 0, tickets: [], changes: [] };
  try {
    state = JSON.parse(readFileSync(path, 'utf8'));
    state.changes ??= [];
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  function commit(tickets, ticket, type) {
    const revision = state.revision + 1;
    const { id, topic, status, version } = ticket;
    const event = { id: revision, type, ticket: { id, topic, status, version } };
    const next = { revision, tickets, changes: [...state.changes, event] };
    writeFileSync(path + '.tmp', JSON.stringify(next), 'utf8');
    renameSync(path + '.tmp', path);
    state = next;
  }

  return {
    snapshot() {
      return state;
    },
    create(topic, key) {
      const existing = state.tickets.find(ticket => ticket.key === key);
      if (existing) {
        if (existing.topic !== topic) throw new QueueError(409, 'Key already used for a different topic');
        return { ticket: existing, created: false };
      }
      const ticket = { id: randomUUID(), key, topic, status: 'waiting', version: 1 };
      commit([...state.tickets, ticket], ticket, 'ticket.created');
      return { ticket, created: true };
    },
    transition(id, status, version) {
      const current = state.tickets.find(ticket => ticket.id === id);
      if (!current) throw new QueueError(404, 'Ticket not found');
      if (current.version !== version) throw new QueueError(412, 'Ticket version changed');
      if (nextStatus[current.status] !== status) throw new QueueError(409, 'Invalid status transition');
      const updated = { ...current, status, version: version + 1 };
      commit(state.tickets.map(ticket => ticket.id === id ? updated : ticket), updated, 'ticket.' + status);
      return updated;
    }
  };
}
