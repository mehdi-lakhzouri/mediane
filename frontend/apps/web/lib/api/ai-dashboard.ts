import { api } from "./client";

export interface AiDashboardTicket {
  /** Single use, valid 60 seconds: sent as the stream's first message. */
  ticket: string;
  expiresAt: string;
}

/** Public (no session): rate-limited per IP by the API. */
export function issueAiDashboardTicket(): Promise<AiDashboardTicket> {
  return api.post<AiDashboardTicket>("/ai-dashboard/ticket");
}

/**
 * The AI service's public WebSocket (Caddy on the VPS). Vercel cannot relay
 * WebSockets, so the browser connects to it directly; null when the page is
 * not configured for this deployment.
 */
export const AI_DASHBOARD_WS_URL: string | null =
  process.env.NEXT_PUBLIC_AI_DASHBOARD_WS_URL?.trim() || null;
