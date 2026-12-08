import crypto from 'node:crypto';

const PLACEHOLDER_KEY = 'MY_FREEROUTER_AES_SECRET_KEY';

declare global {
  var __freeRouterEphemeralAesKey: Buffer | undefined;
}

export interface EncryptedSecret {
  encryptedKey: string;
  iv: string;
  authTag: string;
}

export function isPersistentEncryptionKeyConfigured(): boolean {
  const raw = process.env.FREEROUTER_AES_KEY?.trim();
  return Boolean(raw && raw !== PLACEHOLDER_KEY && raw.length >= 16);
}

function resolveAesKeyBytes(secretOverride?: string): Buffer {
  if (secretOverride && secretOverride.length > 0) {
    return crypto.createHash('sha256').update(secretOverride, 'utf8').digest();
  }

  const envKey = process.env.FREEROUTER_AES_KEY?.trim();
  if (envKey && envKey !== PLACEHOLDER_KEY) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }

  if (!globalThis.__freeRouterEphemeralAesKey) {
    globalThis.__freeRouterEphemeralAesKey = crypto.randomBytes(32);
  }
  return globalThis.__freeRouterEphemeralAesKey;
}

export function encryptApiKey(plaintext: string, secretOverride?: string): EncryptedSecret {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('API key must be a non-empty string.');
  }

  const key = resolveAesKeyBytes(secretOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedKey: encrypted.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
  };
}

export function decryptApiKey(payload: EncryptedSecret, secretOverride?: string): string {
  const key = resolveAesKeyBytes(secretOverride);
  const iv = Buffer.from(payload.iv, 'hex');
  const authTag = Buffer.from(payload.authTag, 'hex');
  const ciphertext = Buffer.from(payload.encryptedKey, 'hex');

  if (iv.length !== 12) {
    throw new Error('Invalid AES-GCM IV length.');
  }
  if (authTag.length !== 16) {
    throw new Error('Invalid AES-GCM authentication tag length.');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) {
    return '••••' + trimmed.slice(-2);
  }
  const dashIdx = trimmed.indexOf('-');
  const prefixLen = dashIdx > 0 && dashIdx <= 4 ? Math.min(6, dashIdx + 4) : 4;
  const prefix = trimmed.slice(0, prefixLen);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••${suffix}`;
}
