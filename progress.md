# Reminder++ Project Progress & Roadmap

## Backend note

The active backend is `backend-go`. The former Node.js backend was removed. Older milestone notes below may mention TypeScript filenames from the previous implementation and are historical only.

## Checkpoint for later device testing — November 15, 2026

- Calendar views, compact Home controls, development sample reminders, and multiple-day reminder creation/API changes are saved together for later user testing. Manual acceptance testing is pending.
- Latest Home layout puts due count, request count, and compact Month / Day / List controls on one row without horizontal scrolling. Empty calendar cells have no borders. Sample reminders are development-only.
- Earlier TypeScript and focused test results are recorded below; they do not establish physical-device notification delivery or user acceptance of the updated flows.

---

## Multiple-day schedule discoverability — November 15, 2026

- Checked the existing interval editor, create payload, API validation, and local scheduler wiring. The schedule existed below media controls; moved it directly below Date & time and renamed the option Multiple days. Renamed the separate recurrence field Repeat task.
- Frontend TypeScript, eight interval/offset tests, six API schema/controller tests, and `git diff --check` passed. API tests mock persistence; live database/device delivery and visual interaction were not verified. Metro was not running during this check.

---

## Simplified Home filters — November 13, 2026

- Removed Home's horizontal status tabs and primary List selector. Retained For me / From me and Month / Day.
- Consolidated statuses, person selection, search, and Reset into one keyboard-friendly scrollable sheet. Search opens the same sheet with input focus; an active-filter count appears on the filter button.
- Added one overdue notice that opens matching reminders across dates. Status selection and All reminders use the existing list internally, with calendar browsing available through Month / Day. Today remains a date-navigation shortcut.
- Filters and navigation remain local; sync behavior and backend contracts are unchanged. No visual or device interaction verification was performed.
- Validation: frontend `npm run typecheck` and `git diff --check` passed.

---

## Interval reminders in Create Reminder — November 13, 2026

- Added an optional Every few days schedule alongside existing short pre-reminders. A positive day interval generates dated rows through the due time, including a final due alert when the interval does not divide evenly.
- Each row shows its local date/time and relative day label. Earlier/later buttons stay between neighboring calendar dates; the final due row follows the task date. Regenerating adjusted dates requires confirmation, and changed intervals/due dates invalidate the draft until regenerated.
- Save validates the schedule against the current time and stores positive minute offsets in the existing `remindBefore` field. Local tasks, durable uploads, API persistence, push metadata, and cursor sync reuse their existing transport. No database migration or per-alert task records are needed.
- The API validates schedule values and timestamps, normalizes equivalent units, and removes duplicate offsets. Supports 29 pre-alerts plus the due alarm; the scheduler skips invalid/zero offsets and avoids duplicate alarms for equivalent values.
- API contract and limits are documented in `backend/REMINDER_SCHEDULE.md`. Interval alerts apply to this task occurrence; existing task recurrence remains separate.
- Backend validation: six focused schema/controller tests passed (24 assertions), using a mocked persistence service; backend TypeScript passed. Live database persistence and physical-device alarm delivery are not established by these checks. No browser or screenshot verification was performed.
- Frontend validation: TypeScript passed; eight focused interval/offset tests passed in America/New_York (including spring/fall DST behavior) and Asia/Karachi. `git diff --check` passed. No device alarm or UI interaction testing was performed.

---

## Month and day calendar views — November 13, 2026

- Added Month / Day / List views to Reminders, opening in Month by default. Existing direction, status, person, and search filters apply to all views.
- Month dates show filtered reminder counts; tapping a date opens its chronological Day agenda. Added previous/next navigation and a Today shortcut.
- Calendar grouping uses due timestamps in the viewer's local timezone, with calendar-day arithmetic across month/year and daylight-saving boundaries. Reminders without valid timestamps remain accessible under No date.
- Reuses task detail, completion, reply counts, and manual refresh. Calendar navigation operates on local tasks and does not change incoming sync triggers or notification schedules.
- Multiple reminder scheduling is outside this update.
- Validation: frontend TypeScript check passed; five focused calendar tests passed (18 assertions) in America/New_York, covering date grouping, leap years, month/year navigation, daylight-saving boundaries, and undated reminders. `git diff --check` passed. No browser, screenshot, or device verification was performed.

---

## Phone sign-in update — October 18, 2026

- Restored phone OTP as the main login path. The animated welcome now has a direct Continue with phone action; the Google/Apple availability dialog was removed.
- Restyled phone entry and OTP verification with the welcome palette, 22px headings, brand header, rounded primary actions, and keyboard-friendly scrolling. The country picker now follows the device theme; profile setup uses the matching heading and header.
- Updated OTP entry to a single native input behind six responsive boxes, supporting full-code paste and platform autofill. Corrected resend formatting and guarded duplicate verification submissions.
- Use the server's new-user flag to choose profile setup versus home; apply the returned API token before subsequent authenticated requests.
- This reuses the existing OTP backend; it does not add an SMS delivery provider or change the pre-existing development authentication fallbacks.
- Static validation: frontend TypeScript check passed. No automated device or visual verification was performed.

---

## UI update — October 17, 2026

- Implemented the approved animated welcome screen natively, with three auto-advancing walkthrough slides, swipe navigation, brighter progress indicators, compact typography, and light/dark palettes. No new runtime dependencies were added.
- Wired Welcome into logged-out startup, session restoration, splash navigation, and logout. The existing phone login remains reachable; Google/Apple authentication requires separate provider and backend integration, and the buttons identify this accurately.
- Implemented the approved home-screen design: steel-blue brand header, simpler task cards, prominent deadlines, and a labeled New reminder button.
- Added For me / From me segments; All, Overdue, Today, Upcoming, and Completed tabs; combined person and text filtering; and a searchable person-filter bottom sheet with immediate selection and clear controls.
- Added date-group headings and counts in All, using local-time comparisons of stored timestamps. Kept confirmation and historical states accessible.
- Replaced the four bottom tabs with Reminders, Activity, and Profile. Activity uses existing requests and task state; task detail returns to the originating screen.
- Added receiver-only quick completion requests, actual conversation reply counts, compact request/notification notices, and themed initial avatars.
- Retained phone identity on newly created, received, and accepted reminders for person filtering. Existing records without phone identity use their available names and initials.
- Static validation: frontend TypeScript check passed. Device interaction and screenshot verification are left to the user under `.agents/rules/no_auto_testing.md`.
- This is a UI update; earlier claims below about complete offline storage, end-to-end encryption, and production readiness have not been revalidated by this work.

---

**Date & Time**: September 22, 2026 · Latest Update  
**Project**: Reminder++ (Reminded) — Phone-Number-Based Shared Reminder App  
**Architecture**: Zero-Knowledge E2EE (Curve25519 + AES-256-GCM), Push-First Sync (FCM HTTP v1 + Expo Push Gateway), Offline-First Local Database Store, Multi-Trigger Local Alarm Scheduler, Bun + Express + MySQL 8.

---

## 1. Executive Summary & Current Status

The application features a complete **Push-First Sync & Local Reminder Engine**. When a task is assigned, the backend immediately dispatches a high-priority FCM / Expo push notification. The receiver's device ingests the payload, saves it to the persistent local database for offline access, renders an in-app slide-in banner (or OS notification), and schedules exact local OS reminder alarms (both at due time and configured pre-reminder offsets).

---

## 2. Completed Milestones

### Firebase Push Notifications & Backend Dispatch Layer
- [x] **Zero-Dependency Google FCM HTTP v1 Dispatcher ([`fcm.service.ts`](file:///Users/shahbazali/Desktop/reminder++/backend/src/services/fcm.service.ts))**:
  - Implemented Google Service Account OAuth2 token generation using native `node:crypto` (`RSA-SHA256`) with 55-minute in-memory caching (zero external SDK bloat).
  - Native dispatch to `https://fcm.googleapis.com/v1/projects/{projectId}/messages:send`.
- [x] **Expo Push Gateway Adapter**:
  - Automatic routing to `https://exp.host/--/api/v2/push/send` when tokens start with `ExponentPushToken[...]` or `ExpoPushToken[...]`.
- [x] **Rich Task Payload Serialization**:
  - Delivers complete task metadata: `taskId`, `title`, `note`, `senderName`, `senderPhone`, `senderInitials`, `assigneeName`, `assigneePhone`, `priority`, `dueAt` (UTC ISO-8601), `dueDateText`, `remindBefore`, `attachmentName`, `audioNoteDuration`.
  - **4KB FCM Limit Safeguard**: Automatically caps notes to 500 characters in push packets to avoid `MESSAGE_TOO_BIG` rejections.
- [x] **Dead Token Auto-Pruning**:
  - Asynchronously purges `UNREGISTERED` and `404 Not Found` tokens from `user_devices` upon FCM dispatch failure.
- [x] **Task Mutation & Status Update Broadcasts**:
  - Broadcasts `task_update` notifications with `newStatus` and `newDueAt` when tasks are edited or completed.

---

### Local Database & Partitioned Storage Engine
- [x] **Storage Engine Partitioning ([`storageService.ts`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/services/storageService.ts))**:
  - Preserves `SecureStore` strictly for small credentials (auth token, E2EE keypairs).
  - Uses structured local database storage for tasks and scheduled alarm mappings to prevent Android Keystore 2048-byte limit crashes.
- [x] **Idempotent Upserting (`upsertLocalTask`)**:
  - Matches on unique `taskId` to protect against duplicate rows and duplicated alarm triggers under at-least-once FCM delivery.
- [x] **7-Day Completed Task Retention Pruning (`pruneExpiredCompletedTasks`)**:
  - Automatically cleans up tasks marked `Completed` or `Cancelled` more than 7 days ago upon app startup (with architectural extensibility for premium retention).
- [x] **Scheduled Reminder Mappings**:
  - Tracks active OS notification IDs mapped to `taskId` (`saveScheduledReminder`, `loadScheduledReminders`, `removeScheduledReminder`).
- [x] **Global Teardown on Logout**:
  - Clears all cached tasks, wipes session data, and purges all scheduled OS alarms on `logout`.

---

### Frontend Notification Engine & Multi-Trigger Scheduler
- [x] **Multi-Trigger Local Reminders ([`notificationService.ts`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/services/notificationService.ts))**:
  - Schedules exact due alarm at `dueAt` timestamp with `AndroidImportance.MAX`, custom sound, and vibration.
  - Schedules pre-reminder notifications for each offset (e.g. 15 min, 5 min before).
- [x] **Timezone Normalization**:
  - Parses UTC ISO-8601 timestamps and computes display text (`formatLocalDueDate`) in the recipient's local device timezone.
- [x] **Past-Due Task Ingestion Guard**:
  - Checks `triggerTime > Date.now()` before scheduling, preventing spurious immediate alarms or crashes when receiving expired tasks after offline periods.
- [x] **Lifecycle Alarm Cancellation**:
  - Automatically cancels OS scheduled notifications when a task is completed, cancelled, or rescheduled.
- [x] **Boot-Time Alarm Reconciliation (`reconcileScheduledReminders`)**:
  - Verifies and restores scheduled alarms for all active upcoming tasks on app initialization.

---

### In-App Toast Banner & Deep-Linking UX
- [x] **Animated Foreground Toast ([`IncomingTaskToast.tsx`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/components/common/IncomingTaskToast.tsx))**:
  - Slide-in top banner displayed when a task is assigned while the user is inside the app.
  - Features sender avatar, task title, due badge, and a direct **"View"** button.
  - Auto-dismisses after 6 seconds with smooth spring animations.
- [x] **Cold-Start Notification Recovery ([`App.tsx`](file:///Users/shahbazali/Desktop/reminder++/frontend/App.tsx))**:
  - `Notifications.getLastNotificationResponseAsync()` recovers the initial push notification when launched from a terminated/killed state.
  - Deep-links straight into `TaskDetailScreen` for the assigned task.

---

### Audio Notes API & In-Task Voice Messaging
- [x] **Backend Media Upload Endpoint**:
  - Configured `multer` to handle `multipart/form-data` uploads securely with 50MB file size limits.
  - Generates cryptographically random UUID filenames to prevent collisions and directory traversal.
  - Automatically mounts static `/uploads` directory on Express server for rapid streaming to frontend clients.
- [x] **Standalone `AudioPlayer` UI Component**:
  - Built a resilient `AudioPlayer.tsx` powered by `expo-av`.
  - Implemented real-time playback synchronization, animated progress waveforms, and smart buffering logic.
  - Design dynamically adapts to theme contexts (e.g., matching the primary accent color or turning white inside sent chat bubbles).
- [x] **Task Detail Embedded Playback & Recording**:
  - Embedded `AudioPlayer` directly inside the Task Meta Card if the task was initially created with an attached voice note.
  - Added a one-tap microphone icon to the chat input bar that seamlessly expands the `VoiceNoteRecorder`.
  - Uploads raw audio buffers via `api.uploadMedia(uri)` and posts them as type `'voice'` directly into the active chat thread.
- [x] **Chat Thread Voice Playback**:
  - Replaced the previous static placeholder in `ChatBubble.tsx` with fully functional, streaming `AudioPlayer` instances for voice messages sent by either party.

---

### 3-Tier Delivery & Reminder Ticks Architecture
- [x] **3-Tier Delivery & Reminder Ticks Model ([`TaskRowCard.tsx`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/components/tasks/TaskRowCard.tsx))**:
  - **1 Tick (`✓`) `sent`**: Task created by assigner and safely recorded in server DB.
  - **2 Ticks (`✓✓`) `delivered`**: Receiver's phone received the FCM/Expo push notification and persisted the task to local DB.
  - **3 Ticks (`✓✓✓`) `notified`**: The reminder alarm popped up on receiver's screen at the scheduled reminder/due time.
  - **Colored 3 Ticks (`✓✓✓` Steel Blue `#3A6EA5`) `opened`**: Receiver opened/viewed the task detail card.
- [x] **Monotonic State Machine & Anti-Regression Guard ([`task.model.ts`](file:///Users/shahbazali/Desktop/reminder++/backend/src/models/task.model.ts) & [`useAppStore.ts`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/store/useAppStore.ts))**:
  - Protected by SQL `CASE` statement on backend and monotonic order comparator on frontend (`sent` (1) ➔ `delivered` (2) ➔ `notified` (3) ➔ `opened` (4)) preventing delayed network ACKs from reverting states.
- [x] **Silent Data-Only Push Dispatch ([`fcm.service.ts`](file:///Users/shahbazali/Desktop/reminder++/backend/src/services/fcm.service.ts))**:
  - Backend dispatches silent data-only push notifications (`task_tick_update`) directly to the assigner's devices upon receiving delivery or alarm ACKs, updating their task card ticks live without audio alerts.
- [x] **Offline ACK Outbox & Auto-Drain Engine ([`storageService.ts`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/services/storageService.ts) & [`notificationService.ts`](file:///Users/shahbazali/Desktop/reminder++/frontend/src/services/notificationService.ts))**:
  - Buffers delivery and notified ACKs in `pendingAcks` local outbox when network is offline.
  - Automatically drains outbox on app boot, network recovery, and app foreground transitions via `AppState.addEventListener('change')`.
- [x] **Catch-Up Alarm Reconciler (`reconcileDueAlarms`)**:
  - Detects if scheduled reminder alarms elapsed while device was asleep or powered down and sends notified ACK to assigner on next wake.

---

### Private Encrypted R2 Media & Retention — 2026-10-23

- [x] Created a private Cloudflare R2 bucket and configured backend S3 credentials through `backend/.env`.
- [x] Added authenticated presigned R2 upload/download/delete endpoints.
- [x] Encrypts task photos and voice notes on-device before direct upload to R2.
- [x] Stores only encrypted media references in the task payload; opaque R2 object IDs are tracked in `task_media` for cleanup.
- [x] Added task deletion media cleanup and sync deletion events.
- [x] Added backend retention worker that runs at startup and every 24 hours, deleting completed/cancelled tasks older than 7 days and their R2 objects.
- [x] Added `completed_at` migration and automatic database initialization for the retention metadata.
- [ ] Wire Task Detail attachment viewer and audio playback to download ciphertext from R2 and decrypt locally.
- [ ] Run a live upload/download/delete test after restarting the backend and applying database migrations.

## 3. Next Steps

1. **End-to-End Push Testing with Live Firebase Credentials**:
   - Supply `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` in `backend/.env`.
   - Test cross-device push delivery between two real physical devices.
2. **Audio & Media Offline Sync**:
   - Cache downloaded voice notes and photo attachments in local filesystem on demand.


## Cursor sync implementation — 2026-10-18

- Added account-scoped committed change sequences and indexed MySQL feed pages for reminders, comments and contact relations. Already-synced requests read the user's head row only after one-time bootstrap.
- Replaced the task cache's native memory fallback with SQLite; browser data uses IndexedDB. A page and its device cursor persist atomically, with account isolation and interrupted-sync recovery.
- Wired startup/sign-in, foreground cooldown, connectivity recovery, push hints and home pull-to-refresh to delta sync. Local alarm events do not fetch task data.
- Added persistent upload retries for reminder creation/status and real contact responses, matching local/server task IDs, monotonic acknowledgement retries, and safe handling of rejected queue jobs.
- Restored custom pre-reminder offsets from server data; serialized alarm scheduling and guarded account changes.
- Validation: TypeScript checks for backend and frontend and `git diff --check`; no database migration, integration/device tests or visual checks run. Rollout and remaining limits are documented in `backend/CURSOR_SYNC.md` and `frontend/CURSOR_SYNC.md`.
- Still pending: compact snapshots/feed retention, offline media downloads, encrypted key recovery, completion of existing outbound chat, durable server push outbox, and live two-device verification.


## Android background notification ingestion — 2026-11-03

- Added SDK 50-compatible `expo-task-manager` notification task, defined before React mounts through `frontend/index.js`.
- Foreground and headless Android callbacks share serialized processing and a persistent per-account event ledger to avoid duplicate alerts.
- Restores saved credentials/account scope without navigating or requesting permissions. Existing canonical cursor sync decrypts and commits tasks/chat to SQLite, schedules task alarms, and sends delivered acknowledgements before displaying the local alert. No placeholder task is created from a push summary.
- Notification dismissal does not remove the SQLite task. Local alerts retain task IDs for existing tap/deep-link handling. Tick updates sync without displaying an alert.
- Added opt-in `ANDROID_BACKGROUND_PUSH_ENABLED=true` backend setting. Android messages then use high-priority data-only delivery with SDK 50 JSON-body metadata; iOS and the default legacy delivery path remain compatible.
- Rollout: rebuild/install Android with the new native dependency and open it once to register the task; then enable `ANDROID_BACKGROUND_PUSH_ENABLED=true` in the backend environment and restart the backend. Leave the setting disabled while older Android builds are in use. This flag is global for Android devices, not a per-device capability check.
- The backend must be reachable from the phone: the current development API URL uses localhost and requires `adb reverse tcp:5001 tcp:5001`, or a reachable API URL for independent devices.
- Android can delay headless work (Doze, OEM battery restrictions, no network), and force-stopping the app prevents background reception until reopened. Startup/foreground cursor sync remains recovery; immediate execution in all device states cannot be guaranteed.
- Validation: seven focused background-payload/processing tests, two foreground presentation tests, and four mocked backend push-payload tests passed (run test files separately to isolate Bun module mocks); frontend and backend TypeScript checks passed. Live device reception/dismissal is not yet verified; no pushes were sent and no visual verification was performed.
- Native Android compile verification was attempted but stopped while the wrapper was downloading Gradle 8.3; a successful native build is still required.


## Download triggers and outgoing retries — 2026-11-04

- Incoming task/chat/contact downloads now run only for a new remote push (including one-time recovery from a legacy remote notification tap), explicit pull-to-refresh/retry, or verified login/account change.
- Restoring an existing session, foregrounding the app, and connectivity recovery read local data and retry outgoing writes/acknowledgements without requesting incoming changes. Local alarm reconciliation remains active.
- Creating tasks, changing status, and responding to contact requests now upload their mutations without downloading the feed afterward. Uploads and downloads share one account-scoped worker; a push arriving during upload is queued for a subsequent download. A failed pass does not discard a separately queued push.
- Local reminder and already-saved background alert taps open local data without fetching. Notification responses are consumed once per account so stale cold-start responses do not request the same feed on every launch.
- This supersedes earlier startup/foreground recovery claims: if a push is missed or Android blocks background execution, the user must pull to refresh (or log in again) to fetch incoming changes. No periodic polling or ordinary app-open download is performed.
- Token registration, app-control checks, and outgoing retries can still contact the backend; this policy limits incoming reminder/chat/contact downloads, not all network activity.
- Validation: eight store/coordinator tests, four app-lifecycle/notification-response tests, and seven existing background-ingestion tests passed in separate Bun runs. Frontend TypeScript and targeted diff whitespace checks passed. No native build, push delivery, device, or visual testing was performed for this change.
