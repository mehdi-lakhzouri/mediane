// Imported first by cli.module.spec.ts: ConfigModule validates the environment
// as soon as CliModule is imported, so a complete, fake configuration must be
// in place before (the same values as test/setup-env.ts). The "-spec.ts"
// suffix keeps it out of the production build without making it a test.
Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'http://localhost:3000',
  FRONTEND_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://user:password@127.0.0.1:5432/unused',
  JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-characters',
  TOKEN_HASH_SECRET: 'test-token-hash-secret-with-at-least-32-chars',
  MFA_ENCRYPTION_KEY: 'dGVzdC1tZmEta2V5LW9mLWV4YWN0bHktMzItYnl0ZXM=',
  MAIL_HOST: 'localhost',
  MAIL_FROM: 'Mediane <no-reply@mediane.test>',
});
