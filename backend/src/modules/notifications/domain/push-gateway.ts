import type { NotificationCategory } from './notification';

/** How FCM addresses an installation (see PushIdentifierKind in Prisma). */
export const PushIdentifierKind = {
  REGISTRATION_TOKEN: 'REGISTRATION_TOKEN',
  INSTALLATION_ID: 'INSTALLATION_ID',
} as const;
export type PushIdentifierKind =
  (typeof PushIdentifierKind)[keyof typeof PushIdentifierKind];

/** One phone to reach, with its decrypted address. Never logged. */
export interface PushTarget {
  installationId: string;
  kind: PushIdentifierKind;
  identifier: string;
}

/**
 * What leaves for Firebase. Built only by `pushMessageFor`, so it can never
 * carry a name, a medical detail, a location or a token: a fixed title, a
 * generic line per category, the category and the opaque id of the stored
 * notification. The app fetches the content through the authenticated API.
 */
export interface PushMessage {
  title: string;
  body: string;
  data: {
    /** Payload contract version. */
    v: '1';
    type: `${NotificationCategory}_UPDATE`;
    /** Opaque id of the user's notification-center entry (UUIDv7). */
    reference: string;
  };
  /** Family emergencies and pull-overs: high priority, own channel. */
  critical: boolean;
}

/**
 * The provider's answer for one target:
 * - accepted: FCM took the message (not proof of display on the phone);
 * - invalid_identifier: FCM no longer knows the address, never retry;
 * - transient: worth retrying (quota, unavailable, internal, network);
 * - failed: anything else (credentials, bad request), not retried.
 */
export type PushSendOutcome =
  'accepted' | 'invalid_identifier' | 'transient' | 'failed';

export interface PushSendResult {
  outcomes: PushSendOutcome[];
  /** Normalized provider error codes, for logs and metrics. */
  errorCodes: (string | null)[];
}

/** Port to the push provider (Firebase Cloud Messaging). */
export abstract class PushGateway {
  /** false: push is switched off and nothing is ever sent. */
  abstract readonly enabled: boolean;

  /** One result per target, in the same order. Never throws. */
  abstract send(
    targets: readonly PushTarget[],
    message: PushMessage,
  ): Promise<PushSendResult>;
}

/** Push switched off (feature flag, tests): the in-app center carries everything. */
export class DisabledPushGateway extends PushGateway {
  readonly enabled = false;

  send(targets: readonly PushTarget[]): Promise<PushSendResult> {
    return Promise.resolve({
      outcomes: targets.map(() => 'failed' as const),
      errorCodes: targets.map(() => 'disabled'),
    });
  }
}
