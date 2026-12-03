import 'package:driver_health_app/core/presentation/motion/motion.dart';
import 'package:driver_health_app/core/presentation/widgets/gradient_button.dart';
import 'package:driver_health_app/core/presentation/widgets/surface_card.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The three setup steps, with who acts at each: the administrator assigns
/// the unit, the driver gives the car its network, Mediane confirms it.
class CarSetupTrack extends StatelessWidget {
  const new({
    required this.setup,
    required this.online,
    this.serial,
    super.key,
  });

  final CarSetup setup;

  /// The car reported in the last few seconds.
  final bool online;
  final String? serial;

  @override
  Widget build(BuildContext context) {
    final reached = switch (setup) {
      CarSetup.unassigned => 0,
      CarSetup.networkPending => 1,
      CarSetup.connected => 3,
    };
    final steps = [
      (
        Icons.assignment_ind_rounded,
        reached > 0 ? 'Unit assigned' : 'Waiting for a unit',
        reached > 0
            ? 'Unit ${serial ?? ''} is yours.'
            : 'Your administrator assigns you a cabin unit. You will be '
                  'told here and in your notifications.',
      ),
      (
        Icons.bluetooth_searching_rounded,
        reached > 1 ? 'Network set up' : 'Network to set up',
        'Next to the car: Bluetooth, the PIN on its label, then WiFi or '
            "your phone's hotspot.",
      ),
      (
        Icons.cloud_done_rounded,
        'Vehicle online',
        reached > 2
            ? online
                  ? 'Mediane receives its status.'
                  : 'Set up. It is not reporting right now.'
            : 'Confirmed as soon as the car first reports to Mediane.',
      ),
    ];
    return Semantics(
      container: true,
      label:
          'Setup, step ${reached.clamp(0, 2) + 1} of 3: '
          '${steps[reached.clamp(0, 2)].$2}',
      child: SurfaceCard(
        highlighted: setup == CarSetup.networkPending,
        accent: AppColors.amber,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final (i, (icon, title, body)) in steps.indexed)
              _TrackStep(
                icon: icon,
                title: title,
                body: body,
                done: reached > i,
                current: reached == i,
                last: i == steps.length - 1,
              ),
          ],
        ),
      ),
    );
  }
}

class _TrackStep extends StatelessWidget {
  const new({
    required this.icon,
    required this.title,
    required this.body,
    required this.done,
    required this.current,
    required this.last,
  });

  final IconData icon;
  final String title;
  final String body;
  final bool done;
  final bool current;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final color = done
        ? AppColors.mint
        : current
        ? AppColors.amber
        : AppColors.slate.withValues(alpha: 0.5);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Column(
            children: [
              AnimatedContainer(
                duration: Motion.medium,
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: color.withValues(alpha: done || current ? 0.16 : 0.08),
                  border: Border.all(color: color, width: current ? 2 : 1),
                ),
                child: Icon(
                  done ? Icons.check_rounded : icon,
                  size: 18,
                  color: color,
                ),
              ),
              if (!last)
                Expanded(
                  child: Container(
                    width: 2,
                    margin: const EdgeInsets.symmetric(vertical: 4),
                    color: done
                        ? AppColors.mint.withValues(alpha: 0.5)
                        : AppColors.slate.withValues(alpha: 0.2),
                  ),
                ),
            ],
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(top: 6, bottom: last ? 0 : 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      color: done || current ? Colors.white : AppColors.slate,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    body,
                    style: const TextStyle(
                      color: AppColors.slate,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Home reminder while the assigned unit's car is not connected yet.
class ConnectCarReminder extends StatelessWidget {
  const new({required this.serial, required this.onConnect, super.key});

  static const reminderKey = Key('home.connectCar');

  final String? serial;
  final VoidCallback onConnect;

  @override
  Widget build(BuildContext context) {
    final unit = serial == null ? 'Your cabin unit' : 'Unit $serial';
    final card = Semantics(
      button: true,
      label: 'Connect your car. $unit is assigned to you.',
      excludeSemantics: true,
      child: SurfaceCard(
        key: reminderKey,
        highlighted: true,
        accent: AppColors.amber,
        onTap: onConnect,
        child: Row(
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: BoxDecoration(
                color: AppColors.amber.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(14),
              ),
              child: const Icon(
                Icons.bluetooth_searching_rounded,
                color: AppColors.amber,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Connect your car',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    '$unit is assigned to you. Set up its network next to '
                    'the car: Mediane cannot watch over you until then.',
                    style: const TextStyle(color: AppColors.ice, height: 1.35),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded, color: AppColors.ice),
          ],
        ),
      ),
    );
    if (Motion.reduced(context)) return card;
    // One soft pulse when it appears: it is the next thing to do.
    return card.animate().shimmer(
      delay: 600.ms,
      duration: 1400.ms,
      color: AppColors.amber.withValues(alpha: 0.18),
    );
  }
}

/// Once per app launch: the prompt shown on the home screen while a unit
/// waits to be connected.
final NotifierProvider<ConnectCarPrompted, bool> connectCarPromptedProvider =
    NotifierProvider(ConnectCarPrompted.new);

class ConnectCarPrompted extends Notifier<bool> {
  @override
  bool build() => false;

  /// Returns `true` the first time only.
  bool claim() {
    if (state) return false;
    state = true;
    return true;
  }
}

/// Asks the driver to connect their car now. Resolves to `true` when they
/// accept.
Future<bool> showConnectCarPrompt(BuildContext context, {String? serial}) =>
    showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      backgroundColor: AppColors.navy900,
      builder: (context) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  color: AppColors.amber.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(16),
                ),
                child: const Icon(
                  Icons.directions_car_filled_rounded,
                  color: AppColors.amber,
                  size: 30,
                ),
              ),
              const SizedBox(height: 16),
              Semantics(
                header: true,
                child: const Text(
                  'Your cabin unit is waiting',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 24,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '${serial == null ? 'A unit' : 'Unit $serial'} is assigned '
                'to you. Connect the car once, next to it, and Mediane '
                'starts watching over you.',
                style: const TextStyle(
                  color: AppColors.ice,
                  fontSize: 16,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 16),
              for (final (icon, text) in const [
                (Icons.power_settings_new_rounded, 'Switch the car on'),
                (Icons.pin_outlined, "Have the PIN on the robot's label"),
                (Icons.wifi_rounded, 'Know your WiFi or turn on a hotspot'),
              ])
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 5),
                  child: Row(
                    children: [
                      Icon(icon, size: 20, color: AppColors.cyan),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          text,
                          style: const TextStyle(
                            color: AppColors.ice,
                            fontSize: 15,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: 20),
              GradientButton(
                label: 'Connect now',
                onPressed: () => Navigator.of(context).pop(true),
              ),
              const SizedBox(height: 4),
              Center(
                child: TextButton(
                  onPressed: () => Navigator.of(context).pop(false),
                  child: const Text(
                    'Later',
                    style: TextStyle(color: AppColors.slate),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    ).then((accepted) => accepted ?? false);

/// Plain line for the setup stage, for cards and semantics.
String setupLabel(CarSetup setup, {required bool online}) => switch (setup) {
  CarSetup.unassigned => 'No unit assigned',
  CarSetup.networkPending => 'Network to set up',
  CarSetup.connected => online ? 'Vehicle online' : 'Vehicle offline',
};
