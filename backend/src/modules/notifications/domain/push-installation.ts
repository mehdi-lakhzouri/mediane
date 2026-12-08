import type { PushIdentifierKind } from './push-gateway';

export const PushPlatform = { ANDROID: 'ANDROID' } as const;
export type PushPlatform = (typeof PushPlatform)[keyof typeof PushPlatform];

export const PushRevocationReason = {
  SIGNED_OUT: 'SIGNED_OUT',
  REPLACED: 'REPLACED',
  REASSIGNED: 'REASSIGNED',
  PROVIDER_REJECTED: 'PROVIDER_REJECTED',
  SESSION_ENDED: 'SESSION_ENDED',
} as const;
export type PushRevocationReason =
  (typeof PushRevocationReason)[keyof typeof PushRevocationReason];

export const PushInstallationPolicy = {
  /**
   * New addresses one account may register in a day. A phone registers once
   * per sign-in plus the rare FCM refresh; more means a script or a stolen
   * session cycling identifiers.
   */
  MAX_NEW_IDENTIFIERS_PER_DAY: 10,
  /** Rows no longer used are kept this long (support, SIEM correlation). */
  RETENTION_DAYS: 30,
  /** FCM addresses are ~150-250 characters; anything longer is refused. */
  MAX_IDENTIFIER_LENGTH: 512,
} as const;

/** What the app sends to register itself. */
export interface PushRegistration {
  userId: string;
  sessionId: string;
  kind: PushIdentifierKind;
  identifier: string;
  platform: PushPlatform;
  appVersion: string | null;
}

/**
 * - created: a new address for this account;
 * - refreshed: the same address confirmed again (idempotent, no audit);
 * - reassigned: the address belonged to another account (shared phone,
 *   account switch without a clean sign-out) and moves to this one.
 */
export type PushRegistrationOutcome = 'created' | 'refreshed' | 'reassigned';

export interface PushRegistrationResult {
  installationId: string;
  outcome: PushRegistrationOutcome;
  /** The account the address was taken from, for `reassigned`. */
  previousUserId: string | null;
  /** Older addresses of the same session withdrawn by this one. */
  replaced: number;
}

/** A deliverable installation, address still encrypted. */
export interface StoredPushTarget {
  installationId: string;
  userId: string;
  kind: PushIdentifierKind;
  identifierHash: string;
  identifierCiphertext: string;
}
