import 'dart:async';

import 'package:driver_health_app/core/session/account_state.dart';
import 'package:driver_health_app/core/session/auth_state.dart';
import 'package:driver_health_app/core/session/session_manager.dart';
import 'package:driver_health_app/features/notifications/push/local_push_display.dart';
import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';
import 'package:driver_health_app/features/notifications/push/push_opener.dart';
import 'package:driver_health_app/features/notifications/push/push_payload.dart';
import 'package:driver_health_app/features/notifications/push/push_registrar.dart';
import 'package:flutter/foundation.dart';
import 'package:logging/logging.dart';

/// Wires push into the app: follows the session for registration, shows
/// pushes received in the foreground, and opens the ones the driver taps.
/// Push only supplements the in-app center (which polls) and the SMS and
/// e-mail sent to emergency contacts; nothing here is life-critical.
class PushNotifications {
  new({
    required this._sessions,
    required this._messaging,
    required this._registrar,
    required this._opener,
    required this._display,
    required this._onReceived,
  });

  static final _log = Logger('PushNotifications');

  final SessionManager _sessions;
  final PushMessagingClient _messaging;
  final PushRegistrar _registrar;
  final PushOpener _opener;
  final LocalPushDisplay? _display;

  /// Refreshes in-app data (badge, center) when a push arrives.
  final VoidCallback _onReceived;

  final _shown = RecentReferences();
  final _subscriptions = <StreamSubscription<Object?>>[];
  int? _registeredEpoch;
  bool _started = false;

  Future<void> start() async {
    if (_started) return;
    _started = true;
    _sessions
      ..addListener(_followSession)
      ..addSignOutHook(_registrar.beforeSignOut);
    _subscriptions
      ..add(_messaging.foregroundMessages.listen(_received))
      ..add(_messaging.openedMessages.listen((e) => _opener.open(e.payload)));
    try {
      await _display?.initialize(onTap: _opener.open);
      final launched =
          await _messaging.initialMessage() ??
          await _display?.launchPayload().then(
            (p) => p == null ? null : PushEvent(payload: p),
          );
      if (launched != null) _opener.open(launched.payload);
    } on Object catch (error) {
      _log.warning('Push start-up incomplete: ${error.runtimeType}');
    }
    _followSession();
  }

  /// Readiness may have changed (route, lock): open a waiting push.
  void retryOpening() => unawaited(_opener.retry());

  void _received(PushEvent event) {
    _onReceived();
    if (!_shown.add(event.payload.reference)) return;
    unawaited(
      _display?.show(event).catchError((Object error) {
        _log.warning('Push not shown: ${error.runtimeType}');
      }),
    );
  }

  void _followSession() {
    final state = _sessions.state;
    switch (state) {
      case AuthSignedIn(accountState: AccountState.active):
        final epoch = _sessions.sessionEpoch;
        if (_registeredEpoch != epoch) {
          _registeredEpoch = epoch;
          unawaited(_registrar.signedIn(epoch));
        }
        retryOpening();
      case AuthSignedIn():
        // Onboarding: the server only registers active accounts.
        break;
      case AuthSignedOut():
        if (_registeredEpoch != null) {
          _registeredEpoch = null;
          _shown.clear();
          _opener.reset();
          unawaited(_registrar.signedOut());
        }
      case AuthUnknown():
        break;
    }
  }

  Future<void> dispose() async {
    _sessions
      ..removeListener(_followSession)
      ..removeSignOutHook(_registrar.beforeSignOut);
    for (final subscription in _subscriptions) {
      await subscription.cancel();
    }
    await _registrar.dispose();
  }
}
