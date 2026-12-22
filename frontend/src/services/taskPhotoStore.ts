import { Platform } from 'react-native';
import { fromByteArray, toByteArray } from 'base64-js';
import { LocalDatabase } from './localDatabase';

// Keep large encrypted photos out of the task list and Android SQLite's cursor window.
function photoKey(account: number | null, taskId: string, iv: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(taskId) || !/^[a-f0-9]{24}$/i.test(iv)) throw new Error('Invalid photo reference');
  return `photo-${account ?? 'guest'}-${taskId}-${iv}`;
}

function fileStore() {
  const fs = require('expo-file-system') as typeof import('expo-file-system');
  if (!fs.documentDirectory) throw new Error('Photo storage unavailable');
  return { fs, directory: fs.documentDirectory };
}

export const TaskPhotoStore = {
  async save(account: number | null, taskId: string, reference: string, iv: string, ciphertext: Uint8Array) {
    const key = photoKey(account, taskId, reference);
    // A photo selected again for a legacy reminder has a fresh IV.
    const value = iv + fromByteArray(ciphertext);
    if (Platform.OS === 'web') return LocalDatabase.setItem(key, value);
    const { fs, directory } = fileStore();
    await fs.writeAsStringAsync(directory + key, value);
  },

  async read(account: number | null, taskId: string, reference: string) {
    const key = photoKey(account, taskId, reference);
    let value: string | null;
    if (Platform.OS === 'web') value = await LocalDatabase.getItem(key);
    else {
      const { fs, directory } = fileStore();
      if (!(await fs.getInfoAsync(directory + key)).exists) return null;
      value = await fs.readAsStringAsync(directory + key);
    }
    if (!value) return null;
    return { iv: value.slice(0, 24), ciphertext: toByteArray(value.slice(24)) };
  },

  async remove(account: number | null, taskId: string, reference: string) {
    const key = photoKey(account, taskId, reference);
    if (Platform.OS === 'web') return LocalDatabase.removeItem(key);
    const { fs, directory } = fileStore();
    await fs.deleteAsync(directory + key, { idempotent: true });
  },
};
