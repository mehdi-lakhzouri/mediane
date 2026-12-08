import type {
  PushRegistration,
  PushRegistrationResult,
  PushRevocationReason,
  StoredPushTarget,
} from './push-installation';

export interface EncryptedPushRegistration extends Omit<
  PushRegistration,
  'identifier'
> {
  identifierHash: string;
  identifierCiphertext: string;
}

/**
 * Port. Addresses are stored encrypted and looked up by keyed hash; the
 * repository never sees them in clear.
 */
export abstract class PushInstallationRepository {
  /**
   * Creates or re-binds the installation for this address to this user and
   * session (one active address per session), in one transaction.
   */
  abstract register(
    input: EncryptedPushRegistration,
    at: Date,
  ): Promise<PushRegistrationResult>;

  /** @returns how many active installations of this session were revoked. */
  abstract revokeSession(
    userId: string,
    sessionId: string,
    reason: PushRevocationReason,
    at: Date,
  ): Promise<number>;

  /** New addresses this user registered since `since` (abuse bound). */
  abstract countCreatedSince(userId: string, since: Date): Promise<number>;

  /**
   * Active installations of these users whose session is still valid and
   * whose account is active. Revoked, expired or suspended: never returned.
   */
  abstract deliverableTargets(
    userIds: readonly string[],
    at: Date,
  ): Promise<StoredPushTarget[]>;

  abstract markInvalid(
    installationIds: readonly string[],
    at: Date,
  ): Promise<void>;

  abstract markDelivered(
    installationIds: readonly string[],
    at: Date,
  ): Promise<void>;

  /**
   * Housekeeping: revokes active installations whose session ended, then
   * deletes revoked/invalid rows untouched since `deleteBefore`.
   */
  abstract cleanUp(
    at: Date,
    deleteBefore: Date,
  ): Promise<{ sessionEnded: number; deleted: number }>;

  /** Installations per status, for the Prometheus gauge. */
  abstract countByStatus(): Promise<Array<{ status: string; count: number }>>;
}
