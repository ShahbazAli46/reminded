import { expect, test } from 'bun:test';
import { normalizeAvatarMimeType, resolveAvatarUri } from '../src/utils/avatar';

test('normalizeAvatarMimeType maps jpg and infers extension fallback', () => {
  expect(normalizeAvatarMimeType('image/jpg')).toBe('image/jpeg');
  expect(normalizeAvatarMimeType('IMAGE/PNG; charset=utf-8')).toBe('image/png');
  expect(normalizeAvatarMimeType(undefined, 'file:///cache/avatar.webp?v=1')).toBe('image/webp');
  expect(normalizeAvatarMimeType(undefined, 'file:///cache/avatar.png')).toBe('image/png');
  expect(normalizeAvatarMimeType('application/octet-stream', 'file:///cache/photo')).toBe('image/jpeg');
});

test('resolveAvatarUri resolves relative avatar paths against API origin', () => {
  expect(resolveAvatarUri('/api/v1/auth/avatar/123', 'https://api.remindd.app/api')).toBe(
    'https://api.remindd.app/api/v1/auth/avatar/123'
  );
  expect(resolveAvatarUri('/api/v1/auth/avatar/123', 'http://127.0.0.1:5001/api/')).toBe(
    'http://127.0.0.1:5001/api/v1/auth/avatar/123'
  );
  expect(resolveAvatarUri('https://cdn.example.com/a.jpg', 'https://api.remindd.app/api')).toBe(
    'https://cdn.example.com/a.jpg'
  );
  expect(resolveAvatarUri('file:///local/photo.jpg', 'https://api.remindd.app/api')).toBe(
    'file:///local/photo.jpg'
  );
  expect(resolveAvatarUri(null, 'https://api.remindd.app/api')).toBeUndefined();
});
