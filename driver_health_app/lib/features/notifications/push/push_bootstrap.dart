import 'dart:async';

import 'package:driver_health_app/features/notifications/push/local_push_display.dart';
import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';
import 'package:driver_health_app/features/notifications/push/push_providers.dart';
import 'package:driver_health_app/firebase_options.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:logging/logging.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// Push received while the app is in the background or closed. Android
/// already displays it from the notification block; nothing is read, stored
/// or fetched here (no session in a background isolate, no data at rest).
@pragma('vm:entry-point')
Future<void> medianeBackgroundPush(RemoteMessage message) async {}

/// Starts Firebase for push only (no Analytics, Auth, Firestore or
/// Storage). Bounded and failure-tolerant: the app starts without push
/// rather than late or not at all.
Future<PushSetup?> initializePush() async {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return null;
  try {
    await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    ).timeout(const Duration(seconds: 5));
    FirebaseMessaging.onBackgroundMessage(medianeBackgroundPush);
    String? version;
    try {
      final info = await PackageInfo.fromPlatform();
      version = '${info.version}+${info.buildNumber}';
    } on Object {
      version = null;
    }
    return PushSetup(
      messaging: FirebasePushMessagingClient(FirebaseMessaging.instance),
      display: LocalPushDisplay(),
      appVersion: version,
    );
  } on Object catch (error) {
    Logger('Push').warning('Push unavailable: ${error.runtimeType}');
    return null;
  }
}
