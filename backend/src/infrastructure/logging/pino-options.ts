import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Request } from 'express';
import type { Params } from 'nestjs-pino';
import type { TransportMultiOptions, TransportSingleOptions } from 'pino';
import type { AppConfig } from '../../config';
import { SENSITIVE_KEYS } from '../../common/security/sensitive-data';
import {
  REQUEST_ID_HEADER,
  resolveIncomingRequestId,
} from '../../common/http/request-context';

/**
 * Defense in depth: the serializers below already drop headers and bodies,
 * redaction covers anything logged explicitly by application code.
 */
function redactPaths(): string[] {
  const fieldPaths = SENSITIVE_KEYS.flatMap((key) => [
    key,
    `*.${key}`,
    `*.*.${key}`,
  ]);
  return [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers["x-csrf-token"]',
    'req.headers["x-device-signature"]',
    'res.headers["set-cookie"]',
    ...fieldPaths,
  ];
}

/** Query strings may carry tokens: only the path is logged. */
function pathOnly(url: string | undefined): string | undefined {
  return url?.split('?')[0];
}

interface SerializedReq {
  id?: unknown;
  method?: string;
  url?: string;
}

interface SerializedRes {
  statusCode?: number;
}

const PRETTY = {
  target: 'pino-pretty',
  options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l' },
};

/**
 * Production writes JSON to stdout (collected from the container). In
 * development the console is pretty-printed and, when LOG_FILE is set, the
 * same JSON lines are also appended to that file for the local Loki.
 */
function developmentTransport(
  app: AppConfig,
  logFile: string | undefined,
): TransportSingleOptions | TransportMultiOptions | undefined {
  if (app.isProduction) return undefined;
  if (!logFile) return PRETTY;
  return {
    targets: [
      { ...PRETTY, level: app.logLevel },
      {
        target: 'pino/file',
        level: app.logLevel,
        options: { destination: logFile, mkdir: true },
      },
    ],
  };
}

export function buildPinoParams(app: AppConfig, logFile?: string): Params {
  return {
    // userId is attached after authentication via PinoLogger.assign (see JwtAuthGuard).
    assignResponse: true,
    pinoHttp: {
      level: app.logLevel,
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const id = resolveIncomingRequestId(req.headers['x-request-id']);
        res.setHeader(REQUEST_ID_HEADER, id);
        return id;
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      customProps: (req) => ({ ip: (req as Request).ip }),
      serializers: {
        req: (req: SerializedReq) => ({
          id: req.id,
          method: req.method,
          url: pathOnly(req.url),
        }),
        res: (res: SerializedRes) => ({ statusCode: res.statusCode }),
      },
      redact: { paths: redactPaths(), censor: '[REDACTED]' },
      transport: developmentTransport(app, logFile),
    },
  };
}
