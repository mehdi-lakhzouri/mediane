import 'dart:async';

import 'package:driver_health_app/features/notifications/push/push_payload.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

/// How FCM addresses this phone; mirrors the backend's PushIdentifierKind.
enum PushIdentifierKind {
  registrationToken('REGISTRATION_TOKEN'),
  installationId('INSTALLATION_ID');

  new(this.wire);

  final String wire;
}

/// A push received or opened, reduced to what the app may act on.
class PushEvent {
  const new({required this.payload, this.title, this.body, this.channelId});

  final PushPayload payload;
  final String? title;
  final String? body;
  final String? channelId;

  static PushEvent? fromRemote(RemoteMessage message) {
    final payload = PushPayload.tryParse(message.data);
    if (payload == null) return null;
    final notification = message.notification;
    return PushEvent(
      payload: payload,
      title: notification?.title,
      body: notification?.body,
      channelId: notification?.android?.channelId,
    );
  }
}

/// What the app needs from Firebase Cloud Messaging. Kept narrow so the
/// registration and navigation logic is tested without Firebase.
abstract interface class PushMessagingClient {
  PushIdentifierKind get identifierKind;

  /// Asks for the notification permission (Android 13+); `true` when the
  /// driver allowed notifications.
  Future<bool> requestPermission();

  /// This phone's FCM address, or `null` when FCM cannot provide one now.
  Future<String?> currentIdentifier();

  /// A new address issued by FCM (rotation, restore, reinstall).
  Stream<String> get identifierChanges;

  /// Invalidates this phone's address, so the next account gets a new one.
  Future<void> deleteIdentifier();

  /// Pushes received while the app is in the foreground.
  Stream<PushEvent> get foregroundMessages;

  /// Pushes the driver tapped while the app was in the background.
  Stream<PushEvent> get openedMessages;

  /// The push that launched the app from a terminated state, if any.
  Future<PushEvent?> initialMessage();
}

/// Firebase implementation.
///
/// It uses FCM registration tokens, which firebase_messaging 17 marks as
/// deprecated in favour of Firebase installation ids (`register()` and
/// `onRegistered`). Those are not used yet: on Android, sends to such ids
/// are reported to fail with UNREGISTERED
/// (firebase/firebase-android-sdk#8874, open as of December 2026), and the
/// documentation asks not to mix both APIs. The backend already accepts
/// both kinds, so switching is a change to this class only.
class FirebasePushMessagingClient implements PushMessagingClient {
  new(this._messaging);

  final FirebaseMessaging _messaging;

  @override
  PushIdentifierKind get identifierKind => PushIdentifierKind.registrationToken;

  @override
  Future<bool> requestPermission() async {
    final settings = await _messaging.requestPermission();
    return switch (settings.authorizationStatus) {
      AuthorizationStatus.authorized || AuthorizationStatus.provisional => true,
      AuthorizationStatus.denied ||
      AuthorizationStatus.deniedPermanently ||
      AuthorizationStatus.notDetermined => false,
    };
  }

  @override
  // ignore: deprecated_member_use, see the class documentation.
  Future<String?> currentIdentifier() => _messaging.getToken();

  @override
  // ignore: deprecated_member_use, see the class documentation.
  Stream<String> get identifierChanges => _messaging.onTokenRefresh;

  @override
  // ignore: deprecated_member_use, see the class documentation.
  Future<void> deleteIdentifier() => _messaging.deleteToken();

  @override
  Stream<PushEvent> get foregroundMessages =>
      FirebaseMessaging.onMessage.map(PushEvent.fromRemote).whereType();

  @override
  Stream<PushEvent> get openedMessages => FirebaseMessaging.onMessageOpenedApp
      .map(PushEvent.fromRemote)
      .whereType();

  @override
  Future<PushEvent?> initialMessage() async {
    final message = await _messaging.getInitialMessage();
    return message == null ? null : PushEvent.fromRemote(message);
  }
}

extension on Stream<PushEvent?> {
  Stream<PushEvent> whereType() =>
      where((event) => event != null).map((event) => event!);
}
