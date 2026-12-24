# Reminder++ Chat Architecture & Logic

A concise technical summary of the Reminder++ task-scoped chat system (`backend-go` + `frontend` React Native/Expo), intended for architecture review and optimization suggestions.

---

## 1. Overview & Goals
- **Collaborative task reminders**: Every task (`tasks.id`) has a private 1:1 (creator ↔ assignee) encrypted chat thread.
- **Zero-knowledge E2EE**: The server stores and relays only ciphertext, IVs, and opaque R2 object IDs. Plaintext messages, reply excerpts, file names, MIME types, and media bytes never leave devices unencrypted.
- **Low-budget backend**: Single Go (`1.27`) server + MySQL + Cloudflare R2 running behind Caddy (HTTPS / `wss://`) and Cloudflare on an Oracle Cloud Free Tier VM (`E2.1.Micro`, 1 GB RAM + 2 GB swap).

---

## 2. Key Files

### Backend (`backend-go/`)
| File | Responsibility |
|---|---|
| `internal/chat/hub.go` | In-memory WebSocket room map (`rooms[taskId][*Client]`), broadcast helper, per-client typing throttle (`AllowTyping` / `ResetTypingThrottle`). |
| `internal/chat/chat.go` | `GET /ws/chat/{taskId}` WebSocket handler: JWT auth, participant check, `typing:start`/`typing:stop`/`typing`, idempotent `chat:send` with DB `created_at` (`RFC3339Nano`), disconnect `typing:stop` cleanup. |
| `internal/task/handler.go` | `GET /api/v1/tasks/{id}/comments` (cursor pagination), idempotent `POST /api/v1/tasks/{id}/comments` (accepts `mediaObjectId` + `mediaUploadProof` for `voice`, `image`, and `text`), broadcasts via `chatSvc.Hub`. |
| `internal/task/model.go` | `ListCommentsPage()` using base64url cursor `RFC3339Nano\|id`, `ORDER BY created_at DESC` when `after == ""` (reversed for UI) and `ORDER BY created_at ASC` when `after != ""`. |
| `internal/media/media.go` | Presigned R2 upload/download URLs (`POST /api/v1/media/upload-url`, `GET /api/v1/media/{objectId}/download-url`). Verifies task participation and `task_media` ownership. |
| `internal/sync/handler.go` | `GET /api/v1/sync?cursor=&limit=` delta sync (returns string `cursor` and string `sequence` for client validation). |

### Frontend (`frontend/src/`)
| File | Responsibility |
|---|---|
| `screens/TaskDetailScreen.tsx` | Chat UI, WebSocket lifecycle, gap-fill loader (`loadMissingMessages`), composer (text, voice, photo, document), reply draft bar, jump-to-message with highlight glow. |
| `services/chatSocket.ts` | WebSocket client (`wss://.../ws/chat/{taskId}`), sender typing throttle (`3000ms`), receiver typing auto-hide (`4000ms`), `toChatMessage()` decryption/decoding. |
| `services/storageService.ts` | Account-scoped SQLite key-value persistence (`reminded-local-v2.db`), `mergeComment()` deduplication by `id` + `sortThread()` chronological sorting, `mergeChatPage()` atomic update returning updated thread. |
| `services/syncService.ts` | Delta sync consumer, decodes `comment` entities via `decodeReply` and `decodeFileAttachment`. |
| `services/chatAttachment.ts` | Cache-first E2EE image/document upload & download (20 MB limit), saves encrypted bytes to `documentDirectory` via `TaskPhotoStore`, bounded in-memory LRU cache (`MAX_MEMORY_IMAGES = 8`), opens docs via `expo-sharing`. |
| `services/encryptedMediaService.ts` | Task-level encrypted photo/doc upload (`saveTaskPhoto`), disk cache (`TaskPhotoStore`), bounded in-memory LRU (`MAX_MEMORY_PHOTOS = 8`). |
| `services/taskPhotoStore.ts` | Encrypted byte storage in `expo-file-system` `documentDirectory` (`photo-{account}-{taskId}-{iv}`). |
| `utils/chatReply.ts` | `encodeReply` / `decodeReply` (`remindd-reply-v1:` prefix for text, `replyTo` field inside JSON for voice). |
| `utils/chatFile.ts` | Pure-JS `encodeFileAttachment` / `decodeFileAttachment` (`remindd-file-v1:` prefix), zero native imports. |
| `components/chat/SwipeReply.tsx` | Right-swipe `PanResponder` (`40px` threshold, `onPanResponderTerminationRequest: () => false`) with animated reply arrow. |
| `components/chat/ChatBubble.tsx` | Renders text, voice, image, document, quoted reply card, subtle elevation (`elevation: 1`), and full-width translucent highlight band. |
| `components/chat/ChatAttachmentView.tsx` | Inline image thumbnail preview (memory → disk → R2 once) and document card (cache-first open via `expo-sharing`). |

---

## 3. High-Level Message Flow

```mermaid
flowchart LR
    A[Device A: Encrypt + UUID] -->|WS chat:send or HTTP POST| B[Go Server]
    B -->|INSERT task_comments + 1062 idempotency| C[(MySQL)]
    C -->|exact created_at RFC3339Nano| B
    B -->|WS chat:message broadcast| D[Hub Room taskId]
    D --> A
    D --> E[Device B]
    E -->|decrypt + mergeComment + sortThread| F[(Local SQLite)]
```

### Sending a message
1. **Text** (`handleSend`):
   - Generates a stable client UUID (`Crypto.randomUUID()`).
   - Encodes optional `replyTo` inside plaintext via `encodeReply(text, replyTo)`.
   - Encrypts with the task's symmetric key (`CryptoService.encryptText`).
   - Sends via WebSocket (`chat:send`) if open; otherwise falls back to HTTP `POST /api/v1/tasks/{id}/comments`.
   - On HTTP fallback, uses the server's returned `createdAt` and saves via `receiveChatMessage`.
   - On WebSocket, relies on server broadcast echo (`chat:message`).
2. **Voice** (`sendVoiceReply`):
   - Encrypts audio bytes and uploads to R2 via presigned URL.
   - Encrypts JSON metadata `{ storage: 'r2', objectId, mediaIv, format, peaks, replyTo }`.
   - Posts via HTTP `POST /api/v1/tasks/{id}/comments` with client UUID, `mediaObjectId`, and `mediaUploadProof`.
   - Caches local playback copy immediately.
3. **Photo / Document** (`sendFileReply`):
   - Max 20 MB per file.
   - Encrypts file bytes, uploads ciphertext to R2, and immediately saves ciphertext locally in `TaskPhotoStore` (sender never downloads their own upload).
   - Encrypts metadata `remindd-file-v1:{ storage: 'r2', objectId, mediaIv, fileName, mimeType, size, kind, replyTo }`.
   - Posts via HTTP `POST /api/v1/tasks/{id}/comments` with `messageType: 'image'` (photos) or `'text'` (documents) — no MySQL ENUM migration required.

### Backend idempotency
- Both `chat:send` (WebSocket) and `POST /api/v1/tasks/{id}/comments` (HTTP) catch MySQL duplicate key error **`1062`**.
- On `1062`, the server queries the existing row's `created_at` and returns/echoes it **without** broadcasting a second time or firing a duplicate push notification.
- On new inserts, the server reads back the DB `created_at` and sends it formatted as `RFC3339Nano`.

### Receiving, gap filling & deduplication
- Live WebSocket events call `receiveChatMessage(taskId, msg)` → `StorageService.saveChatUpdate`.
- On opening `TaskDetailScreen` (once task key is loaded), `loadMissingMessages()`:
  1. Loads `after = StorageService.loadChatCursor(taskId)`.
  2. Loops `while (hasMore && !cancelled && pages < 10)` calling `GET /api/v1/tasks/{id}/comments?after={after}&limit=50`.
  3. Uses `Promise.allSettled` so a single unreadable/corrupted row does **not** abort the batch or freeze the cursor.
  4. Calls `StorageService.mergeChatPage(taskId, messages, nextCursor)` which merges inside a single `LocalDatabase.update` lock, deduplicates by `id`, sorts chronologically via `sortThread()`, persists the server cursor, and returns the updated `thread` directly for atomic React state update.

### Typing indicator throttling
- **Sender (`chatSocket.ts`)**: sends `typing:start` immediately on first keystroke, then throttles to **once every 3000ms**. Sends `typing:stop` on send or after `2500ms` pause (`TaskDetailScreen.tsx`).
- **Receiver (`chatSocket.ts`)**: resets a **4000ms auto-hide timer** on each `typing:start`.
- **Server (`hub.go` / `chat.go`)**: rate-limits `typing:start` (and `typing: true`) per client to **at most once every 2s**. Broadcasts `typing:stop` on disconnect.

### Media caching (download once, 0 repeat API calls)
- Encrypted bytes are persisted locally in `expo-file-system` `documentDirectory` keyed by `photo-{account}-{taskId}-{iv}`.
- Lookup order: **In-memory LRU (`MAX=8`, cleared on logout)** → **Local encrypted disk cache** → **R2 presigned download (once)**.
- Documents are decrypted only temporarily into `cacheDirectory` when opened via `expo-sharing`.

---

## 4. Known Limitations & Optimization Opportunities (for Review)

1. **All chats stored inside one JSON blob (`CHAT_KEY`)**:
   - Currently `reminded-local-v2.db` stores all tasks' chat arrays serialized inside a single JSON string under one key. Every incoming message does `JSON.parse` → mutate → `JSON.stringify` of *all* chats.
   - *Improvement*: Migrate comments to a dedicated SQLite table `comments(id PRIMARY KEY, task_id, created_at, payload_json)` with `INDEX(task_id, created_at)`.
2. **HTTP gap-fill still runs on every `TaskDetailScreen` open**:
   - `chatCursor` is only updated by `mergeChatPage()`, never by WebSocket echoes, HTTP sends, or delta sync (intentionally, to avoid fabricating a server cursor from client clock).
   - *Improvement*: Have delta sync / task list include each task's `latestCommentCursor` (or send `after=localCursor` inside the WebSocket handshake / `chat:ready`) so already-caught-up chats make **0 HTTP requests** on open.
3. **No reverse pagination on scroll-up**:
   - Currently `loadMissingMessages` fetches forward from `after` (or latest 50 on first open). Users cannot scroll upward to fetch older messages beyond the initial 50.
   - *Improvement*: Add `before=<cursor>` support to `ListCommentsPage` and wire `onStartReached` / inverted `FlatList`.
4. **No optimistic UI / offline outbox for chat messages**:
   - Sending a text message via WebSocket waits for the server echo before displaying. If offline, send fails with an alert instead of queueing in an outbox (unlike task creation/status).
   - *Improvement*: Insert a `status: 'sending'` bubble immediately with the client UUID, persist in an outbox, and reconcile on echo/ACK using the same UUID.
5. **Voice messages downloaded inline in `chatSocket.ts`**:
   - Unlike images and documents (which check `TaskPhotoStore` first), `toChatMessage()` in `chatSocket.ts` downloads R2 voice bytes straight from R2 every time `toChatMessage()` runs on an R2 voice row.
   - *Improvement*: Route R2 voice messages through `TaskPhotoStore` just like `chatAttachment.ts`.
6. **Single-server in-memory WebSocket Hub**:
   - `internal/chat/hub.go` stores rooms in Go process memory. Fine for 1 server, won't span multiple backend instances.
   - *Improvement*: Add Redis Pub/Sub (or NATS) when scaling horizontally past one VPS.
7. **In-memory encryption for large attachments (20 MB cap)**:
   - `encryptBytes` / `fromByteArray` loads the whole file into JS memory. On low-end Android phones, 15–20 MB files can spike memory or feel slow.
   - *Improvement*: Compress images before encrypting, or stream/chunk encryption in native code.
8. **Unread/temp decrypted document cleanup**:
   - Opening a document via `expo-sharing` writes a plaintext copy into `cacheDirectory`. While OS cache cleanup handles it eventually, adding explicit cleanup (e.g. on logout/app start) reduces plaintext lifetime on disk.
9. **WebSocket `chat:send` uses `r.Context()` and doesn't verify `mediaObjectId`**:
   - Media/voice/document sends go through HTTP `POST /api/v1/tasks/{id}/comments`. Using a bounded per-message context timeout inside `chat.go` avoids hanging DB writes if a client disconnects mid-query.
10. **Reply jump-to-message when original message is not loaded locally**:
    - Tapping a quote whose original message is older than the locally cached window shows an alert (`Original message unavailable`). Once `before=<cursor>` pagination exists, it can fetch and scroll to it.
