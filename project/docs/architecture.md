# Lab Help Queue architecture

## Service boundaries

Tickets owns ticket IDs, lifecycle state, version checks, and idempotency keys. It commits the new state and a numbered change record together to one local file. Workflow offers assistant-oriented commands and calls Tickets with the current version. Audit reads the committed changes over HTTP and persists its own history for querying and replay. Realtime reads that history over HTTP and pushes new records to connected SSE clients. Each service has a separate process and HTTP port. Tickets and Audit each own a separate file.

## Sequence: claim a ticket and notify listeners

```mermaid
sequenceDiagram
    actor Assistant
    participant Workflow
    participant Tickets
    participant Audit
    participant Realtime
    actor Listener

    Listener->>Realtime: GET /events
    Realtime-->>Listener: Open SSE stream
    Assistant->>Workflow: POST /tickets/{id}/claim with version 1
    Workflow->>Tickets: PATCH /tickets/{id} with If-Match "1"
    Tickets->>Tickets: Commit status and ticket.in_progress event
    Tickets-->>Workflow: 200 with ticket version 2
    Workflow-->>Assistant: 200 with claimed ticket
    Audit->>Tickets: GET /changes?after=lastSavedId
    Tickets-->>Audit: Committed change records
    Audit->>Audit: Persist history and advance cursor
    Realtime->>Audit: GET /history?after=lastDeliveredId
    Audit-->>Realtime: New history records
    Realtime-->>Listener: SSE ticket.in_progress with event ID
```

The audit and real-time services poll every 200 ms. The diagram shows one successful iteration after the ticket commit. If two assistants submit the same version, Tickets accepts the first claim and returns HTTP 412 for the stale version. Only the accepted claim creates an event.

## Architecture decisions

### ADR 001 — Keep ticket invariants in one service

Tickets owns the state machine and version checks. Workflow can expose distinct user commands while Tickets enforces consistent state changes. Each update uses one atomic file replacement for the ticket and event feed. This supports a single Tickets process with a local data file.

### ADR 002 — Read committed changes by cursor

Audit saves each batch before serving it. After a temporary Tickets outage, Audit polls again from the last saved event ID. The real-time service can replay directly from Audit when a client reconnects with `Last-Event-ID`. The HTTP-only design avoids a broker dependency for this lab-sized demo. It introduces short propagation delay, and the local files retain history without automatic compaction.

### ADR 003 — Use SSE for the client connection

Clients submit commands over HTTP and receive one-way updates through SSE. An event contains its ID, type, and ticket data. A reconnecting client can use the event ID to resume and deduplicate. The demo binds to loopback and assumes a single trusted machine.
