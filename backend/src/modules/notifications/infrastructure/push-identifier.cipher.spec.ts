import type { SecureTokenService } from '../../security/infrastructure/secure-token.service';
import {
  identifierFingerprint,
  PushIdentifierCipher,
} from './push-identifier.cipher';
import { createHmac } from 'node:crypto';

describe('PushIdentifierCipher', () => {
  const tokens = {
    hmac: (value: string) =>
      createHmac('sha256', 'test-secret').update(value).digest('hex'),
  } as unknown as SecureTokenService;
  const cipher = new PushIdentifierCipher(
    { identifierEncryptionKey: Buffer.alloc(32, 7), fcm: null },
    tokens,
  );
  const identifier = 'fake-registration-token:APA91b-example_value';

  it('round-trips and never stores the address in clear', () => {
    const hash = cipher.hash(identifier);
    const encrypted = cipher.encrypt(identifier, hash);
    expect(encrypted).not.toContain(identifier);
    expect(encrypted.startsWith('v1.')).toBe(true);
    expect(cipher.decrypt(encrypted, hash)).toBe(identifier);
  });

  it('uses a keyed, stable hash for lookups', () => {
    expect(cipher.hash(identifier)).toBe(cipher.hash(identifier));
    expect(cipher.hash(identifier)).toMatch(/^[0-9a-f]{64}$/);
    expect(cipher.hash(identifier)).not.toBe(cipher.hash(`${identifier}x`));
  });

  it('refuses a ciphertext moved onto another row or tampered with', () => {
    const hash = cipher.hash(identifier);
    const encrypted = cipher.encrypt(identifier, hash);
    expect(() => cipher.decrypt(encrypted, cipher.hash('other'))).toThrow();
    const [v, iv, tag, body] = encrypted.split('.');
    const flipped = body.startsWith('A')
      ? `B${body.slice(1)}`
      : `A${body.slice(1)}`;
    expect(() =>
      cipher.decrypt([v, iv, tag, flipped].join('.'), hash),
    ).toThrow();
  });

  it('refuses a truncated authentication tag', () => {
    const hash = cipher.hash(identifier);
    const [v, iv, tag, body] = cipher.encrypt(identifier, hash).split('.');
    const short = Buffer.from(tag, 'base64url')
      .subarray(0, 4)
      .toString('base64url');
    expect(() => cipher.decrypt([v, iv, short, body].join('.'), hash)).toThrow(
      /tag/,
    );
  });

  it('exposes only a short fingerprint for logs', () => {
    expect(identifierFingerprint(cipher.hash(identifier))).toHaveLength(12);
  });
});
