import { Platform } from 'react-native';

const TEMP_DECRYPTED_FILE_PATTERN = /^(tmpdoc_[a-f0-9]{8}_|reply-[a-f0-9]{24}-\d+\.)/i;

/**
 * Deletes temporary plaintext files written to cacheDirectory for OS share sheets
 * or voice playback (e.g. if the app was closed before playback cleanup ran).
 */
export async function cleanupTempDecryptedFiles(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const FileSystem = require('expo-file-system') as typeof import('expo-file-system');
    const dir = FileSystem.cacheDirectory;
    if (!dir) return;
    const entries = await FileSystem.readDirectoryAsync(dir);
    await Promise.all(
      entries
        .filter((name) => TEMP_DECRYPTED_FILE_PATTERN.test(name))
        .map((name) => FileSystem.deleteAsync(dir + name, { idempotent: true }).catch(() => {})),
    );
  } catch {
    // Non-fatal best-effort cleanup.
  }
}
