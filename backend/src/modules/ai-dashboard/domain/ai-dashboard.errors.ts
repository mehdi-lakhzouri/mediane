import { AppError, ErrorKind } from '../../../common/errors';

/** AI_DASHBOARD_TICKET_SECRET is not set: the web dashboard's AI page is off. */
export class AiDashboardDisabledError extends AppError {
  readonly kind = ErrorKind.NOT_FOUND;

  constructor() {
    super(
      'AI_DASHBOARD_DISABLED',
      'The AI live dashboard is not enabled on this server.',
    );
  }
}
