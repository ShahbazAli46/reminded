# Cursor synchronization

`GET /api/v1/sync?cursor=0&limit=100` returns the usual success envelope with:

```json
{"cursor":"3","hasMore":false,"changes":[{"sequence":"3","entity":"task","operation":"upsert","id":"task_123","payload":{}}]}
```

The example omits earlier changes. Cursors and sequences are decimal **strings**, including in local storage, to avoid JavaScript integer rounding. The default page limit is 100, maximum 200. Invalid parameters return 400; a cursor ahead of this account returns 409. Legacy `since` parameters return 400 rather than silently skipping an initial restore.

Each account has an independent `user_sync_state` head. Once initialized, an unchanged request performs only a primary-key head lookup. Changed requests use the `(user_id, sequence)` primary-key range and a captured committed head to bound the page. Concurrent later writes are picked up in a subsequent request.

Task creation, task field/status/read changes, task claims, comment creation/read changes, and contact relation changes write immutable joined row snapshots and advance participant heads in the same transaction as the entity mutation. State locks are acquired in sorted user ID order; sequence allocation is serialized until commit, rather than using auto-increment IDs that can commit out of order. Registration and task/comment writers also serialize by phone before resolving participant accounts, so registration cannot race a writer into omitting its new account's event.

The first sync or mutation for an existing account bootstraps its existing tasks, comments, and relations once while holding its state lock. This first-time operation may be heavier for an account with substantial history; subsequent API pages are bounded. Initial restoration replays the feed from cursor `0`. The feed is retained indefinitely for this first version; storage monitoring and a future snapshot/retention strategy are needed as history grows. Historical snapshots include metadata as it was when captured; profile edits alone do not currently rewrite task/comment history.

Clients must apply a complete page and its cursor in one local database transaction, isolate data by account, and retry using the old cursor on failure. Each device holds its own cursor. Push messages are hints: they must not advance the sync cursor, since deliveries can be missing or out of order. Task cancellation is an upsert with cancelled status. There are no task/comment hard-delete APIs; any future hard-delete implementation must append tombstones atomically for affected accounts before deleting rows. Direct SQL edits bypass the feed and are unsupported during normal operation.

## Rollout

1. Stop old backend writers before rollout. Mixed deployments containing old writers can bypass the feed and lose updates.
2. Apply the new `CREATE TABLE IF NOT EXISTS` statements from `src/database/schema.sql` using the existing `db:init` workflow (also called by server startup). This creates `user_sync_state`, `user_sync_changes`, and `sync_phone_locks` without deleting existing data. Verify permissions and schema creation before accepting writes; the existing startup path logs initialization failures and continues.
3. Deploy backend and cursor-aware clients together; timestamp-only clients must update. Fresh device databases start from cursor `0` and replay paginated data.
4. Verify on a dedicated database: initial legacy restore, empty unchanged response, cross-device task/comment/contact changes, concurrent same-account writes, concurrent registration and task delivery, crash/retry of page persistence, malformed/future cursors, and multi-page restoration. No database migration or runtime/integration test was executed as part of this code change.

Existing scheduled push delivery remains after model commits. The server push outbox remains a separate future feature. The frontend now includes a persistent queue for reminder creation/status changes and contact responses; see `../frontend/CURSOR_SYNC.md`.

Client-supplied task IDs also act as create idempotency keys: the same creator receives the existing task, a different creator receives 409, and concurrent insert retries only recover an actual duplicate task insert. Only the successful insertion triggers consent setup and push. Delivery/notified acknowledgements require the actual assignee, and repeated or older read-state acknowledgements do not emit additional sync changes. Creator opening a thread updates comment read states without falsely marking the assigned reminder opened. Push and post-create consent side effects still lack a durable outbox; a process failure after task commit can prevent those side effects, while cursor sync retains the task itself.

Custom reminder offsets are stored in `tasks.remind_before` JSON and therefore included in task feed payloads and new-device restoration. Omitted/null input uses the existing `15 min`/`5 min` defaults; an explicit empty array remains empty. The additive `db:init` migration tolerates an already-present column. Older rows remain NULL because their previous custom offsets were never persisted and cannot be reconstructed. Newly inserted tasks resolve and persist their assignee account under the phone lock, and post-create push routing uses that persisted ID.
