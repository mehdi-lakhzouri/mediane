import 'dart:async';

import 'package:driver_health_app/app/router/app_router.dart';
import 'package:driver_health_app/core/network/network_providers.dart';
import 'package:driver_health_app/core/security/security_providers.dart';
import 'package:driver_health_app/core/session/account_state.dart';
import 'package:driver_health_app/core/session/auth_state.dart';
import 'package:driver_health_app/core/session/session_providers.dart';
import 'package:driver_health_app/core/state/data_changes.dart';
import 'package:driver_health_app/features/notifications/application/notifications_controller.dart';
import 'package:driver_health_app/features/notifications/push/local_push_display.dart';
import 'package:driver_health_app/features/notifications/push/push_installation_api.dart';
import 'package:driver_health_app/features/notifications/push/push_messaging_client.dart';
import 'package:driver_health_app/features/notifications/push/push_notifications.dart';
import 'package:driver_health_app/features/notifications/push/push_opener.dart';
import 'package:driver_health_app/features/notifications/push/push_registrar.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Set in bootstrap once Firebase is initialized. `null`: push is not
/// available on this build or device (tests, unsupported platform, Firebase
/// start-up failure), and the app works exactly as without it.
class PushSetup {
  const new({required this.messaging, this.display, this.appVersion});

  final PushMessagingClient messaging;
  final LocalPushDisplay? display;
  final String? appVersion;
}

final pushSetupProvider = Provider<PushSetup?>((ref) => null);

/// Locations where a tapped push must not open anything yet.
bool _settling(String path) =>
    path == AppRoutes.splash ||
    path == AppRoutes.unlock ||
    path.startsWith('/startup/') ||
    path.startsWith('/onboarding') ||
    path == AppRoutes.login;

final pushNotificationsProvider = Provider<PushNotifications?>((ref) {
  final setup = ref.watch(pushSetupProvider);
  if (setup == null) return null;
  final sessions = ref.watch(sessionManagerProvider);
  final appLock = ref.watch(appLockProvider);
  final router = ref.watch(appRouterProvider);
  final repository = ref.watch(notificationsRepositoryProvider);

  String currentPath() => router.routerDelegate.currentConfiguration.uri.path;

  final opener = PushOpener(
    fetch: repository.get,
    markRead: repository.markRead,
    isReady: () {
      final state = sessions.state;
      return state is AuthSignedIn &&
          state.accountState == AccountState.active &&
          !appLock.locked &&
          !_settling(currentPath());
    },
    navigate: (location, {required replace}) {
      if (replace) {
        router.go(location);
      } else {
        unawaited(router.push(location));
      }
    },
  );

  final push = PushNotifications(
    sessions: sessions,
    messaging: setup.messaging,
    display: setup.display,
    registrar: PushRegistrar(
      messaging: setup.messaging,
      api: PushInstallationApi(ref.watch(dioProvider)),
      appVersion: setup.appVersion,
    ),
    opener: opener,
    onReceived: () {
      ref.read(dataChangesProvider.notifier).markChanged();
      ref.invalidate(notificationsControllerProvider);
    },
  );

  appLock.addListener(push.retryOpening);
  router.routerDelegate.addListener(push.retryOpening);
  unawaited(push.start());
  ref.onDispose(() {
    appLock.removeListener(push.retryOpening);
    router.routerDelegate.removeListener(push.retryOpening);
    unawaited(push.dispose());
  });
  return push;
});
