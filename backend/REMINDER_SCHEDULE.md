# Multiple reminders on one task

`POST /api/v1/tasks` and its `/api/v1/reminders` alias use the existing task-create
contract. Authentication, encrypted payload/key envelopes, recipient selection,
and durable client idempotency keys are unchanged.

The schedule fields are:

```json
{
  "dueAt": "2027-01-30T15:00:00Z",
  "remindBefore": ["14400 min", "7200 min"]
}
```

This example has alerts ten days before, five days before, and at the due time.
The due-time alarm is implicit; never add a zero offset. `remindBefore: []` means
due-time only. Omitting the field preserves the existing 15- and 5-minute defaults.

The client generates local-calendar dates from a positive day interval and lets
the author adjust each intermediate date between its neighbors. It converts the
reviewed dates into positive whole-minute offsets before saving. Across a DST
transition an offset can differ from a multiple of 1440 minutes; the resulting
alarm still uses the chosen instant. Task metadata and offsets are stored with the
existing task and returned by task reads and cursor sync; no database migration
or separate task per alert is needed.

API inputs support positive integer minute, hour, and day strings (including
existing abbreviations), up to 29 pre-reminders plus the due alarm. Each offset
is limited to 5,256,000 minutes. Equivalent offsets are deduplicated and normalized
to descending `"N min"` strings before persistence and push dispatch. Invalid
offsets, excessive counts, and invalid or timezone-free `dueAt` values return
HTTP 400 with validation details. Due dates in the past remain accepted for
durable offline uploads; clients skip elapsed alarms rather than creating an
immediate alert storm.

The interval is a creation aid; the saved offsets are authoritative. Existing
task-date edits shift those offsets with the new due time. Repeating tasks still
use their existing recurrence behavior; interval alerts describe this occurrence,
not a new schedule for every recurrence. Notification delivery depends on device
permissions, OS scheduling, and account sync; an API success confirms storage,
not live alarm delivery.

Validation uses focused schema/controller tests with the persistence service
mocked. These establish accepted/rejected API input and forwarding behavior;
they do not establish a live database round trip or device delivery.
