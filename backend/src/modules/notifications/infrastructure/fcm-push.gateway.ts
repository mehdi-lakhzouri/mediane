import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import {
  type App,
  applicationDefault,
  deleteApp,
  initializeApp,
} from 'firebase-admin/app';
import {
  getMessaging,
  type Message,
  type Messaging,
} from 'firebase-admin/messaging';
import type { FcmConfig } from '../../../config';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import {
  type PushMessage,
  PushGateway,
  PushIdentifierKind,
  type PushSendOutcome,
  type PushSendResult,
  type PushTarget,
} from '../domain/push-gateway';

/** FCM accepts at most 500 messages per sendEach call. */
const MAX_BATCH = 500;
/** A safety notice is useless a day later: FCM drops it after this. */
const TTL_MS = 24 * 3_600_000;
const APP_NAME = 'mediane-push';

/** Android channels created by the app (see push_channels.dart). */
export const ANDROID_CHANNELS = {
  critical: 'mediane_critical',
  general: 'mediane_general',
} as const;

const INVALID_IDENTIFIER = new Set([
  'messaging/registration-token-not-registered',
  'messaging/installation-id-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-recipient',
  // SENDER_ID_MISMATCH: the address belongs to another Firebase project.
  'messaging/mismatched-credential',
]);
const TRANSIENT = new Set([
  'messaging/server-unavailable',
  'messaging/internal-error',
  'messaging/message-rate-exceeded',
  'messaging/device-message-rate-exceeded',
  'messaging/unknown-error',
  'app/network-error',
  'app/network-timeout',
]);

export function classifyFcmError(code: string | null): PushSendOutcome {
  if (code && INVALID_IDENTIFIER.has(code)) return 'invalid_identifier';
  if (code && TRANSIENT.has(code)) return 'transient';
  return 'failed';
}

/** `messaging/xyz` codes only: anything else becomes `unknown`. */
export function errorCodeOf(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String(error.code)
      : '';
  return /^[a-z-]{1,24}\/[a-z0-9-]{1,48}$/.test(code) ? code : 'unknown';
}

/**
 * Builds the FCM message. A notification block lets Android show it while
 * the app is in the background or killed; `tag` is the notification id, so
 * a duplicate delivery replaces the first instead of stacking.
 */
export function toFcmMessage(
  target: PushTarget,
  message: PushMessage,
): Message {
  const address =
    target.kind === PushIdentifierKind.INSTALLATION_ID
      ? { fid: target.identifier }
      : { token: target.identifier };
  return {
    ...address,
    notification: { title: message.title, body: message.body },
    data: { ...message.data },
    android: {
      priority: message.critical ? 'high' : 'normal',
      ttl: TTL_MS,
      notification: {
        channelId: message.critical
          ? ANDROID_CHANNELS.critical
          : ANDROID_CHANNELS.general,
        tag: message.data.reference,
        // The content is generic, but the phone still hides it when locked
        // unless the driver allows it.
        visibility: 'private',
      },
    },
  };
}

/**
 * Firebase Cloud Messaging over the HTTP v1 API (firebase-admin). The SDK
 * is initialized on first use with Application Default Credentials (the
 * mounted service identity), so a missing or broken credential never stops
 * the API from starting: sends fail, are counted and logged, and the
 * in-app center, SMS and e-mail carry on.
 */
export class FcmPushGateway
  extends PushGateway
  implements OnApplicationShutdown
{
  readonly enabled = true;
  private readonly logger = new Logger(FcmPushGateway.name);
  private app: App | null = null;
  private messagingClient: Messaging | null = null;

  constructor(
    private readonly config: FcmConfig,
    private readonly metrics: AppMetrics,
    /** Tests inject a fake Messaging client. */
    messaging?: Messaging,
  ) {
    super();
    if (messaging) this.messagingClient = messaging;
    if (!config.credentialsConfigured) {
      this.logger.warn(
        'Push is enabled without GOOGLE_APPLICATION_CREDENTIALS: relying on ambient credentials',
      );
    }
  }

  async send(
    targets: readonly PushTarget[],
    message: PushMessage,
  ): Promise<PushSendResult> {
    const outcomes: PushSendOutcome[] = [];
    const errorCodes: (string | null)[] = [];
    for (let i = 0; i < targets.length; i += MAX_BATCH) {
      const batch = targets.slice(i, i + MAX_BATCH);
      const result = await this.sendBatch(batch, message);
      outcomes.push(...result.outcomes);
      errorCodes.push(...result.errorCodes);
    }
    return { outcomes, errorCodes };
  }

  onApplicationShutdown(): Promise<void> | void {
    if (this.app) return deleteApp(this.app);
  }

  private async sendBatch(
    batch: readonly PushTarget[],
    message: PushMessage,
  ): Promise<PushSendResult> {
    const stop = this.metrics.pushProviderDuration.startTimer();
    try {
      const response = await this.messaging().sendEach(
        batch.map((target) => toFcmMessage(target, message)),
      );
      stop({ outcome: response.failureCount === 0 ? 'success' : 'partial' });
      const errorCodes = response.responses.map((r) =>
        r.success ? null : errorCodeOf(r.error),
      );
      return {
        outcomes: response.responses.map((r, i) =>
          r.success ? 'accepted' : classifyFcmError(errorCodes[i]),
        ),
        errorCodes,
      };
    } catch (error) {
      // The whole call failed: credentials, network, or SDK setup.
      stop({ outcome: 'error' });
      const code = errorCodeOf(error);
      this.logger.warn({ code }, 'FCM request failed');
      const outcome = classifyFcmError(code);
      return {
        outcomes: batch.map(() => outcome),
        errorCodes: batch.map(() => code),
      };
    }
  }

  private messaging(): Messaging {
    if (!this.messagingClient) {
      this.app = initializeApp(
        { credential: applicationDefault(), projectId: this.config.projectId },
        APP_NAME,
      );
      this.messagingClient = getMessaging(this.app);
    }
    return this.messagingClient;
  }
}
