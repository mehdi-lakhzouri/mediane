import 'dart:async';

import 'package:driver_health_app/app/router/app_routes.dart';
import 'package:driver_health_app/features/notifications/domain/app_notification.dart';
import 'package:driver_health_app/features/notifications/push/push_payload.dart';
import 'package:logging/logging.dart';

/// Opens the screen a tapped push points to.
///
/// A push carries only an opaque reference. It is resolved through the API
/// with the session of whoever is signed in *now*, so:
/// - nothing opens before sign-in, startup and biometric unlock are done
///   (the reference waits in memory, never on disk);
/// - a push meant for another account (shared phone, account switch) is
///   answered 404 by the server and only opens the notification center;
/// - only in-app paths are followed, never a web address.
class PushOpener {
  new({
    required this._fetch,
    required this._markRead,
    required this._isReady,
    required this._navigate,
  });

  static final _log = Logger('PushOpener');

  /// Tabs are switched to; every other destination is pushed on top.
  static const Set<String> tabRoutes = {
    AppRoutes.home,
    AppRoutes.history,
    AppRoutes.family,
    AppRoutes.profile,
  };

  final Future<AppNotification> Function(String id) _fetch;
  final Future<void> Function(String id) _markRead;

  /// Signed in, active, unlocked, and past the startup screens.
  final bool Function() _isReady;

  final void Function(String location, {required bool replace}) _navigate;

  final _opened = RecentReferences();
  String? _pending;
  bool _opening = false;

  /// The driver tapped a push (background, terminated or foreground).
  void open(PushPayload payload) {
    if (!_opened.add(payload.reference)) return;
    _pending = payload.reference;
    unawaited(retry());
  }

  /// Called whenever readiness may have changed (auth, lock, route).
  Future<void> retry() async {
    final reference = _pending;
    if (reference == null || _opening || !_isReady()) return;
    _opening = true;
    _pending = null;
    try {
      final notification = await _fetch(reference);
      final link = safeLink(notification.link);
      unawaited(_markRead(reference).catchError((Object _) {}));
      if (link == null) {
        _navigate(AppRoutes.notifications, replace: false);
      } else {
        _navigate(link, replace: tabRoutes.contains(link));
      }
    } on Object catch (error) {
      // Not this account's, gone, or offline: the center shows what exists.
      _log.info('Push reference not opened: ${error.runtimeType}');
      if (_isReady()) _navigate(AppRoutes.notifications, replace: false);
    } finally {
      _opening = false;
    }
  }

  /// Signed out: a waiting reference belonged to the previous session.
  void reset() {
    _pending = null;
    _opened.clear();
  }

  /// An in-app path (`/incidents/<id>`), or `null` for anything else.
  static String? safeLink(String? link) {
    if (link == null || !link.startsWith('/') || link.startsWith('//')) {
      return null;
    }
    final uri = Uri.tryParse(link);
    if (uri == null || uri.hasScheme || uri.hasAuthority) return null;
    return link;
  }
}
