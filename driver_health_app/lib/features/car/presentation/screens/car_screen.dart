import 'dart:async';

import 'package:driver_health_app/app/router/app_routes.dart';
import 'package:driver_health_app/core/presentation/widgets/confirm_dialog.dart';
import 'package:driver_health_app/core/presentation/widgets/content_page.dart';
import 'package:driver_health_app/core/presentation/widgets/gradient_button.dart';
import 'package:driver_health_app/core/presentation/widgets/inline_message.dart';
import 'package:driver_health_app/core/presentation/widgets/surface_card.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/application/car_controller.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:driver_health_app/features/car/presentation/widgets/car_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

/// My car: the paired robot car, its live state and its network.
class CarScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<CarScreen> createState() => _CarScreenState();
}

class _CarScreenState extends ConsumerState<CarScreen> {
  @override
  void initState() {
    super.initState();
    // Reconnect to the paired car when the screen opens.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final car = ref.read(carControllerProvider);
      if (car.paired && car.link != CarLink.connected) {
        unawaited(ref.read(carControllerProvider.notifier).reconnect());
      }
    });
  }

  Future<void> _forget() async {
    final ok = await showConfirmDialog(
      context,
      title: 'Forget this car?',
      message: 'The phone will unpair from the car. The car keeps its network settings.',
      confirmLabel: 'Forget',
    );
    if (ok && mounted) await ref.read(carControllerProvider.notifier).forget();
  }

  @override
  Widget build(BuildContext context) {
    final car = ref.watch(carControllerProvider);
    final controller = ref.read(carControllerProvider.notifier);

    return ContentPage(
      title: 'My car',
      subtitle: car.paired
          ? car.savedName
          : 'Pair the robot car to set its network and see its state.',
      onBack: () => context.pop(),
      entranceKey: car.paired,
      children: [
        if (!car.paired) ...[
          const SurfaceCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.directions_car_filled_outlined,
                  color: AppColors.cyan,
                  size: 36,
                ),
                SizedBox(height: 12),
                Text(
                  'No car paired yet',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                SizedBox(height: 6),
                Text(
                  'Turn the car on and keep the phone close. You will need the '
                  '6-digit PIN written on the robot.',
                  style: TextStyle(color: AppColors.slate, height: 1.4),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          GradientButton(
            label: 'Pair my car',
            onPressed: () => unawaited(context.push(AppRoutes.carPair)),
          ),
        ] else ...[
          if (car.error != null) ...[
            InlineMessage(message: car.error!),
            const SizedBox(height: 12),
          ],
          LinkCard(
            link: car.link,
            name: car.savedName ?? '',
            firmware: car.info?.firmware,
            onReconnect: () => unawaited(controller.reconnect()),
          ),
          const SizedBox(height: 12),
          if (car.link == CarLink.connected) ...[
            CarStatusCard(status: car.car),
            const SizedBox(height: 12),
            NetworkCard(
              status: car.network,
              onEdit: () => unawaited(context.push(AppRoutes.carNetwork)),
            ),
            const SizedBox(height: 12),
            const InlineMessage(
              tone: InlineMessageTone.info,
              icon: Icons.info_outline_rounded,
              message: 'Live over Bluetooth. The app shows the car but can never drive or stop it.',
            ),
          ],
          const SizedBox(height: 20),
          TextButton.icon(
            onPressed: () => unawaited(_forget()),
            icon: const Icon(Icons.link_off_rounded, color: AppColors.coral),
            label: const Text(
              'Forget this car',
              style: TextStyle(color: AppColors.coral),
            ),
          ),
        ],
      ],
    );
  }
}

/// Short text for a network state, shared by the screens.
String networkLabel(NetworkStatus? status) {
  if (status == null) return 'Unknown';
  final mode = switch (status.mode) {
    NetworkMode.wifi => 'WiFi',
    NetworkMode.gsm => 'GSM',
    NetworkMode.none => 'No network',
  };
  return switch (status.state) {
    NetworkState.notConfigured => 'Not set up',
    NetworkState.connecting => '$mode · connecting',
    NetworkState.connected => '$mode · connected',
    NetworkState.failed => '$mode · failed',
    NetworkState.unsupported => '$mode · saved, no module',
    NetworkState.refused => 'Refused',
    NetworkState.error => 'Error',
    NetworkState.unknown => mode,
  };
}
