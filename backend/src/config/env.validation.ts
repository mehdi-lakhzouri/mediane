import { plainToInstance, Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export const STORAGE_DRIVERS = ['local', 's3'] as const;
export type StorageDriver = (typeof STORAGE_DRIVERS)[number];

export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

type TransformInput = { value: unknown };

const toInt = ({ value }: TransformInput): unknown =>
  typeof value === 'string' && /^-?\d+$/.test(value.trim())
    ? Number.parseInt(value, 10)
    : value;

const toBool = ({ value }: TransformInput): unknown => {
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
};

/** `KEY=` in a .env file means "not set" for optional values. */
const blankToUndefined = ({ value }: TransformInput): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const toList = ({ value }: TransformInput): unknown =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : value;

const HTTP_URL = {
  require_protocol: true,
  require_tld: false,
  protocols: ['http', 'https'],
};

/**
 * Single source of truth for environment variables. Validated once at startup:
 * the process refuses to boot with a missing or unsafe configuration.
 * Only files in src/config may read process.env.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @IsIn(LOG_LEVELS)
  LOG_LEVEL: LogLevel = 'info';

  @Transform(toList)
  @ArrayNotEmpty()
  @IsUrl(HTTP_URL, { each: true })
  CORS_ORIGINS!: string[];

  @IsUrl(HTTP_URL)
  FRONTEND_URL!: string;

  /** Number of reverse-proxy hops to trust for req.ip (0 = no proxy). */
  @Transform(toInt)
  @IsInt()
  @Min(0)
  @Max(5)
  TRUST_PROXY = 0;

  @Transform(toBool)
  @IsBoolean()
  SWAGGER_ENABLED = false;

  @Matches(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/)
  MOBILE_MINIMUM_SUPPORTED_VERSION = '1.0.0';

  @Matches(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/)
  MOBILE_LATEST_VERSION = '1.0.0';

  @Transform(toBool)
  @IsBoolean()
  MOBILE_MAINTENANCE = false;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  MOBILE_TERMS_VERSION = '2026-10-01';

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  MOBILE_PRIVACY_VERSION = '2026-10-01';

  @IsOptional()
  @IsUrl(HTTP_URL)
  MOBILE_TERMS_URL?: string;

  @IsOptional()
  @IsUrl(HTTP_URL)
  MOBILE_PRIVACY_URL?: string;

  @IsOptional()
  @IsUrl(HTTP_URL)
  MOBILE_SUPPORT_URL?: string;

  @IsOptional()
  @IsString()
  MOBILE_MAINTENANCE_MESSAGE?: string;

  @IsOptional()
  @IsISO8601()
  MOBILE_MAINTENANCE_ENDS_AT?: string;

  @Transform(toBool)
  @IsBoolean()
  MOBILE_SELF_REGISTRATION = false;

  @Transform(toBool)
  @IsBoolean()
  MOBILE_BIOMETRIC_UNLOCK = true;

  @Transform(toBool)
  @IsBoolean()
  MOBILE_FAMILY_JOIN = true;

  @Matches(/^postgres(ql)?:\/\/.+/, {
    message: 'DATABASE_URL must be a postgresql:// connection string',
  })
  DATABASE_URL!: string;

  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET!: string;

  @Transform(toInt)
  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS = 900;

  @IsString()
  JWT_ISSUER = 'cabinguard-api';

  @IsString()
  JWT_AUDIENCE = 'cabinguard-web';

  @Transform(toInt)
  @IsInt()
  @Min(3600)
  REFRESH_SESSION_IDLE_TTL_SECONDS = 7 * 24 * 3600;

  /** Sliding inactivity limit for browser dashboard sessions. */
  @Transform(toInt)
  @IsInt()
  @Min(60)
  @Max(24 * 3600)
  WEB_SESSION_IDLE_TTL_SECONDS = 30 * 60;

  @Transform(toInt)
  @IsInt()
  @Min(3600)
  REFRESH_SESSION_ABSOLUTE_TTL_SECONDS = 30 * 24 * 3600;

  /** HMAC key used to hash opaque tokens (refresh, invitation, reset) and sign CSRF tokens. */
  @IsString()
  @MinLength(32)
  TOKEN_HASH_SECRET!: string;

  /**
   * AES-256-GCM key for TOTP secrets at rest: 32 random bytes, base64.
   * Losing or changing it makes every enrolled authenticator unusable.
   */
  @Matches(/^[A-Za-z0-9+/_-]{43}=?$/, {
    message: 'MFA_ENCRYPTION_KEY must be 32 random bytes encoded in base64',
  })
  MFA_ENCRYPTION_KEY!: string;

  /**
   * AES-256-GCM key for in-cabin unit secrets (32 bytes, base64). Optional:
   * when absent, a separate key is derived from MFA_ENCRYPTION_KEY with HKDF.
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9+/_-]{43}=?$/, {
    message: 'DEVICE_ENCRYPTION_KEY must be 32 random bytes encoded in base64',
  })
  DEVICE_ENCRYPTION_KEY?: string;

  /** Accepted clock difference for signed device requests. */
  @Transform(toInt)
  @IsInt()
  @Min(30)
  @Max(900)
  DEVICE_SIGNATURE_WINDOW_SECONDS = 300;

  /** Time a driver has to answer "I'm OK" before a critical event escalates. */
  @Transform(toInt)
  @IsInt()
  @Min(10)
  @Max(300)
  SAFETY_CRITICAL_RESPONSE_SECONDS = 20;

  /** Same, for urgent events (heart rhythm). */
  @Transform(toInt)
  @IsInt()
  @Min(10)
  @Max(600)
  SAFETY_URGENT_RESPONSE_SECONDS = 20;

  /** Runs escalation and retention in this process. Disable on extra replicas if needed. */
  @Transform(toBool)
  @IsBoolean()
  SAFETY_WORKER_ENABLED = true;

  /**
   * Demonstration switch, off by default. When true, a REPLAY detection (from
   * the AI dashboard replaying recorded data) opens an incident, escalates and
   * sends real SMS/e-mail, exactly like a live SENSOR detection. Kept off in
   * normal operation so replayed or spoofed data can never raise a real alert;
   * turn it on only for a controlled demonstration with consenting recipients,
   * then turn it off. The detection is still stored as REPLAY.
   */
  @Transform(toBool)
  @IsBoolean()
  SAFETY_DEMO_REPLAY_ACTIONABLE = false;

  @Transform(toInt)
  @IsInt()
  @Min(500)
  @Max(60_000)
  SAFETY_WORKER_INTERVAL_MS = 2_000;

  /** Escalated incidents nobody resolved are closed after this many hours. */
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(168)
  SAFETY_AUTO_CLOSE_HOURS = 24;

  /** Event details (readings, location) are deleted after this many days. */
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(3650)
  SAFETY_EVENT_RETENTION_DAYS = 90;

  /** Incident summaries are deleted after this many days. */
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(3650)
  SAFETY_INCIDENT_RETENTION_DAYS = 365;

  /**
   * Base of the links meant for the driver app (Android App Links: the phone
   * opens them in the app, a browser shows a page that hands over to it).
   * Default: FRONTEND_URL/mobile.
   */
  @IsOptional()
  @IsUrl(HTTP_URL)
  MOBILE_LINK_URL?: string;

  /**
   * Base of the shareable family invitation link (an https page that opens
   * the mobile app). The code is appended as a fragment.
   * Default: MOBILE_LINK_URL/join-family.
   */
  @IsOptional()
  @IsUrl(HTTP_URL)
  FAMILY_INVITE_URL?: string;

  /** Name shown in authenticator apps next to the account. */
  @IsString()
  MFA_ISSUER = 'Mediane';

  @Transform(toInt)
  @IsInt()
  @Min(3600)
  @Max(14 * 24 * 3600)
  INVITATION_TTL_SECONDS = 72 * 3600;

  @Transform(toInt)
  @IsInt()
  @Min(300)
  @Max(24 * 3600)
  PASSWORD_RESET_TTL_SECONDS = 30 * 60;

  @Transform(toBool)
  @IsBoolean()
  COOKIE_SECURE = true;

  @IsIn(['strict', 'lax'])
  COOKIE_SAME_SITE: 'strict' | 'lax' = 'strict';

  @IsString()
  MAIL_HOST!: string;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(65535)
  MAIL_PORT = 587;

  /** true = implicit TLS (port 465). false = STARTTLS upgrade (required, see mail.config). */
  @Transform(toBool)
  @IsBoolean()
  MAIL_SECURE = false;

  @IsOptional()
  @IsString()
  MAIL_USER?: string;

  @IsOptional()
  @IsString()
  MAIL_PASSWORD?: string;

  @IsString()
  MAIL_FROM!: string;

  /**
   * textbee.dev API key: emergency contacts get an SMS sent through an Android
   * phone running the textbee app. Empty = no SMS, deliveries are only logged.
   */
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  TEXTBEE_API_KEY?: string;

  /** textbee.dev device that sends the SMS. Empty = the account's default device. */
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  TEXTBEE_DEVICE_ID?: string;

  @IsUrl({ ...HTTP_URL, protocols: ['https'] })
  TEXTBEE_API_URL = 'https://api.textbee.dev';

  /**
   * Push notifications through Firebase Cloud Messaging (feature flag).
   * false = the in-app center, SMS and e-mail work exactly as before and no
   * Firebase call is ever made. Always off in tests.
   */
  @Transform(toBool)
  @IsBoolean()
  PUSH_FCM_ENABLED = false;

  /** Firebase project that owns the Android app (e.g. `mediane-mobile`). */
  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/, {
    message: 'FIREBASE_PROJECT_ID must be a Firebase project id',
  })
  FIREBASE_PROJECT_ID?: string;

  /**
   * Google Application Default Credentials file of the dedicated FCM service
   * identity: a read-only mounted Docker secret (service account key), or,
   * preferably, a workload identity federation configuration that issues
   * short-lived tokens. Read by firebase-admin itself; never logged.
   */
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^(?:\/|[A-Za-z]:[\\/])/, {
    message: 'GOOGLE_APPLICATION_CREDENTIALS must be an absolute path',
  })
  GOOGLE_APPLICATION_CREDENTIALS?: string;

  /**
   * AES-256-GCM key for push identifiers at rest (32 bytes, base64).
   * Optional: when absent, a separate key is derived from MFA_ENCRYPTION_KEY
   * with HKDF. Changing it orphans stored identifiers: phones register again
   * at their next start.
   */
  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(/^[A-Za-z0-9+/_-]{43}=?$/, {
    message:
      'PUSH_IDENTIFIER_ENCRYPTION_KEY must be 32 random bytes encoded in base64',
  })
  PUSH_IDENTIFIER_ENCRYPTION_KEY?: string;

  /**
   * Where uploaded files (driver avatars) live: `local` = a folder on this
   * server (development only), `s3` = any S3-compatible bucket (production).
   */
  @IsIn(STORAGE_DRIVERS)
  STORAGE_DRIVER: StorageDriver = 'local';

  /** local driver: folder for uploads, relative to the working directory. */
  @IsString()
  STORAGE_LOCAL_DIR = 'uploads';

  /**
   * Single-server deployments only (e.g. a demo VM): allow the local driver in
   * production. Files then exist on that one server, with no redundancy, so
   * this must stay false as soon as the API runs on more than one instance.
   */
  @Transform(toBool)
  @IsBoolean()
  STORAGE_LOCAL_IN_PRODUCTION = false;

  /** Public base URL of this API, used to build signed local-file links. Defaults to http://localhost:PORT. */
  @IsOptional()
  @IsUrl(HTTP_URL)
  API_PUBLIC_URL?: string;

  @IsOptional()
  @IsString()
  S3_BUCKET?: string;

  @IsOptional()
  @IsString()
  S3_REGION?: string;

  /** Custom endpoint for S3-compatible services (MinIO, Cloudflare R2...). Empty = AWS. */
  @IsOptional()
  @IsUrl(HTTP_URL)
  S3_ENDPOINT?: string;

  @Transform(toBool)
  @IsBoolean()
  S3_FORCE_PATH_STYLE = false;

  /** Leave both empty to use the default AWS credential chain (IAM role, env, profile). */
  @IsOptional()
  @IsString()
  S3_ACCESS_KEY_ID?: string;

  @IsOptional()
  @IsString()
  S3_SECRET_ACCESS_KEY?: string;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  THROTTLE_DEFAULT_TTL_SECONDS = 60;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  THROTTLE_DEFAULT_LIMIT = 100;

  /**
   * Prometheus metrics, served by a separate listener (never the API port).
   * In a container, set METRICS_HOST=0.0.0.0 and keep the port unpublished:
   * only the internal monitoring network may reach it.
   */
  @Transform(toBool)
  @IsBoolean()
  METRICS_ENABLED = true;

  @IsString()
  @Matches(/^[0-9a-fA-F.:]+$|^localhost$/, {
    message: 'METRICS_HOST must be an IP address or localhost',
  })
  METRICS_HOST = '127.0.0.1';

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(65535)
  METRICS_PORT = 9464;

  /**
   * Development only: also write JSON logs to this file, for the local
   * observability stack (Alloy tails ../logs). Ignored in production, where
   * the container's stdout is collected.
   */
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  LOG_FILE?: string;

  /**
   * Absolute path of the SIEM security event log (JSON lines, schema
   * mediane.security/1), read by the Wazuh agent. Unset: no security event
   * is written. Rotate it with copy-free rename + SIGHUP (or just rename:
   * the writer notices the new inode and reopens).
   */
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^(?:\/|[A-Za-z]:[\\/])/, {
    message: 'SECURITY_LOG_FILE must be an absolute path',
  })
  SECURITY_LOG_FILE?: string;
}

function crossFieldErrors(env: EnvironmentVariables): string[] {
  const errors: string[] = [];
  if (env.JWT_ACCESS_SECRET === env.TOKEN_HASH_SECRET) {
    errors.push('JWT_ACCESS_SECRET and TOKEN_HASH_SECRET must be different');
  }
  if (Buffer.from(env.MFA_ENCRYPTION_KEY, 'base64').length !== 32) {
    errors.push('MFA_ENCRYPTION_KEY must decode to exactly 32 bytes');
  }
  if (
    env.DEVICE_ENCRYPTION_KEY !== undefined &&
    Buffer.from(env.DEVICE_ENCRYPTION_KEY, 'base64').length !== 32
  ) {
    errors.push('DEVICE_ENCRYPTION_KEY must decode to exactly 32 bytes');
  }
  if (env.SAFETY_INCIDENT_RETENTION_DAYS < env.SAFETY_EVENT_RETENTION_DAYS) {
    errors.push(
      'SAFETY_INCIDENT_RETENTION_DAYS must be at least SAFETY_EVENT_RETENTION_DAYS',
    );
  }
  if (
    env.MFA_ENCRYPTION_KEY === env.JWT_ACCESS_SECRET ||
    env.MFA_ENCRYPTION_KEY === env.TOKEN_HASH_SECRET
  ) {
    errors.push('MFA_ENCRYPTION_KEY must not reuse another secret');
  }
  if (
    env.REFRESH_SESSION_IDLE_TTL_SECONDS >
    env.REFRESH_SESSION_ABSOLUTE_TTL_SECONDS
  ) {
    errors.push(
      'REFRESH_SESSION_IDLE_TTL_SECONDS must be <= REFRESH_SESSION_ABSOLUTE_TTL_SECONDS',
    );
  }
  if (
    env.WEB_SESSION_IDLE_TTL_SECONDS > env.REFRESH_SESSION_ABSOLUTE_TTL_SECONDS
  ) {
    errors.push(
      'WEB_SESSION_IDLE_TTL_SECONDS must be <= REFRESH_SESSION_ABSOLUTE_TTL_SECONDS',
    );
  }
  if (env.METRICS_ENABLED && env.METRICS_PORT === env.PORT) {
    // The API port is public behind the proxy; metrics must never share it.
    errors.push('METRICS_PORT must differ from PORT');
  }
  if (env.PUSH_FCM_ENABLED && !env.FIREBASE_PROJECT_ID) {
    errors.push('PUSH_FCM_ENABLED=true needs FIREBASE_PROJECT_ID');
  }
  if (
    env.PUSH_FCM_ENABLED &&
    env.NODE_ENV === NodeEnv.Production &&
    !env.GOOGLE_APPLICATION_CREDENTIALS
  ) {
    errors.push(
      'PUSH_FCM_ENABLED=true in production needs GOOGLE_APPLICATION_CREDENTIALS',
    );
  }
  if (
    env.PUSH_IDENTIFIER_ENCRYPTION_KEY !== undefined &&
    Buffer.from(env.PUSH_IDENTIFIER_ENCRYPTION_KEY, 'base64').length !== 32
  ) {
    errors.push(
      'PUSH_IDENTIFIER_ENCRYPTION_KEY must decode to exactly 32 bytes',
    );
  }
  if (env.TEXTBEE_DEVICE_ID && !env.TEXTBEE_API_KEY) {
    errors.push('TEXTBEE_DEVICE_ID needs TEXTBEE_API_KEY');
  }
  if (env.STORAGE_DRIVER === 's3' && (!env.S3_BUCKET || !env.S3_REGION)) {
    errors.push('S3_BUCKET and S3_REGION are required when STORAGE_DRIVER=s3');
  }
  if (Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)) {
    errors.push(
      'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together (or both left empty)',
    );
  }
  if (env.NODE_ENV === NodeEnv.Production) {
    if (!env.COOKIE_SECURE)
      errors.push('COOKIE_SECURE must be true in production');
    if (env.SWAGGER_ENABLED)
      errors.push('SWAGGER_ENABLED must be false in production');
    if (env.CORS_ORIGINS.some((origin) => !origin.startsWith('https://'))) {
      errors.push('CORS_ORIGINS must only contain https origins in production');
    }
    if (!env.FRONTEND_URL.startsWith('https://')) {
      errors.push('FRONTEND_URL must be https in production');
    }
    if (env.API_PUBLIC_URL && !env.API_PUBLIC_URL.startsWith('https://')) {
      errors.push('API_PUBLIC_URL must be https in production');
    }
    // TLS ends at the reverse proxy: without trusting it, the API cannot
    // tell that a device request came over HTTPS and refuses them all.
    if (env.TRUST_PROXY < 1) {
      errors.push(
        'TRUST_PROXY must be at least 1 in production (behind the TLS proxy)',
      );
    }
    if (env.STORAGE_DRIVER !== 's3' && !env.STORAGE_LOCAL_IN_PRODUCTION) {
      errors.push(
        'STORAGE_DRIVER must be s3 in production (or STORAGE_LOCAL_IN_PRODUCTION=true on a single server)',
      );
    }
  }
  return errors;
}

/** Used by ConfigModule.validate. Error messages name variables, never their values. */
export function validateEnv(
  raw: Record<string, unknown>,
): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, raw, {
    exposeDefaultValues: true,
  });
  const fieldErrors = validateSync(env, {
    skipMissingProperties: false,
    validationError: { target: false, value: false },
  }).map(
    (error) =>
      `${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`,
  );
  const errors = [
    ...fieldErrors,
    ...(fieldErrors.length ? [] : crossFieldErrors(env)),
  ];
  if (errors.length) {
    throw new Error(
      `Invalid environment configuration:\n  - ${errors.join('\n  - ')}`,
    );
  }
  cachedEnv = env;
  return env;
}

let cachedEnv: EnvironmentVariables | undefined;

/**
 * Validated, typed configuration for the registerAs() factories.
 * ConfigModule.forRoot() calls validateEnv() with .env merged into process.env
 * and populates the cache; it does NOT copy non-scalar values (e.g. the parsed
 * CORS_ORIGINS array) back into process.env, so factories must read from here.
 */
export function readEnv(): EnvironmentVariables {
  return cachedEnv ?? validateEnv(process.env);
}
