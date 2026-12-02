import { createHmac, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type AiDashboardConfig,
  aiDashboardConfig,
} from '../../../config/ai-dashboard.config';
import { AiDashboardDisabledError } from '../domain/ai-dashboard.errors';

/** Checked by the AI service (AI module/dashboard_ai_models/server/remote_access.py). */
export const AI_DASHBOARD_TICKET_AUDIENCE = 'mediane-ai-dashboard';

export interface AiDashboardTicket {
  ticket: string;
  expiresAt: string;
}

/**
 * Tickets for the AI live stream (page /dashboard/ai, public). The AI service
 * only streams to a browser that shows one, so the stream cannot be opened
 * without going through the API's per-IP rate limit, and each ticket is good
 * for one connection within a minute:
 * v1.<base64url JSON payload>.<base64url HMAC-SHA256 of "v1.<payload>">.
 * The subject is an anonymous viewer id, used only in the AI service's logs.
 */
@Injectable()
export class AiDashboardTicketService {
  constructor(
    @Inject(aiDashboardConfig.KEY) private readonly config: AiDashboardConfig,
  ) {}

  issue(now: Date = new Date()): AiDashboardTicket {
    const secret = this.config.ticketSecret;
    if (!secret) throw new AiDashboardDisabledError();

    const iat = Math.floor(now.getTime() / 1000);
    const exp = iat + this.config.ticketTtlSeconds;
    const jti = randomUUID();
    const payload = Buffer.from(
      JSON.stringify({
        aud: AI_DASHBOARD_TICKET_AUDIENCE,
        sub: `visitor-${jti.slice(0, 8)}`,
        jti,
        iat,
        exp,
      }),
    ).toString('base64url');
    const signed = `v1.${payload}`;
    const signature = createHmac('sha256', secret)
      .update(signed)
      .digest('base64url');
    return {
      ticket: `${signed}.${signature}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }
}
