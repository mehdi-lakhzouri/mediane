import 'package:driver_health_app/app/router/app_router.dart';
import 'package:driver_health_app/core/theme/app_theme.dart';
import 'package:driver_health_app/features/notifications/push/push_providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class CabinGuardApp extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(appRouterProvider);
    // Starts push (registration, foreground display, taps) when available.
    ref.watch(pushNotificationsProvider);

    return MaterialApp.router(
      title: 'Mediane',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      routerConfig: router,
      builder: (context, child) => AnnotatedRegion<SystemUiOverlayStyle>(
        value: const SystemUiOverlayStyle(
          statusBarColor: Colors.transparent,
          statusBarIconBrightness: Brightness.light,
          statusBarBrightness: Brightness.dark,
          systemNavigationBarColor: Colors.transparent,
          systemNavigationBarIconBrightness: Brightness.light,
          systemNavigationBarDividerColor: Colors.transparent,
        ),
        child: child ?? const SizedBox.shrink(),
      ),
    );
  }
}
