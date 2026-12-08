import { appConfig } from './app.config';
import { authConfig } from './auth.config';
import { cookieConfig } from './cookie.config';
import { databaseConfig } from './database.config';
import { mailConfig } from './mail.config';
import { mfaConfig } from './mfa.config';
import { mobileConfig } from './mobile.config';
import { observabilityConfig } from './observability.config';
import { pushConfig } from './push.config';
import { safetyConfig } from './safety.config';
import { smsConfig } from './sms.config';
import { storageConfig } from './storage.config';
import { throttleConfig } from './throttle.config';

export * from './api.constants';
export * from './app.config';
export * from './auth.config';
export * from './cookie.config';
export * from './database.config';
export * from './env.validation';
export * from './mail.config';
export * from './mfa.config';
export * from './mobile.config';
export * from './observability.config';
export * from './push.config';
export * from './safety.config';
export * from './sms.config';
export * from './storage.config';
export * from './throttle.config';

export const allConfigs = [
  appConfig,
  authConfig,
  cookieConfig,
  databaseConfig,
  mailConfig,
  mfaConfig,
  mobileConfig,
  observabilityConfig,
  pushConfig,
  safetyConfig,
  smsConfig,
  storageConfig,
  throttleConfig,
];
