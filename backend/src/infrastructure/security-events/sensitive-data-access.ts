import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  Injectable,
  type NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs';
import { AppError } from '../../common/errors';
import {
  genericErrorForStatus,
  HTTP_STATUS_BY_ERROR_KIND,
} from '../../common/http/errors/error-http-mapping';
import {
  markSecurityEventReported,
  requestSecurityEvent,
} from './request-security-event';
import type {
  DataAccessScope,
  PrivacySecurityAction,
  SecurityTargetType,
  SensitiveDataCategory,
} from './security-event';
import { SecurityLogger } from './security-logger';

const SENSITIVE_DATA_ACCESS = 'mediane:sensitive-data-access';

export interface SensitiveDataAccessOptions {
  action: Extract<
    PrivacySecurityAction,
    | 'privacy.medical_data_read'
    | 'privacy.medical_data_written'
    | 'privacy.medical_data_deleted'
    | 'privacy.medical_data_exported'
  >;
  category: SensitiveDataCategory;
  scope: DataAccessScope;
  /** Route parameter naming the record (an opaque UUID), and its type. */
  target?: { param: string; type: SecurityTargetType };
}

/**
 * Marks a route that reads, changes, deletes or exports medical or personal
 * data: each call is written to the security log (privacy.* events), with
 * the actor, the route template, the record id and, for lists, how many
 * rows were returned. Never the data itself.
 */
export const SensitiveDataAccess = (
  options: SensitiveDataAccessOptions,
): MethodDecorator => SetMetadata(SENSITIVE_DATA_ACCESS, options);

/**
 * Writes the privacy event of a @SensitiveDataAccess route:
 * - success once the handler has returned, i.e. after the service committed;
 * - failure when the handler threw (a 404 on someone else's incident is an
 *   access attempt worth seeing), with the public error code as reason.
 * Guards run before interceptors: a 401/403 from a guard is reported by the
 * exception filter instead, never by both.
 */
@Injectable()
export class SensitiveDataAccessInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly securityLogger: SecurityLogger,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http' || !this.securityLogger.enabled) {
      return next.handle();
    }
    const options = this.reflector.get<SensitiveDataAccessOptions | undefined>(
      SENSITIVE_DATA_ACCESS,
      context.getHandler(),
    );
    if (!options) return next.handle();
    const req = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      tap({
        next: (result) => this.report(req, options, { count: countOf(result) }),
        error: (error: unknown) => {
          const { status, code } = statusAndCodeOf(error);
          markSecurityEventReported(req);
          this.report(req, options, { status, reason: code, failed: true });
        },
      }),
    );
  }

  private report(
    req: Request,
    options: SensitiveDataAccessOptions,
    result: {
      count?: number;
      status?: number;
      reason?: string;
      failed?: boolean;
    },
  ): void {
    const targetId = options.target
      ? (req.params as Record<string, string | undefined>)[options.target.param]
      : undefined;
    this.securityLogger.emit(
      requestSecurityEvent(req, options.action, {
        outcome: result.failed ? 'failure' : 'success',
        status: result.status,
        reason: result.reason,
        target:
          options.target && targetId
            ? { type: options.target.type, id: targetId }
            : undefined,
        data: {
          category: options.category,
          scope: options.scope,
          count: result.count,
        },
      }),
    );
  }
}

/** Rows returned by a list (`ApiResult.paginated`, an array…); else none. */
function countOf(result: unknown): number | undefined {
  if (Array.isArray(result)) return result.length;
  if (result && typeof result === 'object') {
    for (const key of ['data', 'items'] as const) {
      const value = (result as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value.length;
    }
  }
  return undefined;
}

function statusAndCodeOf(error: unknown): { status: number; code: string } {
  if (error instanceof AppError) {
    return { status: HTTP_STATUS_BY_ERROR_KIND[error.kind], code: error.code };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    return { status, code: genericErrorForStatus(status).code };
  }
  return { status: 500, code: 'INTERNAL_ERROR' };
}
