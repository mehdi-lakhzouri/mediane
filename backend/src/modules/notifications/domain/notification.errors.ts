import { AppError, ErrorKind } from '../../../common/errors';

export class NotificationNotFoundError extends AppError {
  readonly kind = ErrorKind.NOT_FOUND;

  constructor() {
    super('NOTIFICATION_NOT_FOUND', 'This notification does not exist.');
  }
}

/** Too many new push addresses for one account in a day. */
export class PushRegistrationLimitError extends AppError {
  readonly kind = ErrorKind.BUSINESS_RULE;

  constructor() {
    super(
      'PUSH_REGISTRATION_LIMIT',
      'Too many devices registered for notifications today. Try again tomorrow.',
    );
  }
}
