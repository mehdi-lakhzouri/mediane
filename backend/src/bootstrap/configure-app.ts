import type { IncomingMessage, ServerResponse } from 'node:http';
import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet, { type HelmetOptions } from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppMetrics } from '../infrastructure/observability/app-metrics';
import { httpMetricsMiddleware } from '../infrastructure/observability/http-metrics.middleware';
import { REQUEST_ID_HEADER } from '../common/http/request-context';
import {
  API_BASE_PATH,
  API_DEFAULT_VERSION,
  API_PREFIX,
  appConfig,
  type AppConfig,
} from '../config';
import { CSRF_HEADER } from '../modules/security/presentation/csrf.constants';

function helmetOptions(config: AppConfig): HelmetOptions {
  return {
    // JSON API: nothing to render. Swagger UI (dev only) needs self-hosted assets.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: config.swaggerEnabled
        ? {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:'],
            frameAncestors: ["'none'"],
          }
        : {
            defaultSrc: ["'none'"],
            frameAncestors: ["'none'"],
            baseUri: ["'none'"],
            formAction: ["'none'"],
          },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: config.isProduction
      ? { maxAge: 31_536_000, includeSubDomains: true }
      : false,
  };
}

const DEVICE_PATH_PREFIX = `${API_BASE_PATH}/device/`;

/**
 * In-cabin units sign the exact bytes they send, so their JSON bodies are
 * kept raw for signature verification. Other routes never pay for it.
 */
function keepDeviceRawBody(
  req: IncomingMessage & { rawBody?: Buffer },
  _res: ServerResponse,
  buffer: Buffer,
): void {
  if (req.url?.startsWith(DEVICE_PATH_PREFIX)) req.rawBody = buffer;
}

/**
 * HTTP-level setup shared by main.ts and e2e tests. Global pipe, guards,
 * interceptor and filter are registered in AppModule (so tests get them too).
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<AppConfig>(appConfig.KEY);

  app.useLogger(app.get(Logger));
  // First middleware: the measured duration covers everything below it.
  app.use(httpMetricsMiddleware(app.get(AppMetrics)));

  // Correct req.ip behind reverse proxies (rate limiting, audit). 0 = no proxy.
  app.set('trust proxy', config.trustProxy);
  app.use(helmet(helmetOptions(config)));
  app.use(cookieParser());
  app.useBodyParser('json', {
    limit: config.bodyLimit,
    verify: keepDeviceRawBody,
  });
  app.useBodyParser('urlencoded', { extended: false, limit: config.bodyLimit });

  app.enableCors({
    origin: config.corsOrigins, // explicit allow-list, never '*' with credentials
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', CSRF_HEADER, REQUEST_ID_HEADER],
    exposedHeaders: [REQUEST_ID_HEADER],
    maxAge: 600,
  });

  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: API_DEFAULT_VERSION,
  });

  // Docker stops with SIGTERM, a terminal with SIGINT. Not the Nest default
  // list: it includes SIGHUP, which must reopen the security log
  // (SecurityLogger), not shut the API down.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
}
