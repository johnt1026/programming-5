# Lab Help Queue

Students submit requests for help during a programming lab. Lab assistants claim and resolve those requests. A connected client sees each change live and can resume the event stream after reconnecting.

## Course requirements

| Requirement | Implementation | How to verify |
| --- | --- | --- |
| Four microservices | Tickets, Workflow, Audit, and Realtime each run in a separate Node.js process with their own HTTP port and start command. | Start the project and check the four health endpoints below. |
| At least one real-time event | Realtime sends `ticket.created`, `ticket.in_progress`, and `ticket.resolved` over server-sent events (SSE). | Open the event stream before submitting a request. |
| Mermaid sequence diagram for the services | The diagram follows a claim through Workflow, Tickets, Audit, and Realtime to the listening client. | Open [Architecture](docs/architecture.md#sequence-claim-a-ticket-and-notify-listeners). |

## Run

Install Node.js 22 or later. From the `project` folder, run `npm start`. This starts all four processes with no package installation. Each service also has an independent start command for use in its own terminal.

| Service | Port | Independent start | Responsibility |
| --- | --- | --- | --- |
| Tickets | 3001 | `npm run start:tickets` | Owns ticket state and its durable change feed. |
| Workflow | 3002 | `npm run start:workflow` | Exposes claim and resolve commands and delegates version-checked updates to Tickets. |
| Audit | 3003 | `npm run start:audit` | Copies committed changes into its own durable, queryable history. |
| Realtime | 3004 | `npm run start:realtime` | Streams the audit events to clients and supports replay. |

Each service exposes `GET /health`. Ticket state and history use `queue-data.json` and `audit-data.json` in the working directory. Start with a fresh pair of files for an empty queue.

## Demo

1. Open [the ticket list](http://127.0.0.1:3001/tickets) in your browser.
2. In a separate PowerShell window, run `curl.exe -N http://127.0.0.1:3004/events`. The stream displays a connection comment and replays existing events before showing new ones.
3. In a third PowerShell window, run:

```powershell
$headers = @{ 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$ticket = Invoke-RestMethod 'http://127.0.0.1:3001/tickets' -Method Post `
  -Headers $headers -ContentType 'application/json' -Body '{"topic":"Help debugging my build"}'
$workflow = "http://127.0.0.1:3002/tickets/$($ticket.id)"
$claim = Invoke-RestMethod "$workflow/claim" -Method Post -ContentType 'application/json' `
  -Body (@{ version = $ticket.version } | ConvertTo-Json)
Invoke-RestMethod "$workflow/resolve" -Method Post -ContentType 'application/json' `
  -Body (@{ version = $claim.version } | ConvertTo-Json)
Invoke-RestMethod "http://127.0.0.1:3003/history?ticket=$($ticket.id)"
```

The subscriber receives three events with increasing IDs. The ticket list shows the final `resolved` status. The audit query shows all three transitions for the ticket.

## Test

Run `npm test` from `project/`. The integration test starts four child processes on separate dynamic ports with temporary data files. It checks all four health endpoints, streamed events, idempotent submission, simultaneous claims, invalid transitions, audit history, and replay using `Last-Event-ID`.

## Timeline

The week numbers are proposed course milestones.

| Week | Goal / Milestone | Verifiable Result |
| --- | --- | --- |
| 01 | Define the ticket lifecycle and persistence | [Ticket domain](queue.js) |
| 02 | Split the ticket, workflow, audit, and real-time responsibilities | [Service entry points](services/) |
| 03 | Demonstrate a live event and verify the full workflow | [Integration test](test/services.test.js), [sequence diagram](docs/architecture.md#sequence-claim-a-ticket-and-notify-listeners) |

## GitHub Projects

The [Programming 5 project board](https://github.com/users/johnt1026/projects/1) tracks work in Todo, In Progress, and Done.

## Additional documents

- [Architecture and decisions](docs/architecture.md)
