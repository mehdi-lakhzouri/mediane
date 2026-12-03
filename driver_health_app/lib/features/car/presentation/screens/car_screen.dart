import 'dart:async';

import 'package:driver_health_app/app/router/app_routes.dart';
import 'package:driver_health_app/core/presentation/widgets/confirm_dialog.dart';
import 'package:driver_health_app/core/presentation/widgets/content_page.dart';
import 'package:driver_health_app/core/presentation/widgets/inline_message.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/application/car_controller.dart';
import 'package:driver_health_app/features/car/application/remote_car_provider.dart';
import 'package:driver_health_app/features/car/data/remote_car_repository.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:driver_health_app/features/car/presentation/widgets/car_stage.dart';
import 'package:driver_health_app/features/car/presentation/widgets/car_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

/// My car: the car's live state through Mediane (anywhere), its emergency
/// pull-over and history, then what this phone can do over Bluetooth
/// (pairing, network setup).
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
      message:
          'The phone will unpair from the car. '
          'The car keeps its network settings.',
      confirmLabel: 'Forget',
    );
    if (ok && mounted) await ref.read(carControllerProvider.notifier).forget();
  }

  @override
  Widget build(BuildContext context) {
    final car = ref.watch(carControllerProvider);
    final controller = ref.read(carControllerProvider.notifier);
    // keeps showing the last answer while it refreshes
    final remoteValue = ref.watch(remoteCarProvider).value;
    final remote = remoteValue != null && remoteValue.paired
        ? remoteValue
        : null;
    final nearby = car.link == CarLink.connected;

    // Over Bluetooth the state is fresher: used when the phone is next to it.
    final status = nearby
        ? car.car
        : remote == null
        ? null
        : remote.online
        ? remote.status
        : null;
    final live = status != null && status.online;
    final (headline, caption) = _summary(remote, status, nearby: nearby);

    return ContentPage(
      title: 'My car',
      subtitle:
          car.savedName ?? 'Live state of your robot car, wherever you are.',
      onBack: () => context.pop(),
      onRefresh: () async {
        ref.invalidate(remoteCarProvider);
        try {
          await ref.read(remoteCarProvider.future);
        } on Object {
          // The stage keeps the last state; polling retries on its own.
        }
      },
      entranceKey: (car.paired, remoteValue != null),
      children: [
        if (remote?.pendingCommand != null) ...[
          PendingCommandBanner(kind: remote!.pendingCommand!),
          const SizedBox(height: 12),
        ],
        CarStage(
          status: status,
          headline: headline,
          caption: caption,
          chips: [
            if (remote != null) remoteChip(remote),
            bluetoothChip(car.link, paired: car.paired),
          ],
        ),
        const SizedBox(height: 12),
        if (live && PullOverTrack.shows(status.state)) ...[
          PullOverTrack(state: status.state),
          const SizedBox(height: 12),
        ],
        if (live) ...[
          TelemetryStrip(status: status),
          const SizedBox(height: 12),
        ],
        if (remote != null) ...[
          CarTimeline(entries: remote.timeline),
          const SizedBox(height: 12),
        ],
        const SizedBox(height: 12),
        const Padding(
          padding: EdgeInsets.only(left: 4, bottom: 10),
          child: Eyebrow('On this phone'),
        ),
        if (!car.paired)
          BluetoothSetupCard(
            primary: remote == null,
            onPair: () => unawaited(context.push(AppRoutes.carPair)),
          )
        else ...[
          if (car.error != null) ...[
            InlineMessage(message: car.error!),
            const SizedBox(height: 12),
          ],
          LinkCard(
            link: car.link,
            name: car.savedName ?? 'My car',
            firmware: car.info?.firmware,
            onReconnect: () => unawaited(controller.reconnect()),
          ),
          if (nearby) ...[
            const SizedBox(height: 12),
            NetworkCard(
              status: car.network,
              onEdit: () => unawaited(context.push(AppRoutes.carNetwork)),
            ),
          ],
          const SizedBox(height: 12),
          const InlineMessage(
            tone: InlineMessageTone.info,
            icon: Icons.shield_outlined,
            message:
                'The app only reads the car and sets up its network. It can '
                'never drive or stop it.',
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => unawaited(_forget()),
              icon: const Icon(Icons.link_off_rounded, color: AppColors.coral),
              label: const Text(
                'Forget this car',
                style: TextStyle(color: AppColors.coral),
              ),
            ),
          ),
        ],
      ],
    );
  }

  /// The stage's headline and the line under it.
  static (String, String) _summary(
    RemoteCar? remote,
    CarStatus? status, {
    required bool nearby,
  }) {
    if (status != null && status.online) {
      final source = nearby
          ? 'Live over Bluetooth'
          : 'Live · updated ${timeAgo(remote!.reportedAt ?? DateTime.now())}';
      final detail = switch (status.state) {
        'NORMAL' => ' · ${status.speed} % power',
        _ when status.pullingOver => ' · do not approach the car',
        _ => '',
      };
      return (status.label, '$source$detail');
    }
    if (remote == null) {
      return nearby
          ? ('Waiting for the car', 'Connected over Bluetooth.')
          : (
              'No car yet',
              'Pair the robot car to see it here and set up its network.',
            );
    }
    if (remote.online) {
      return (
        'Drive unit not answering',
        'The car is online, but its drive unit does not reply.',
      );
    }
    final at = remote.reportedAt;
    if (at == null) {
      return (
        'Waiting for the car',
        'It has not reported yet. Set up its WiFi with Bluetooth below.',
      );
    }
    final last = remote.status?.label;
    return (
      'Offline',
      'Last report ${timeAgo(at)}'
          '${last == null || last.isEmpty ? '' : ' · it was: $last'}',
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
