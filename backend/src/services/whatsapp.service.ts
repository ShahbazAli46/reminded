import pkg from 'whatsapp-web.js';
import type { Client as ClientType } from 'whatsapp-web.js';
import path from 'path';

const { Client, LocalAuth } = pkg;

export type WhatsAppConnectionStatus =
  | 'disconnected'
  | 'initializing'
  | 'pairing_code_ready'
  | 'authenticated'
  | 'ready'
  | 'auth_failure';

export interface WhatsAppStatusInfo {
  status: WhatsAppConnectionStatus;
  connectedPhone: string | null;
  pairingCode: string | null;
  lastError: string | null;
}

class WhatsAppServiceImpl {
  private client: ClientType | null = null;
  private status: WhatsAppConnectionStatus = 'disconnected';
  private connectedPhone: string | null = null;
  private pairingCode: string | null = null;
  private lastError: string | null = null;
  private initPromise: Promise<void> | null = null;

  private readonly authDataPath = path.resolve(process.cwd(), '.wwebjs_auth');

  getStatus(): WhatsAppStatusInfo {
    return {
      status: this.status,
      connectedPhone: this.connectedPhone,
      pairingCode: this.pairingCode,
      lastError: this.lastError,
    };
  }

  isReady(): boolean {
    return this.status === 'ready' && this.client !== null;
  }

  /**
   * Formats a phone number into digits-only E.164 without leading '+'.
   */
  private sanitizeDigits(phoneNumber: string): string {
    return phoneNumber.replace(/[^\d]/g, '');
  }

  private async ensureClientInitialized(): Promise<ClientType> {
    if (this.client && (this.status === 'ready' || this.status === 'authenticated' || this.status === 'initializing' || this.status === 'pairing_code_ready')) {
      if (this.initPromise) {
        await this.initPromise;
      }
      return this.client;
    }

    this.status = 'initializing';
    this.lastError = null;
    this.pairingCode = null;

    const client = new Client({
      authStrategy: new LocalAuth({
        clientId: 'reminder-backend',
        dataPath: this.authDataPath,
      }),
      puppeteer: {
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
        ],
      },
    });

    client.on('authenticated', () => {
      this.status = 'authenticated';
      this.pairingCode = null;
      this.lastError = null;
    });

    client.on('ready', () => {
      this.status = 'ready';
      this.pairingCode = null;
      this.lastError = null;
      this.connectedPhone = client.info?.wid?.user || null;
      console.log(`[WhatsApp] Ready as ${this.connectedPhone ?? 'unknown'}`);
    });

    client.on('auth_failure', (msg: string) => {
      this.status = 'auth_failure';
      this.lastError = msg || 'WhatsApp authentication failed';
      console.error(`[WhatsApp] Auth failure: ${this.lastError}`);
    });

    client.on('disconnected', (reason: string) => {
      this.status = 'disconnected';
      this.connectedPhone = null;
      this.pairingCode = null;
      this.lastError = reason || 'Disconnected';
      this.client = null;
      this.initPromise = null;
      console.warn(`[WhatsApp] Disconnected: ${this.lastError}`);
    });

    this.client = client;
    this.initPromise = client.initialize().catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      this.status = 'disconnected';
      this.lastError = message;
      this.client = null;
      this.initPromise = null;
      throw err;
    });

    return client;
  }

  /**
   * Connects WhatsApp using an 8-character pairing code (no QR UI required).
   * The user enters this code in WhatsApp -> Linked Devices -> Link with phone number instead.
   */
  async connectWithPairingCode(phoneNumber: string): Promise<{ pairingCode: string; status: WhatsAppConnectionStatus }> {
    const digits = this.sanitizeDigits(phoneNumber);
    if (digits.length < 7 || digits.length > 15) {
      throw new Error('Invalid phone number. Include country code digits only (e.g., 923001234567).');
    }

    if (this.status === 'ready' && this.client) {
      return {
        pairingCode: '',
        status: 'ready',
      };
    }

    const client = await this.ensureClientInitialized();

    // Wait briefly for pupPage to exist before requesting pairing code
    const maxWaitMs = 30000;
    const start = Date.now();
    while (!client.pupPage && Date.now() - start < maxWaitMs) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    if (!client.pupPage) {
      throw new Error('WhatsApp browser page failed to initialize in time.');
    }

    const code = await client.requestPairingCode(digits, true);
    this.pairingCode = code;
    this.status = 'pairing_code_ready';
    this.lastError = null;

    return {
      pairingCode: code,
      status: this.status,
    };
  }

  /**
   * Sends a plain text WhatsApp message to the given phone number.
   */
  async sendMessage(phoneNumber: string, text: string): Promise<{ messageId: string }> {
    if (!this.isReady() || !this.client) {
      throw new Error(`WhatsApp client is not ready (status: ${this.status})`);
    }

    const digits = this.sanitizeDigits(phoneNumber);
    if (!digits) {
      throw new Error('Invalid recipient phone number.');
    }

    const chatId = `${digits}@c.us`;
    const sent = await this.client.sendMessage(chatId, text);
    return {
      messageId: sent?.id?._serialized || '',
    };
  }

  /**
   * Logs out and destroys the current WhatsApp client session.
   */
  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.logout();
      } catch {
        // Ignore logout error if not authenticated yet
      }
      try {
        await this.client.destroy();
      } catch {
        // Ignore destroy error
      }
    }

    this.client = null;
    this.initPromise = null;
    this.status = 'disconnected';
    this.connectedPhone = null;
    this.pairingCode = null;
    this.lastError = null;
  }
}

export const WhatsAppService = new WhatsAppServiceImpl();
