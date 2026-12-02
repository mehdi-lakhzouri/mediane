import { createHmac } from 'node:crypto';
import type { AiDashboardConfig } from '../../../config/ai-dashboard.config';
import { AiDashboardDisabledError } from '../domain/ai-dashboard.errors';
import {
  AI_DASHBOARD_TICKET_AUDIENCE,
  AiDashboardTicketService,
} from './ai-dashboard-ticket.service';

const SECRET = 'ai-dashboard-ticket-secret-of-32-chars-min';

function service(ticketSecret: string | null) {
  const config: AiDashboardConfig = { ticketSecret, ticketTtlSeconds: 60 };
  return new AiDashboardTicketService(config);
}

describe('AiDashboardTicketService', () => {
  it('signs a 60-second ticket the AI service can verify', () => {
    const now = new Date('2026-12-01T12:00:00.000Z');

    const { ticket, expiresAt } = service(SECRET).issue(now);

    const [version, payload, signature] = ticket.split('.');
    expect(version).toBe('v1');
    expect(signature).toBe(
      createHmac('sha256', SECRET).update(`v1.${payload}`).digest('base64url'),
    );
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(claims).toEqual({
      aud: AI_DASHBOARD_TICKET_AUDIENCE,
      sub: expect.stringMatching(/^visitor-[0-9a-f]{8}$/),
      jti: expect.any(String),
      iat: 1_796_126_400,
      exp: 1_796_126_460,
    });
    expect(claims.sub).toBe(`visitor-${String(claims.jti).slice(0, 8)}`);
    expect(expiresAt).toBe('2026-12-01T12:01:00.000Z');
  });

  it('issues a different ticket every time', () => {
    const tickets = service(SECRET);
    expect(tickets.issue().ticket).not.toBe(tickets.issue().ticket);
  });

  it('refuses when the AI dashboard is not configured', () => {
    expect(() => service(null).issue()).toThrow(AiDashboardDisabledError);
  });
});
