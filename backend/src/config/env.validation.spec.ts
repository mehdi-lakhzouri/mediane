import { validateEnv } from './env.validation';

/** A complete, valid production configuration (S3 storage). */
const production = (): Record<string, string> => ({
  NODE_ENV: 'production',
  CORS_ORIGINS: 'https://app.example.com',
  FRONTEND_URL: 'https://app.example.com',
  COOKIE_SECURE: 'true',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgresql://user:pass@db:5432/app',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  TOKEN_HASH_SECRET: 'b'.repeat(40),
  MFA_ENCRYPTION_KEY: 'dGVzdC1tZmEta2V5LW9mLWV4YWN0bHktMzItYnl0ZXM=',
  MAIL_HOST: 'smtp.example.com',
  MAIL_FROM: 'App <no-reply@example.com>',
  STORAGE_DRIVER: 's3',
  S3_BUCKET: 'avatars',
  S3_REGION: 'auto',
  TRUST_PROXY: '1',
});

describe('validateEnv in production', () => {
  it('accepts S3 storage', () => {
    expect(() => validateEnv(production())).not.toThrow();
  });

  it('refuses a plain-HTTP public API URL', () => {
    expect(() =>
      validateEnv({
        ...production(),
        API_PUBLIC_URL: 'http://api.example.com',
      }),
    ).toThrow(/API_PUBLIC_URL must be https in production/);
    expect(() =>
      validateEnv({
        ...production(),
        API_PUBLIC_URL: 'https://api.example.com',
      }),
    ).not.toThrow();
  });

  it('requires trusting the TLS proxy', () => {
    expect(() => validateEnv({ ...production(), TRUST_PROXY: '0' })).toThrow(
      /TRUST_PROXY must be at least 1 in production/,
    );
  });

  it('refuses local storage by default', () => {
    expect(() =>
      validateEnv({ ...production(), STORAGE_DRIVER: 'local' }),
    ).toThrow(/STORAGE_DRIVER must be s3 in production/);
  });

  it('accepts local storage when a single server opts in explicitly', () => {
    expect(() =>
      validateEnv({
        ...production(),
        STORAGE_DRIVER: 'local',
        STORAGE_LOCAL_IN_PRODUCTION: 'true',
      }),
    ).not.toThrow();
  });

  it('keeps every other production guard with the opt-in', () => {
    expect(() =>
      validateEnv({
        ...production(),
        STORAGE_DRIVER: 'local',
        STORAGE_LOCAL_IN_PRODUCTION: 'true',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE must be true in production/);
  });

  it('accepts the 30 minute browser inactivity policy', () => {
    expect(() =>
      validateEnv({ ...production(), WEB_SESSION_IDLE_TTL_SECONDS: '1800' }),
    ).not.toThrow();
  });

  it('refuses a browser inactivity policy longer than absolute session life', () => {
    expect(() =>
      validateEnv({
        ...production(),
        WEB_SESSION_IDLE_TTL_SECONDS: '7200',
        REFRESH_SESSION_ABSOLUTE_TTL_SECONDS: '3600',
      }),
    ).toThrow(
      /WEB_SESSION_IDLE_TTL_SECONDS must be <= REFRESH_SESSION_ABSOLUTE_TTL_SECONDS/,
    );
  });

  it('treats empty textbee variables as SMS turned off', () => {
    const env = validateEnv({
      ...production(),
      TEXTBEE_API_KEY: '',
      TEXTBEE_DEVICE_ID: ' ',
    });
    expect(env.TEXTBEE_API_KEY).toBeUndefined();
    expect(env.TEXTBEE_DEVICE_ID).toBeUndefined();
    expect(env.TEXTBEE_API_URL).toBe('https://api.textbee.dev');
  });

  it('refuses a textbee device without an API key', () => {
    expect(() =>
      validateEnv({ ...production(), TEXTBEE_DEVICE_ID: 'device-1' }),
    ).toThrow(/TEXTBEE_DEVICE_ID needs TEXTBEE_API_KEY/);
  });
});

describe('validateEnv push notifications', () => {
  it('keeps push off by default', () => {
    expect(validateEnv(production()).PUSH_FCM_ENABLED).toBe(false);
  });

  it('needs a Firebase project when enabled', () => {
    expect(() =>
      validateEnv({ ...production(), PUSH_FCM_ENABLED: 'true' }),
    ).toThrow(/needs FIREBASE_PROJECT_ID/);
  });

  it('needs a mounted credential in production', () => {
    const enabled = {
      ...production(),
      PUSH_FCM_ENABLED: 'true',
      FIREBASE_PROJECT_ID: 'example-project',
    };
    expect(() => validateEnv(enabled)).toThrow(
      /needs GOOGLE_APPLICATION_CREDENTIALS/,
    );
    expect(() =>
      validateEnv({
        ...enabled,
        GOOGLE_APPLICATION_CREDENTIALS: '/run/secrets/fcm-sender.json',
      }),
    ).not.toThrow();
    expect(() =>
      validateEnv({
        ...enabled,
        GOOGLE_APPLICATION_CREDENTIALS: 'relative/key.json',
      }),
    ).toThrow(/absolute path/);
  });

  it('refuses a push key that is not 32 bytes', () => {
    expect(() =>
      validateEnv({
        ...production(),
        PUSH_IDENTIFIER_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64'),
      }),
    ).toThrow(/PUSH_IDENTIFIER_ENCRYPTION_KEY/);
  });
});

describe('validateEnv safety demo replay', () => {
  it('keeps replay demo mode off by default', () => {
    expect(validateEnv(production()).SAFETY_DEMO_REPLAY_ACTIONABLE).toBe(false);
  });

  it('accepts the demo switch when set', () => {
    expect(
      validateEnv({ ...production(), SAFETY_DEMO_REPLAY_ACTIONABLE: 'true' })
        .SAFETY_DEMO_REPLAY_ACTIONABLE,
    ).toBe(true);
  });
});
