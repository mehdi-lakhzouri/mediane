import 'dart:async';

import 'package:driver_health_app/features/notifications/push/push_installation_api.dart';
import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';
import 'package:logging/logging.dart';

/// The phone's registration for push, following the session:
/// - signed in and active: ask the permission, then register this phone's
///   address for the session (again for each new session, e.g. after a
///   password change, and whenever FCM rotates the address);
/// - before a sign-out the driver asked for: withdraw it on the server;
/// - signed out, for any reason: drop the address on the phone, so the next
///   account to sign in here gets a fresh one (clean account switching).
///
/// Failures are logged without the address and retried at the next start
/// or sign-in: push is an extra channel, never a reason to block the app.
class PushRegistrar {
  new({required this._messaging, required this._api, this.appVersion});

  static final _log = Logger('PushRegistrar');

  final PushMessagingClient _messaging;
  final PushInstallationApi _api;
  final String? appVersion;

  StreamSubscription<String>? _changes;

  /// `<epoch>|<address>` last registered; avoids repeating the same call.
  String? _registered;
  int? _epoch;
  bool _permissionDenied = false;

  /// Whether the driver refused notifications on this phone.
  bool get permissionDenied => _permissionDenied;

  /// The session [epoch] is signed in with an active account.
  Future<void> signedIn(int epoch) async {
    _epoch = epoch;
    _changes ??= _messaging.identifierChanges.listen(
      (identifier) => unawaited(_register(identifier)),
    );
    try {
      _permissionDenied = !await _messaging.requestPermission();
      if (_permissionDenied) return;
      final identifier = await _messaging.currentIdentifier();
      if (identifier != null) await _register(identifier);
    } on Object catch (error) {
      _log.warning('Push setup failed: ${error.runtimeType}');
    }
  }

  /// Called while the session is still valid, before the driver signs out.
  Future<void> beforeSignOut() async {
    if (_registered == null) return;
    // `_registered` stays set: signedOut() still drops the phone's address.
    await _api.unregister();
  }

  /// The session ended (sign-out, expiry, revocation).
  Future<void> signedOut() async {
    _epoch = null;
    await _changes?.cancel();
    _changes = null;
    final hadAddress = _registered != null;
    _registered = null;
    if (!hadAddress) return;
    try {
      await _messaging.deleteIdentifier();
    } on Object catch (error) {
      _log.warning('Push address not deleted: ${error.runtimeType}');
    }
  }

  Future<void> _register(String identifier) async {
    final epoch = _epoch;
    if (epoch == null || _permissionDenied) return;
    final key = '$epoch|$identifier';
    if (_registered == key) return;
    try {
      await _api.register(
        identifier: identifier,
        kind: _messaging.identifierKind,
        appVersion: appVersion,
      );
      // Still the same session: a sign-out meanwhile must not be undone.
      if (_epoch == epoch) _registered = key;
    } on Object catch (error) {
      _log.warning('Push registration failed: ${error.runtimeType}');
    }
  }

  Future<void> dispose() async {
    await _changes?.cancel();
    _changes = null;
  }
}
