# Device cursor synchronization

The app stores reminder views, received comments, incoming contact requests, retry queues, alarm mappings and a separate cursor for each account in SQLite on iOS/Android. Browser previews use IndexedDB. Auth sessions and identity keys keep their existing secure storage paths. Normal screen reads use Zustand hydrated from the local database; they do not fetch task lists.

`syncData()` runs after real sign-in, startup, foregrounding (30-second cooldown), reconnection, and remote notifications. Pull down on the home list to force a refresh. Concurrent sync calls share one request loop; a forced call during an existing sync requests another pass. Local alarm notifications do not fetch the server.

A fresh account/device starts at cursor `"0"`. The client requests pages of 100 events from `/api/v1/sync?cursor=...`, verifies contiguous sequence numbers, upserts by entity ID, and commits task/comment/request data, original encrypted records, and the returned cursor together. An interrupted download or failed database write keeps the previous cursor. Startup and successful refresh reconcile local alarm mappings, including recovery if the app closed after committing a page but before scheduling alarms.

Incoming task pushes are provisional and must identify the verified account's assignee phone. They never advance a cursor or overwrite a task already received through the feed. Account generations guard outstanding syncs and notification scheduling during logout/sign-in. Alarm operations are serialized per task to avoid duplicate schedules. Each task's custom pre-reminder offsets are restored from `remind_before`; old server records that never stored offsets use the previous defaults.

New reminder creation, status changes and responses to synced contact requests are saved in a durable upload queue. Creation uses the same task ID locally and remotely, with backend idempotent retries. Network failures retain jobs. Rejected jobs remain recorded, do not block independent uploads, and are retried by a forced sync; the home screen shows a retry notice. Pending status/contact changes remain overlaid while server pages are applied. Delivery/read acknowledgements have a separate durable monotonic queue.

If a status update gets an explicit “Task not found” response (400 or 404) and no creation is queued for that reminder, the app keeps the latest status locally. Refresh skips that update until the server sends the reminder again. A new local status replaces the deferred one. Other rejected updates still show the retry notice.

## Rollout and limits

- Deploy the cursor-aware backend and its schema changes together with this app. See `../backend/CURSOR_SYNC.md`. Database changes have not been applied by this implementation session.
- SQLite and NetInfo are new native dependencies. Rebuild the native app; existing installed binaries need an updated build. Dependencies were installed with the project's Bun workflow; npm and Bun lockfiles include the new libraries.
- Initial restoration currently replays retained server history in bounded pages; there is no compact recent-history snapshot or server-feed expiry yet. The one-time backend import of existing records can be substantial. Local projections currently use JSON records in SQLite/IndexedDB; per-entity local tables are a future scaling improvement for very large accounts.
- Attachment URLs and voice metadata sync; media files are not downloaded for offline use. Existing encrypted messages still require a usable task key. Their encrypted source is retained; new-device key recovery is a separate unfinished feature.
- This change does not complete the existing outbound chat composer or add a durable server push-dispatch outbox. Server cursor sync can recover committed reminders even when a push was missed.
- A cursor ahead of the server returns an error without silently discarding local data. Administrative server resets require a deliberate local restore strategy.

## Manual verification still required

Use a dedicated backend database and two app builds: restore existing reminders on a fresh device; refresh again and verify an empty delta; edit/create/complete reminders on the other device; restore more than 100 events; interrupt a sync then relaunch; create/change reminders offline then reconnect; retry a duplicate create; reject one queued create and confirm independent uploads continue; change custom alarm offsets; deliver an old account's push after switching accounts; toggle connectivity and notification permissions. Verify no duplicate cards or alarms and no cursor movement before page persistence succeeds.

Only frontend/backend TypeScript and diff checks were run. No database migration, integration tests, browser checks, simulator tests, or physical-device testing were performed.
