import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { x25519 } from '@noble/curves/ed25519';
import { gcm } from '@noble/ciphers/webcrypto';
import { bytesToHex, hexToBytes, utf8ToBytes, bytesToUtf8 } from '@noble/ciphers/utils';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Platform } from 'react-native';

const randomBytes = (length: number): Uint8Array => Crypto.getRandomBytes(length);

const PRIVATE_KEY_STORAGE_KEY = 'reminder_e2ee_private_key_v1';
const PUBLIC_KEY_STORAGE_KEY = 'reminder_e2ee_public_key_v1';
const TASK_KEY_STORAGE_PREFIX = 'reminder_task_key_v1_';

export interface TaskKeyEnvelope {
  v: 1;
  alg: 'x25519-hkdf-sha256-aesgcm';
  senderPublicKey: string;
  recipientPublicKey: string;
  iv: string;
  ciphertext: string;
}

// Web localStorage fallback for web platform development
const webStorage = {
  getItem: (k: string) => (typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null),
  setItem: (k: string, v: string) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
  },
};

export class CryptoService {
  private static cachedPrivateKey: Uint8Array | null = null;
  private static cachedPublicKey: string | null = null;

  static async hasStoredIdentityKey(): Promise<boolean> {
    const value = Platform.OS === 'web' ? webStorage.getItem(PRIVATE_KEY_STORAGE_KEY)
      : await SecureStore.getItemAsync(PRIVATE_KEY_STORAGE_KEY);
    return Boolean(value && /^[a-fA-F0-9]{64}$/.test(value));
  }

  /**
   * Initializes or loads the device's Curve25519 Identity Keypair
   */
  static async getOrCreateIdentityKeypair(): Promise<{ publicKey: string; privateKey: Uint8Array }> {
    if (this.cachedPublicKey && this.cachedPrivateKey) {
      return { publicKey: this.cachedPublicKey, privateKey: this.cachedPrivateKey };
    }

    try {
      let storedPrivateKeyHex: string | null = null;

      if (Platform.OS === 'web') {
        storedPrivateKeyHex = webStorage.getItem(PRIVATE_KEY_STORAGE_KEY);
      } else {
        storedPrivateKeyHex = await SecureStore.getItemAsync(PRIVATE_KEY_STORAGE_KEY);
      }

      if (storedPrivateKeyHex) {
        const privateKey = hexToBytes(storedPrivateKeyHex);
        const publicKey = bytesToHex(x25519.getPublicKey(privateKey));
        this.cachedPrivateKey = privateKey;
        this.cachedPublicKey = publicKey;
        return { publicKey, privateKey };
      }
    } catch (e) {
      console.warn('Could not read existing secure keys, generating fresh keypair...');
    }

    // Generate fresh 32-byte private key
    const privateKey = x25519.utils.randomPrivateKey();
    const publicKeyBytes = x25519.getPublicKey(privateKey);
    const publicKeyHex = bytesToHex(publicKeyBytes);
    const privateKeyHex = bytesToHex(privateKey);

    // Save in hardware secure store
    try {
      if (Platform.OS === 'web') {
        webStorage.setItem(PRIVATE_KEY_STORAGE_KEY, privateKeyHex);
        webStorage.setItem(PUBLIC_KEY_STORAGE_KEY, publicKeyHex);
      } else {
        await SecureStore.setItemAsync(PRIVATE_KEY_STORAGE_KEY, privateKeyHex);
        await SecureStore.setItemAsync(PUBLIC_KEY_STORAGE_KEY, publicKeyHex);
      }
    } catch (e) {
      console.warn('Secure store write warning:', e);
    }

    this.cachedPrivateKey = privateKey;
    this.cachedPublicKey = publicKeyHex;

    return { publicKey: publicKeyHex, privateKey };
  }

  /**
   * Encrypts plaintext string using AES-GCM-256 with a given 32-byte key
   */
  static async encryptText(
    plaintext: string,
    keyBytes: Uint8Array
  ): Promise<{ ciphertext: string; iv: string }> {
    const iv = randomBytes(12); // standard 96-bit IV for AES-GCM
    const cipher = gcm(keyBytes, iv);
    const plaintextBytes = utf8ToBytes(plaintext);
    const ciphertextBytes = await cipher.encrypt(plaintextBytes);

    return {
      ciphertext: bytesToHex(ciphertextBytes),
      iv: bytesToHex(iv),
    };
  }

  /**
   * Decrypts ciphertext string using AES-GCM-256 with a given 32-byte key
   */
  static async decryptText(
    ciphertextHex: string,
    ivHex: string,
    keyBytes: Uint8Array
  ): Promise<string> {
    const iv = hexToBytes(ivHex);
    const ciphertextBytes = hexToBytes(ciphertextHex);
    const cipher = gcm(keyBytes, iv);
    const decryptedBytes = await cipher.decrypt(ciphertextBytes);

    return bytesToUtf8(decryptedBytes);
  }

  /** Encrypts binary media with the task key before it leaves the device. */
  static async encryptBytes(
    plaintext: Uint8Array,
    keyBytes: Uint8Array,
  ): Promise<{ ciphertext: Uint8Array; iv: string }> {
    const iv = randomBytes(12);
    const ciphertext = await gcm(keyBytes, iv).encrypt(plaintext);
    return { ciphertext, iv: bytesToHex(iv) };
  }

  /** Decrypts binary media downloaded from the private object store. */
  static async decryptBytes(
    ciphertext: Uint8Array,
    ivHex: string,
    keyBytes: Uint8Array,
  ): Promise<Uint8Array> {
    return gcm(keyBytes, hexToBytes(ivHex)).decrypt(ciphertext);
  }

  /**
   * Generates a random 32-byte Task Key
   */
  static generateTaskKey(): Uint8Array {
    return randomBytes(32);
  }

  static async wrapTaskKey(taskKey: Uint8Array, recipientPublicKeyHex: string, taskId: string): Promise<string> {
    const identity = await this.getOrCreateIdentityKeypair();
    const recipientPublicKey = hexToBytes(recipientPublicKeyHex);
    if (recipientPublicKey.length !== 32 || taskKey.length !== 32) throw new Error('Invalid task or identity key');

    const sharedSecret = x25519.getSharedSecret(identity.privateKey, recipientPublicKey);
    const wrappingKey = this.deriveWrappingKey(sharedSecret, taskId, identity.publicKey, recipientPublicKeyHex);
    const iv = randomBytes(12);
    const ciphertext = await gcm(wrappingKey, iv).encrypt(taskKey);
    const envelope: TaskKeyEnvelope = {
      v: 1,
      alg: 'x25519-hkdf-sha256-aesgcm',
      senderPublicKey: identity.publicKey,
      recipientPublicKey: recipientPublicKeyHex,
      iv: bytesToHex(iv),
      ciphertext: bytesToHex(ciphertext),
    };
    return JSON.stringify(envelope);
  }

  static async unwrapTaskKey(envelopeValue: string | null | undefined, taskId: string): Promise<Uint8Array | null> {
    if (!envelopeValue) return null;

    let envelope: TaskKeyEnvelope;
    try { envelope = JSON.parse(envelopeValue) as TaskKeyEnvelope; } catch { return null; }
    if (envelope.v !== 1 || envelope.alg !== 'x25519-hkdf-sha256-aesgcm') return null;

    const identity = await this.getOrCreateIdentityKeypair();
    if (envelope.recipientPublicKey.toLowerCase() !== identity.publicKey.toLowerCase()) return null;
    const sharedSecret = x25519.getSharedSecret(identity.privateKey, hexToBytes(envelope.senderPublicKey));
    const wrappingKey = this.deriveWrappingKey(
      sharedSecret, taskId, envelope.senderPublicKey, envelope.recipientPublicKey,
    );
    try {
      const taskKey = await gcm(wrappingKey, hexToBytes(envelope.iv)).decrypt(hexToBytes(envelope.ciphertext));
      return taskKey.length === 32 ? taskKey : null;
    } catch { return null; }
  }

  static async saveTaskKey(taskId: string, taskKey: Uint8Array): Promise<void> {
    const value = bytesToHex(taskKey);
    const storageKey = `${TASK_KEY_STORAGE_PREFIX}${taskId}`;
    if (Platform.OS === 'web') webStorage.setItem(storageKey, value);
    else await SecureStore.setItemAsync(storageKey, value);
  }

  static async loadTaskKey(taskId: string): Promise<Uint8Array | null> {
    const storageKey = `${TASK_KEY_STORAGE_PREFIX}${taskId}`;
    const value = Platform.OS === 'web' ? webStorage.getItem(storageKey) : await SecureStore.getItemAsync(storageKey);
    if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) return null;
    return hexToBytes(value);
  }

  private static deriveWrappingKey(
    sharedSecret: Uint8Array, taskId: string, senderPublicKey: string, recipientPublicKey: string,
  ): Uint8Array {
    const info = utf8ToBytes(`reminder++:task-key:v1:${taskId}:${senderPublicKey}:${recipientPublicKey}`);
    return hkdf(sha256, sharedSecret, undefined, info, 32);
  }

  /**
   * Converts byte array to hex string
   */
  static toHex(bytes: Uint8Array): string {
    return bytesToHex(bytes);
  }

  /**
   * Converts hex string to byte array
   */
  static fromHex(hex: string): Uint8Array {
    return hexToBytes(hex);
  }
}
