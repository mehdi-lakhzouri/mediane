import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';
import 'package:driver_health_app/features/notifications/push/push_payload.dart';
import 'package:flutter/painting.dart' show Color;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

/// Android channels. The ids are also used by the backend (fcm-push.gateway.ts)
/// and the manifest default; renaming one needs all three.
abstract final class PushChannels {
  static const critical = AndroidNotificationChannel(
    'mediane_critical',
    'Emergencies',
    description: 'A family member may need help or a car is pulling over.',
    importance: Importance.max,
  );

  static const general = AndroidNotificationChannel(
    'mediane_general',
    'Updates',
    description: 'Safety, family, security and account updates.',
    importance: Importance.high,
  );
}

/// Shows pushes that arrive while the app is open (Android shows the others
/// itself), with the same generic text the server sent. The payload kept on
/// the notification is the opaque reference only.
class LocalPushDisplay {
  new([FlutterLocalNotificationsPlugin? plugin])
    : _plugin = plugin ?? FlutterLocalNotificationsPlugin();

  final FlutterLocalNotificationsPlugin _plugin;

  Future<void> initialize({
    required void Function(PushPayload payload) onTap,
  }) async {
    await _plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('ic_stat_mediane'),
      ),
      onDidReceiveNotificationResponse: (response) {
        final payload = decode(response.payload);
        if (payload != null) onTap(payload);
      },
    );
    final android = _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    await android?.createNotificationChannel(PushChannels.critical);
    await android?.createNotificationChannel(PushChannels.general);
  }

  /// The push that launched the app from a notification shown here.
  Future<PushPayload?> launchPayload() async {
    final details = await _plugin.getNotificationAppLaunchDetails();
    if (details == null || !details.didNotificationLaunchApp) return null;
    return decode(details.notificationResponse?.payload);
  }

  Future<void> show(PushEvent event) {
    // The server picks the channel: only emergencies use the critical one.
    final critical = event.channelId == PushChannels.critical.id;
    final channel = critical ? PushChannels.critical : PushChannels.general;
    return _plugin.show(
      // Same reference, same id: a duplicate replaces the first.
      id: event.payload.reference.hashCode & 0x7fffffff,
      title: event.title ?? 'Mediane',
      body: event.body ?? 'Open Mediane for details.',
      payload: encode(event.payload),
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(
          channel.id,
          channel.name,
          channelDescription: channel.description,
          importance: channel.importance,
          priority: critical ? Priority.max : Priority.high,
          icon: 'ic_stat_mediane',
          color: const Color(0xFF16D9FF),
          visibility: NotificationVisibility.private,
          tag: event.payload.reference,
        ),
      ),
    );
  }

  static String encode(PushPayload payload) =>
      '1|${payload.type}|${payload.reference}';

  static PushPayload? decode(String? raw) {
    final parts = raw?.split('|');
    if (parts == null || parts.length != 3) return null;
    return PushPayload.tryParse({
      'v': parts[0],
      'type': parts[1],
      'reference': parts[2],
    });
  }
}
