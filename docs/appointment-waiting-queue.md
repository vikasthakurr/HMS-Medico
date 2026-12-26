# Implementation plan for the appointment waiting queue

[Issue #1](https://github.com/vikasthakurr/HMS-Medico/issues/1) · Implemented locally · Appointment module

When several patients request the same doctor and time, confirm the first booking and save the rest in first-in, first-out (FIFO) order. When a cancellation or successful reschedule frees the slot, automatically schedule the earliest eligible patient. Keep that patient's original appointment ID.

## Expected behavior

For the same doctor and the same future 10:00–10:30 slot, requests arrive in order A, B, C.

| Event | Scheduled | Waiting in order | API result |
| --- | --- | --- | --- |
| A books | A | — | `201` with `scheduled` |
| B books | A | B | `201` with `waiting`, position 1 |
| C books | A | B, C | `201` with `waiting`, position 2 |
| B repeats the request | A | B, C | `409` with no new record |
| A cancels | B | C | `200`, B keeps the same ID |
| C leaves the queue | B | — | `200`, B stays scheduled |

The intentional API change affects new bookings that conflict with another patient's visit. [The controller](../src/modules/appointments/controllers/appointmentController.js) previously returned `409`. It now returns the saved waiting appointment in the existing `{ status, message, data: { appointment } }` response. Clients must check `data.appointment.status` before displaying a confirmation.

### Compatibility decisions

- Keep `scheduled` as the issue's confirmed state. Add only `waiting`. Preserve existing IDs, status values, routes, authentication, role checks, pagination and error formatting.
- Define an exact slot by doctor, calendar day, start time and end time. A duplicate is the same patient requesting the same exact slot while already scheduled or waiting. A cancelled request can rejoin at the back.
- Preserve the existing inclusive overlap check. For example, 10:00–10:30 conflicts with 10:30–11:00. Changing that rule is a separate decision.
- Apply strict FIFO to identical slots. For different overlapping intervals, consider requests in arrival order and schedule only those whose full interval is free. A blocked interval must not stall an unrelated visit.
- Treat cancellation and successful rescheduling of a scheduled visit as releases. Completing a visit or recording a no-show closes the visit. Neither action should automatically book another patient into an elapsed time. Skip past start times during promotion.
- Keep waiting records in MongoDB alongside appointments. No new public endpoint, external queue broker, notification workflow or changes to other clinical modules are required.

## Implementation steps

### 1. Characterize the existing behavior

- [x] Add `test/appointmentQueue.test.js` using `node:test`, strict assertions and the authenticated HTTP test pattern in [operations.test.js](../test/operations.test.js). Cover successful booking, date filtering, inclusive overlaps, failed rescheduling, cancellation, staff status updates and permissions.
- [x] Extract the shared day and overlap calculations from booking, listing and rescheduling. Use the same calendar-day interpretation for reads, writes, duplicate checks and promotion. Verify date-only input, timestamps and existing [seed data](../src/seed/demoData.js) under UTC and Asia/Kolkata. Avoid shifting existing visits across days.

### 2. Persist waiting requests and enforce uniqueness

- [x] Extend [Appointment.js](../src/modules/appointments/models/Appointment.js) with `waiting` and a server-assigned `queuedAt` date. Require it for waiting records only. Keep `scheduled` as the default. Existing records without `queuedAt` must remain readable.
- [x] Keep the existing unique scheduled index on `doctorId, date, startTime`. Add a named unique index on `doctorId, date, startTime, endTime, patientId` restricted to scheduled and waiting records. Use a canonical day value for new writes and audit legacy timestamps before relying on date equality.
- [x] Add an index for scanning waiting requests by `doctorId, date, queuedAt, _id`. Sort oldest first and use `_id` to break timestamp ties. Compute the one-based `queuePosition` for waiting responses from earlier waiting records for the exact slot, across all pages. Batch list calculations. Positions can change after each mutation.
- [x] Keep `status`, `queuedAt` and `queuePosition` under server control in [appointmentValidator.js](../src/modules/appointments/validators/appointmentValidator.js). Keep the staff status allowlist unchanged. Check the stored status in the controller as well.

### 3. Coordinate competing writes

The scheduled index only catches equal start times. Two overlapping requests with different start times can both pass a read followed by a write. The [local database launcher](../scripts/start-local-db.mjs) starts standalone MongoDB, and [Vercel](../README.md#deploying-to-vercel) can serve requests from separate instances.

- [x] Add a module-local `services/appointmentQueueService.js` for shared scheduling operations. Keep HTTP handling in the controller. Use a MongoDB coordination document per doctor, keyed by doctor ID, so rescheduling across dates needs only one lock. Different doctors can proceed independently.
- [x] Acquire ownership atomically with a unique request token. Bound retries, re-read the appointment under ownership and release only the matching token in `finally`. Return a retryable `503` on contention timeout. Never treat lock contention as proof the slot is occupied.
- [x] Record the appointment ID, original day, interval and intended change in the coordination document before releasing a slot. Clear this pending change only after promotion succeeds. If promotion fails after a committed release, retain the pending change when unlocking. Reconcile it before the next write for that doctor, including retries of the same cancellation. A replay must verify the original change committed before promoting anyone.
- [x] Provide a recovery command for interrupted operations. For an abandoned lock, confirm the old worker has stopped before replacing its token with a conditional update. A timeout alone is insufficient. Re-read the schedule, reconcile any committed release and unlock. Make repeated runs safe. Test this on standalone MongoDB and document that a hard crash can temporarily block writes for the affected doctor until recovery.
- [x] Distinguish unique-index errors by index or key pattern. Return `409` for an active duplicate. On a scheduled-slot collision, recheck availability and queue a distinct booking once. Propagate unrelated errors through the existing error handler.

### 4. Wire up the existing appointment routes

Use the existing [routes](../src/modules/appointments/routes/appointmentRoutes.js) under `/api/appointments`. Run all schedule-changing operations through the same coordination path.

| Operation | Controller behavior |
| --- | --- |
| `POST /` | Resolve pending releases first. Check for an active duplicate, then create one scheduled or waiting record. Return a distinct message for each outcome. |
| `GET /` and `GET /:id` | Include waiting records in unfiltered results. Support the existing `?status=waiting` filter and return the current position for waiting records. Preserve existing list ordering and totals. |
| `PUT /:id/cancel` | Cancelling a waiting record only removes it from the queue. Cancelling a scheduled record triggers promotion. Keep the existing response for repeat cancellation. |
| `PUT /:id/reschedule` | Keep scheduled-only rescheduling. Check the destination first, excluding the current record. On conflict return `409` and leave the original visit intact. After a successful move, reconcile the original day against the updated schedule. |
| `PUT /:id/status` | Reject manual changes to waiting records. When restoring a visit to `scheduled`, check availability and waiting priority. Keep existing staff permissions and notes handling. |

**Promotion algorithm** — Read the doctor's scheduled visits and waiting requests for the released day. Visit waiting requests in FIFO order. Skip elapsed or still-conflicting intervals. Conditionally update each eligible record from `waiting` to `scheduled` and add it to the occupied intervals before checking the next request. Re-read on a failed conditional write. A long cancellation can free several mutually compatible visits.

For example, B wants 10:15–10:45 and is blocked by A at 10:00–10:30 and C at 10:40–11:00. Cancelling A alone must leave B waiting. Cancelling C then allows B to be scheduled.

### 5. Update the appointment UI and API documentation

- [x] In [public/app.js](../public/app.js), add the waiting filter, show a text badge with position, and offer **Leave queue** through the existing cancellation endpoint. Hide reschedule and staff status controls on waiting rows. Add styling in [public/styles.css](../public/styles.css) if needed.
- [x] Show the booking response message for appointment creation so patients know whether the visit is confirmed. Keep the generic success message for other forms. Refresh the affected list or patient chart after a mutation.
- [x] Verify the overview and [today's visits](../public/workspace.js) still filter by `scheduled`. A waiting request must not count as a confirmed visit.
- [x] Update the [README appointment API table](../README.md#appointments-apiappointments) with both `201` outcomes, duplicate behavior, the waiting filter and automatic promotion.

## Verification and rollout

| Test | Required result |
| --- | --- |
| A, B, C sequence above and repeated cancellations | Exactly one scheduled patient per exact slot, stable IDs and correct positions after each change |
| Multiple doctors, days, touching boundaries and partial overlaps | Independent schedules, existing overlap rules and earliest eligible promotion |
| Failed and successful moves, including a change of day | Failed move preserves the original booking and queue. Successful move releases only the old interval. |
| 50 distinct concurrent requests for one slot | One scheduled, 49 waiting, no lost or duplicate records |
| Same patient retries concurrently | One active record, all duplicate attempts return `409` |
| Cancellation races a new booking or another cancellation | Existing eligible waiter wins once. A later request cannot jump the queue. |
| Failure after cancellation, then a retry or a new booking | The pending release is reconciled first. The original waiter gets the slot once. |
| Worker killed between release and promotion | Run recovery twice. Only one promotion occurs, FIFO survives and the doctor accepts new writes. |
| Existing records, filters, dashboard, patient chart and staff actions | Legacy records still work. Waiting records never appear as confirmed visits. |

- [x] Run `npm test` and extend [frontend.test.js](../test/frontend.test.js) for waiting actions, messages and filters. Run the race and restart tests against a disposable MongoDB database with indexes ready and two independent application instances. Mocks alone cannot verify these guarantees.
- [x] Configure the database suite explicitly in [CI](../.github/workflows/ci.yml), which currently runs Node tests without a MongoDB service. Keep the regular test suite usable without a local database.
- [ ] Before enabling queue writes in a deployed environment, audit inconsistent dates and duplicate active slots, resolve conflicts without silently deleting records, and verify the indexes exist. Deploy compatible readers and writers together. Smoke-test the A, B, C sequence through the UI.
- [ ] If rolling back, stop new queue admissions, retain waiting records and keep promotion available until outstanding requests are reconciled. Avoid reverting directly to a controller that ignores waiting patients.

**Done when** the acceptance cases pass against MongoDB, the existing suite passes, and the UI clearly distinguishes a waiting request from a scheduled visit.

## Operating the queue

### Prepare an existing installation

Use the same server time zone on every writer. A date-only input or UTC midnight represents a calendar day, as in the demo data. Other timestamps use the server's local day. New visits store the day at UTC midnight. Start and end times remain local wall-clock values. Use MongoDB 8.x as in CI for the partial indexes.

1. Point `MONGODB_URI` at the intended database. Run `node scripts/appointment-queue.mjs audit` before enabling writes. The audit is read-only. It reports record IDs for noncanonical dates, missing queue timestamps, duplicate active requests and conflicting scheduled intervals. It exits nonzero on findings or missing indexes.
2. Review flagged records with the scheduling team. Do not delete appointments or silently move patients between dates. For a new installation, missing indexes are expected before the first connection.
3. Keep old writers offline while the updated app connects and Mongoose builds the declared indexes. Run the audit again and verify a clean result before opening traffic. Deploy the matching browser files and API together.
4. New queue admissions are enabled by default. To pause admissions, set `APPOINTMENT_QUEUE_ENABLED=false` on every writer and restart. New conflicting bookings then return `409`. Existing waiters can still be promoted or leave the queue. Keep queue-aware code running until outstanding requests are resolved.

### Recover an interrupted release

The [queue service](../src/modules/appointments/services/appointmentQueueService.js) serializes writes by doctor using [DoctorSchedule](../src/modules/appointments/models/DoctorSchedule.js). Concurrent requests enter FIFO order when accepted under the lock. If lock acquisition times out, the API responds with `503`. Read the appointment before retrying a failed mutation, since the original change may have committed.

A release with an unfinished promotion is retried on the next write for that doctor. To reconcile it immediately, run the following commands with the application's `MONGODB_URI` and time zone.

```sh
node scripts/appointment-queue.mjs inspect <doctorId>
node scripts/appointment-queue.mjs recover <doctorId>
```

A hard stop can leave an owner token behind. Other doctors remain available. If inspection shows an owner, **confirm that the worker has stopped** before taking ownership. If necessary, drain and stop the application's writers first. Elapsed time alone does not prove that the process stopped. Supply the exact token shown by inspection.

```sh
node scripts/appointment-queue.mjs recover <doctorId> --stopped-owner <token>
node scripts/appointment-queue.mjs inspect <doctorId>
```

Recovery checks that the owner still matches, verifies that the visit changed, retries eligible promotions and clears the lock. Running recovery again is safe. Verify the scheduled and waiting lists for the affected doctor and day.

### Run the tests

Run `npm test` for the database-independent checks. To include the [HTTP and concurrency suite](../test/appointmentQueue.test.js), set `TEST_MONGODB_URI` to a disposable single-host MongoDB server, for example `mongodb://127.0.0.1:27017`, and run `npm test` again. The suite creates a randomly named database, starts independent app processes and drops only that database on completion. It intentionally injects a promotion failure and exits one worker to test recovery.
