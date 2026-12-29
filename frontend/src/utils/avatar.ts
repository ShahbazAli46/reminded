export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export function normalizeAvatarMimeType(raw?: string | null, uri?: string | null): string {
  const cleaned = (raw || '').split(';')[0].trim().toLowerCase();
  if (cleaned === 'image/jpg' || cleaned === 'image/jpeg') return 'image/jpeg';
  if (cleaned === 'image/png') return 'image/png';
  if (cleaned === 'image/webp') return 'image/webp';

  const lowerUri = (uri || '').split('?')[0].toLowerCase();
  if (lowerUri.endsWith('.png')) return 'image/png';
  if (lowerUri.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function resolveAvatarUri(uri?: string | null, apiBaseUrl?: string): string | undefined {
  const trimmed = uri?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/')) {
    const origin = (apiBaseUrl || '').replace(/\/api\/?$/, '').replace(/\/+$/, '');
    return origin ? `${origin}${trimmed}` : trimmed;
  }
  return trimmed;
}
