/** SDK 50 background tasks wrap RemoteMessageSerializer in `notification`.
 * Expo's gateway puts application data inside the JSON `body` field. */
export function backgroundPushPayload(input: unknown): Record<string, any> | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, any>;
  let payload = value.notification?.data ?? value.request?.content?.data ?? value;
  if (typeof payload?.body === 'string') {
    try { payload = JSON.parse(payload.body); } catch { /* Native FCM has no JSON body. */ }
  }
  if (!payload || payload.backgroundSync !== '1' || payload.localDisplay === true ||
      typeof payload.eventId !== 'string' || !payload.eventId || typeof payload.recipientId !== 'string') return null;
  return payload;
}
