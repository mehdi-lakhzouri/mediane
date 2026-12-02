import { ConfigType, registerAs } from '@nestjs/config';
import { readEnv } from './env.validation';

export const aiDashboardConfig = registerAs('aiDashboard', () => {
  const env = readEnv();
  return {
    /** Null: the web dashboard's AI page is disabled. */
    ticketSecret: env.AI_DASHBOARD_TICKET_SECRET ?? null,
    /** Long enough to open a WebSocket, short enough to be useless once leaked. */
    ticketTtlSeconds: 60,
  };
});

export type AiDashboardConfig = ConfigType<typeof aiDashboardConfig>;
