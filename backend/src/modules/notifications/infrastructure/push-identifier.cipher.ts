import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { pushConfig, type PushConfig } from '../../../config';
import { SecureTokenService } from '../../security/infrastructure/secure-token.service';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
/** Full 128-bit GCM tag, pinned on both sides: a truncated tag never verifies. */
const TAG_BYTES = 16;

/**
 * Protects FCM addresses at rest. Anyone holding one can push to that
 * phone through our Firebase project's sender, so the database keeps:
 * - a keyed HMAC (TOKEN_HASH_SECRET), for uniqueness and lookup;
 * - an AES-256-GCM ciphertext bound to that hash, decrypted only to send.
 * Format: v1.<iv>.<tag>.<ciphertext> (base64url).
 */
@Injectable()
export class PushIdentifierCipher {
  constructor(
    @Inject(pushConfig.KEY) private readonly config: PushConfig,
    private readonly tokens: SecureTokenService,
  ) {}

  hash(identifier: string): string {
    return this.tokens.hmac(`push-identifier:${identifier}`);
  }

  encrypt(identifier: string, hash: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(
      ALGORITHM,
      this.config.identifierEncryptionKey,
      iv,
      { authTagLength: TAG_BYTES },
    );
    cipher.setAAD(Buffer.from(hash));
    const ciphertext = Buffer.concat([
      cipher.update(identifier, 'utf8'),
      cipher.final(),
    ]);
    return [
      VERSION,
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  /** @throws when tampered with, moved to another row, or the key changed. */
  decrypt(payload: string, hash: string): string {
    const [version, iv, tag, ciphertext] = payload.split('.');
    if (version !== VERSION || !iv || !tag || !ciphertext) {
      throw new Error('Unsupported push identifier format');
    }
    const authTag = Buffer.from(tag, 'base64url');
    if (authTag.length !== TAG_BYTES) {
      throw new Error('Invalid push identifier tag');
    }
    const decipher = createDecipheriv(
      ALGORITHM,
      this.config.identifierEncryptionKey,
      Buffer.from(iv, 'base64url'),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(hash));
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}

/** A loggable stand-in for an address: never the address itself. */
export function identifierFingerprint(hash: string): string {
  return hash.slice(0, 12);
}
