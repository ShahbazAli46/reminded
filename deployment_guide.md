# Reminder++ Deployment Guide

This guide covers everything required to deploy the Reminder++ backend and Expo frontend safely in production without breaking authentication, WebSockets, media uploads, or local storage.

---

## 1. Required Backend Environment Variables

Configure these in `backend/.env` (or your hosting provider's environment manager). See `backend/.env.example` for the baseline template.

### Core & Security (Required)
- `NODE_ENV=production`
- `PORT=5001` (or your platform's assigned port)
- `APP_URL=https://api.yourdomain.com`
- `JWT_SECRET` — **Required.** Must be a strong random secret (never use dev defaults).
- `ADMIN_API_KEY` — **Required.** Must be a strong random secret for `/api/admin/*` endpoints.
- `CORS_ORIGIN` — Comma-separated list of allowed origins in production (e.g., `https://app.yourdomain.com`).

#### Generating Strong Secrets
```bash
# Generate JWT_SECRET (64 hex chars / 256-bit)
openssl rand -hex 32

# Generate ADMIN_API_KEY (64 hex chars / 256-bit)
openssl rand -hex 32
```

### Database (MySQL 8 / MariaDB)
- `DB_HOST` (e.g., `127.0.0.1` or managed DB host)
- `DB_PORT` (default `3306`)
- `DB_USER`
- `DB_PASSWORD`
- `DB_NAME` (e.g., `reminder_app_db`)
- `DB_CONNECTION_LIMIT` (default `10`)

### Cloudflare R2 (Encrypted Media Storage)
- `R2_ACCOUNT_ID`
- `R2_ENDPOINT` (e.g., `https://<account_id>.r2.cloudflarestorage.com`)
- `R2_BUCKET` (e.g., `reminder`)
- `R2_REGION=auto`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`

### Firebase / Push Notifications (FCM)
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY` (escape newlines as `\n` if single-line)
- `ANDROID_BACKGROUND_PUSH_ENABLED=false` (set to `true` only after all Android clients have rebuilt with `expo-task-manager`)

---

## 2. Database Setup & Schema Migration

1. **Initialize the schema & idempotent migrations** (`backend/src/database/schema.sql` and `backend/src/database/init.ts`):
   ```bash
   cd backend
   bun run db:init
   ```
   This creates the database (if permitted), applies `schema.sql` (`app_controls`, `users`, `otps`, `user_devices`, `tasks`, `task_comments`, `task_media`, `contacts_relations`, `user_sync_state`, `user_sync_changes`, `sync_phone_locks`), and runs idempotent column/index migrations.

2. **TLS & Encryption-at-Rest Recommendations**:
   - **In transit**: Enable TLS (`ssl: { rejectUnauthorized: true }`) on the MySQL connection if the database is on a separate host.
   - **At rest**: Enable InnoDB tablespace encryption or cloud-provider volume/DB encryption (MySQL does not encrypt `users.phone_number`, `otps.otp_code`, or `user_devices.fcm_token` at the column level).
   - **Event scheduler**: If your MySQL host permits it, enable `SET GLOBAL event_scheduler = ON;` so the `purge_expired_otps` event (`schema.sql:218-221`) cleans up expired OTPs hourly.

---

## 3. Backend Build & Run Commands

From `backend/package.json`:
```bash
cd backend
bun install --frozen-lockfile

# Build for Node target (outputs to dist/server.js)
bun run build

# Start directly with Bun
bun run start
```
Ensure your reverse proxy (Nginx, Caddy, Cloudflare, etc.) terminates TLS (`https://` and `wss://`) and forwards `Upgrade` / `Connection` headers for WebSocket connections.

---

## 4. Frontend / Expo Build & Deployment

1. **Set the Production API URL**:
   Set `EXPO_PUBLIC_API_URL` to your `https://` backend URL (e.g., `EXPO_PUBLIC_API_URL=https://api.yourdomain.com/api`).
   - Production builds (`!__DEV__`) require `https://` (and `wss://` for `ChatSocket`).
   - The `123456` dev OTP fallback is gated behind `__DEV__` and will not work in production.

2. **Typecheck before building**:
   ```bash
   cd frontend
   bun install --frozen-lockfile
   bun run typecheck
   ```

3. **Platform Builds (`frontend/app.json`)**:
   - **Android** (`com.remindd.app`): Ensure `frontend/google-services.json` is present for FCM. Build with EAS (`eas build --platform android`) or `expo run:android --variant release`.
   - **iOS** (`com.remindd.app`): Build with EAS (`eas build --platform ios`) or `expo run:ios --configuration Release`.
   - **Web**: Export static bundle (`npx expo export --platform web`) with `EXPO_PUBLIC_API_URL` set in the build environment. Note: Web stores E2EE keys and session tokens in `localStorage`, so enforce strict CSP and HTTPS.

---

## 5. Post-Deployment Verification Checklist

- [ ] **Health Check**: `GET https://api.yourdomain.com/health` (or `/api/health`) returns `200 OK`.
- [ ] **Auth Fail-Closed Check**: Unauthenticated `GET https://api.yourdomain.com/api/tasks` (without `Authorization: Bearer <token>`) returns `401 Unauthorized` (never falls back to `userId: 1`).
- [ ] **Admin Auth Check**: Request to `/api/admin/*` without `x-admin-api-key` or with a wrong key returns `401`/`403`.
- [ ] **WebSocket `wss://` Check**: Connect to `wss://api.yourdomain.com/api/chat/ws` without a valid token and confirm it closes with code `1008`; connect with a valid JWT and confirm connection succeeds.
- [ ] **CORS Check**: Verify requests from your production frontend origin succeed and unauthorized origins are rejected.
- [ ] **Media Upload/Download Check**: Verify R2 presigned upload/download works for a task member and fails (`403`/`404`) for non-members or mismatched `(task_id, object_id)`.
