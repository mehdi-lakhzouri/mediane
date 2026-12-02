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
});

describe('validateEnv in production', () => {
  it('accepts S3 storage', () => {
    expect(() => validateEnv(production())).not.toThrow();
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

describe('AI dashboard ticket secret', () => {
  it('is optional: empty disables the AI live demo', () => {
    expect(
      validateEnv({ ...production(), AI_DASHBOARD_TICKET_SECRET: '' })
        .AI_DASHBOARD_TICKET_SECRET,
    ).toBeUndefined();
  });

  it('must be long and not reuse a secret the AI service must not hold', () => {
    expect(() =>
      validateEnv({ ...production(), AI_DASHBOARD_TICKET_SECRET: 'short' }),
    ).toThrow(/AI_DASHBOARD_TICKET_SECRET/);
    expect(() =>
      validateEnv({
        ...production(),
        AI_DASHBOARD_TICKET_SECRET: 'a'.repeat(40),
      }),
    ).toThrow(/AI_DASHBOARD_TICKET_SECRET must not reuse another secret/);
    expect(() =>
      validateEnv({
        ...production(),
        AI_DASHBOARD_TICKET_SECRET: 'c'.repeat(40),
      }),
    ).not.toThrow();
  });
});
