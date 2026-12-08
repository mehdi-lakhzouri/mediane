import { lockScreenPreview } from './lock-screen-preview';
import type { NotificationRecord } from './notification';
import type { PushMessage } from './push-gateway';

/**
 * The FCM message for one stored notification. Always the generic
 * lock-screen preview, whatever the driver's "show names" choice: that
 * opt-in is for text the phone renders itself, while a push payload
 * travels through Google's servers, so it never names a person. Only the
 * category and the opaque notification id go along; the app reads the
 * content from the API once the driver is signed in.
 */
export function pushMessageFor(
  notification: Pick<NotificationRecord, 'id' | 'category' | 'critical'>,
): PushMessage {
  const preview = lockScreenPreview(
    { category: notification.category, title: '' },
    { showNamesOnLockScreen: false },
  );
  return {
    title: preview.title,
    body: preview.body,
    data: {
      v: '1',
      type: `${notification.category}_UPDATE`,
      reference: notification.id,
    },
    critical: notification.critical,
  };
}
