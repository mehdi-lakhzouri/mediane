import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Request signing for in-cabin units (HMAC-SHA256):
 *
 *   canonical = METHOD \n PATH \n TIMESTAMP \n NONCE \n hex(SHA256(body))
 *   signature = hex(HMAC_SHA256(secret, canonical))
 *
 * PATH is the full request path with query string (e.g. /api/v1/device/events).
 * TIMESTAMP is Unix seconds; NONCE is 16–64 URL-safe characters, never reused.
 */
export const DeviceHeaders = {
  SERIAL: 'x-device-serial',
  TIMESTAMP: 'x-device-timestamp',
  NONCE: 'x-device-nonce',
  SIGNATURE: 'x-device-signature',
} as const;

export const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

export interface SignedRequestParts {
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  body: Buffer;
}

export function canonicalRequest(parts: SignedRequestParts): string {
  return [
    parts.method.toUpperCase(),
    parts.path,
    parts.timestamp,
    parts.nonce,
    createHash('sha256').update(parts.body).digest('hex'),
  ].join('\n');
}

export function signRequest(secret: Buffer, parts: SignedRequestParts): string {
  return createHmac('sha256', secret)
    .update(canonicalRequest(parts))
    .digest('hex');
}

/**
 * Domain-separation label of the car link key. Changing it invalidates every
 * provisioned car: bump the version and re-provision instead.
 */
export const CAR_KEY_CONTEXT = 'cabinguard/car-link/v1';

/**
 * Key the robot car's gateway ECU signs with, derived from the cabin unit's
 * secret: HMAC_SHA256(secret, CAR_KEY_CONTEXT).
 *
 * The car is an exposed board with the key in flash. Its own key is accepted
 * only on the car routes, and the unit's secret cannot be recovered from it,
 * so a car taken apart cannot report medical events or queue commands.
 * Rotating the unit's secret rotates this key too.
 */
export function deriveCarKey(unitSecret: Buffer): Buffer {
  return createHmac('sha256', unitSecret).update(CAR_KEY_CONTEXT).digest();
}

/** Domain-separation label of the car's reply signature. */
export const CAR_REPLY_CONTEXT = 'cabinguard/car-reply/v1';
export const REPLY_SIGNATURE_HEADER = 'x-reply-signature';

/**
 * Signature of the answer to a car's status report, with the car key:
 *
 *   HMAC_SHA256(carKey, CAR_REPLY_CONTEXT \n NONCE \n COMMAND_ID \n KIND)
 *
 * NONCE is the report's own nonce, and `-` stands for "no command". The car
 * forwards a command (it can stop the car) only when this checks out, so a
 * reply can neither be forged nor replayed onto another report, even by
 * something that got past TLS.
 */
export function signCarReply(
  carKey: Buffer,
  nonce: string,
  command: { id: string; kind: string } | null,
): string {
  return createHmac('sha256', carKey)
    .update(
      [CAR_REPLY_CONTEXT, nonce, command?.id ?? '-', command?.kind ?? '-'].join(
        '\n',
      ),
    )
    .digest('hex');
}

/** Constant-time comparison; malformed signatures simply fail. */
export function isValidSignature(
  secret: Buffer,
  parts: SignedRequestParts,
  signature: string,
): boolean {
  if (!SIGNATURE_PATTERN.test(signature)) return false;
  const expected = Buffer.from(signRequest(secret, parts), 'hex');
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

/** Whether a Unix-seconds timestamp is within `windowSeconds` of `now`. */
export function isFreshTimestamp(
  timestamp: string,
  now: Date,
  windowSeconds: number,
): boolean {
  if (!/^\d{9,11}$/.test(timestamp)) return false;
  const skew = Math.abs(now.getTime() / 1000 - Number(timestamp));
  return skew <= windowSeconds;
}
