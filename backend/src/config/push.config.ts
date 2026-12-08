import { hkdfSync } from 'node:crypto';
import { ConfigType, registerAs } from '@nestjs/config';
import { NodeEnv, readEnv } from './env.validation';

/** Separate key for push identifiers, derived when none is configured. */
function identifierKey(env: ReturnType<typeof readEnv>): Buffer {
  if (env.PUSH_IDENTIFIER_ENCRYPTION_KEY) {
    return Buffer.from(env.PUSH_IDENTIFIER_ENCRYPTION_KEY, 'base64');
  }
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(env.MFA_ENCRYPTION_KEY, 'base64'),
      Buffer.alloc(0),
      'mediane/push-identifiers/v1',
      32,
    ),
  );
}

/**
 * Push notifications (Firebase Cloud Messaging). `fcm` is null when the
 * feature flag is off, and always in tests so a test run never reaches
 * Firebase. Registration endpoints work either way: phones can register
 * before push is switched on.
 */
export const pushConfig = registerAs('push', () => {
  const env = readEnv();
  return {
    identifierEncryptionKey: identifierKey(env),
    fcm:
      env.PUSH_FCM_ENABLED &&
      env.FIREBASE_PROJECT_ID &&
      env.NODE_ENV !== NodeEnv.Test
        ? {
            projectId: env.FIREBASE_PROJECT_ID,
            // Read by google-auth-library through the environment; kept here
            // only to report whether credentials are configured.
            credentialsConfigured: Boolean(env.GOOGLE_APPLICATION_CREDENTIALS),
          }
        : null,
  };
});

export type PushConfig = ConfigType<typeof pushConfig>;
export type FcmConfig = NonNullable<PushConfig['fcm']>;
