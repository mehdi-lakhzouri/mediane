import 'package:driver_health_app/core/presentation/motion/motion.dart';
import 'package:driver_health_app/core/presentation/widgets/surface_card.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/application/car_controller.dart';
import 'package:driver_health_app/features/car/data/remote_car_repository.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:driver_health_app/features/car/presentation/screens/car_screen.dart';
import 'package:driver_health_app/features/car/presentation/widgets/car_stage.dart';
import 'package:driver_health_app/features/car/presentation/widgets/pairing_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';

const _title = TextStyle(
  color: Colors.white,
  fontSize: 17,
  fontWeight: FontWeight.w800,
);
const _muted = TextStyle(color: AppColors.slate, fontSize: 13.5, height: 1.35);
const _figures = [FontFeature.tabularFigures()];

/// "12 s ago", "8 min ago": how fresh a report is.
String timeAgo(DateTime at, {DateTime? now}) {
  final d = (now ?? DateTime.now()).difference(at);
  if (d.inSeconds < 60) return '${d.inSeconds.clamp(0, 59)} s ago';
  if (d.inMinutes < 60) return '${d.inMinutes} min ago';
  if (d.inHours < 24) return '${d.inHours} h ago';
  return '${d.inDays} d ago';
}

class _Dot extends StatelessWidget {
  const new(this.color, {this.size = 8});

  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => AnimatedContainer(
    duration: Motion.medium,
    width: size,
    height: size,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

/// Compact link indicator on the car stage ("Mediane · live").
class LinkChip extends StatelessWidget {
  const new({
    required this.icon,
    required this.label,
    required this.color,
    this.live = false,
    super.key,
  });

  final IconData icon;
  final String label;
  final Color color;

  /// Breathing dot: data is arriving right now.
  final bool live;

  @override
  Widget build(BuildContext context) {
    Widget dot = _Dot(color, size: 7);
    if (live && !Motion.reduced(context)) {
      dot = dot
          .animate(onPlay: (c) => c.repeat(reverse: true))
          .fade(begin: 1, end: 0.25, duration: 900.ms);
    }
    return AnimatedContainer(
      duration: Motion.medium,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 15, color: color),
          const SizedBox(width: 6),
          // Large text sizes: shorten the label rather than overflow.
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: AppColors.ice,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(width: 7),
          dot,
        ],
      ),
    );
  }
}

/// Speed, steering and sensor health in one strip under the stage.
class TelemetryStrip extends StatelessWidget {
  const new({required this.status, super.key});

  final CarStatus status;

  @override
  Widget build(BuildContext context) {
    final faulty = [
      if (status.faults & 1 != 0) 'front',
      if (status.faults & 2 != 0) 'right',
      if (status.faults & 4 != 0) 'rear',
    ];
    final sensorsOk = status.sensorLink && faulty.isEmpty;
    return SurfaceCard(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
      child: IntrinsicHeight(
        child: Row(
          children: [
            _Cell(label: 'Speed', value: '${status.speed}', unit: '%'),
            const _Divider(),
            _Cell(
              label: 'Steering',
              value: '${status.steering - 90}',
              unit: '°',
              leading: AnimatedRotation(
                turns: (status.steering - 90) / 360,
                duration: Motion.medium,
                child: const Icon(
                  Icons.navigation_rounded,
                  size: 14,
                  color: AppColors.cyan,
                ),
              ),
            ),
            const _Divider(),
            _Cell(
              label: 'Sensors',
              value: sensorsOk
                  ? 'OK'
                  : faulty.isEmpty
                  ? 'No link'
                  : faulty.join(', '),
              color: sensorsOk ? AppColors.mint : AppColors.coral,
            ),
          ],
        ),
      ),
    );
  }
}

class _Divider extends StatelessWidget {
  const new();

  @override
  Widget build(BuildContext context) => VerticalDivider(
    width: 1,
    thickness: 1,
    color: AppColors.slate.withValues(alpha: 0.18),
  );
}

class _Cell extends StatelessWidget {
  const new({
    required this.label,
    required this.value,
    this.unit,
    this.leading,
    this.color = Colors.white,
  });

  final String label;
  final String value;
  final String? unit;
  final Widget? leading;
  final Color color;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Column(
      children: [
        Eyebrow(label),
        const SizedBox(height: 6),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            if (leading != null) ...[leading!, const SizedBox(width: 4)],
            Flexible(
              child: AnimatedSwitcher(
                duration: Motion.short,
                child: Text(
                  value,
                  key: ValueKey(value),
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: color,
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    fontFeatures: _figures,
                  ),
                ),
              ),
            ),
            if (unit != null)
              Text(
                unit == '°' ? '°' : ' $unit',
                style: const TextStyle(color: AppColors.slate, fontSize: 13),
              ),
          ],
        ),
      ],
    ),
  );
}

/// The drive unit's emergency pull-over, as the five steps it runs.
class PullOverTrack extends StatelessWidget {
  const new({required this.state, super.key});

  final String state;

  static const _steps = [
    ('WARN', 'Hazards on'),
    ('CHECK', 'Check roadside'),
    ('MOVE', 'Move to curb'),
    ('STRAIGHTEN', 'Straighten'),
    ('PARKED', 'Parked'),
  ];

  /// Shown during a pull-over and once the car stopped after one.
  static bool shows(String state) =>
      _steps.any((s) => s.$1 == state) || state == 'STOP_IN_LANE';

  @override
  Widget build(BuildContext context) {
    final inLane = state == 'STOP_IN_LANE';
    final current = inLane ? 2 : _steps.indexWhere((s) => s.$1 == state);
    final finished = state == 'PARKED';
    final accent = inLane
        ? AppColors.coral
        : finished
        ? AppColors.mint
        : AppColors.amber;
    final caption = inLane
        ? 'The roadside was not clear: the car stopped in its lane.'
        : finished
        ? 'The car is parked against the curb, brakes on.'
        : 'Step ${current + 1} of 5 · ${_steps[current].$2}';

    return SurfaceCard(
      highlighted: !finished,
      accent: accent,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                finished ? Icons.verified_rounded : Icons.warning_amber_rounded,
                color: accent,
                size: 20,
              ),
              const SizedBox(width: 8),
              Eyebrow('Emergency pull-over', color: accent),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              for (var i = 0; i < _steps.length; i++) ...[
                if (i > 0) const SizedBox(width: 5),
                Expanded(
                  child: AnimatedContainer(
                    duration: Motion.long,
                    curve: Motion.emphasized,
                    height: i == current && !finished ? 6 : 4,
                    decoration: BoxDecoration(
                      color: i <= current
                          ? accent
                          : AppColors.slate.withValues(alpha: 0.2),
                      borderRadius: BorderRadius.circular(99),
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 10),
          RollingText(
            caption,
            style: const TextStyle(
              color: AppColors.ice,
              fontSize: 14,
              height: 1.35,
            ),
          ),
        ],
      ),
    );
  }
}

/// What happened in the car, newest first, on a rail coloured by state.
/// New entries slide in; the ones already shown stay still.
class CarTimeline extends StatelessWidget {
  const new({required this.entries, super.key});

  final List<CarTimelineEntry> entries;

  @override
  Widget build(BuildContext context) {
    final shown = entries.take(8).toList();
    return SurfaceCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Eyebrow('What happened'),
          const SizedBox(height: 12),
          if (shown.isEmpty)
            const Text(
              'Nothing yet. State changes of the car will appear here.',
              style: _muted,
            )
          else
            for (final (i, e) in shown.indexed)
              _TimelineRow(
                key: ValueKey(e.at.toIso8601String() + e.text),
                entry: e,
                first: i == 0,
                last: i == shown.length - 1,
              ),
        ],
      ),
    );
  }
}

class _TimelineRow extends StatelessWidget {
  const new({
    required this.entry,
    required this.first,
    required this.last,
    super.key,
  });

  final CarTimelineEntry entry;
  final bool first;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final emergency = entry.text.startsWith('Emergency');
    final tone = emergency
        ? CarTone.pullingOver
        : CarTone.forState(entry.state);
    final color = tone == CarTone.unknown ? AppColors.slate : tone.color;
    final row = IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 18,
            child: Column(
              children: [
                Container(
                  width: 2,
                  height: 6,
                  color: first
                      ? Colors.transparent
                      : AppColors.slate.withValues(alpha: 0.2),
                ),
                Container(
                  width: first ? 12 : 9,
                  height: first ? 12 : 9,
                  decoration: BoxDecoration(
                    color: first ? color : AppColors.navy900,
                    shape: BoxShape.circle,
                    border: Border.all(color: color, width: 2),
                  ),
                ),
                Expanded(
                  child: Container(
                    width: 2,
                    color: last
                        ? Colors.transparent
                        : AppColors.slate.withValues(alpha: 0.2),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: last ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    entry.text,
                    style: TextStyle(
                      color: emergency ? AppColors.amber : Colors.white,
                      fontSize: 15,
                      fontWeight: first ? FontWeight.w700 : FontWeight.w500,
                      height: 1.3,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${_clock(entry.at)} · ${timeAgo(entry.at)}',
                    style: const TextStyle(
                      color: AppColors.slate,
                      fontSize: 12.5,
                      fontFeatures: _figures,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
    if (Motion.reduced(context)) return row;
    return row
        .animate()
        .fadeIn(duration: Motion.medium)
        .slideY(begin: -0.25, end: 0, curve: Motion.emphasized);
  }

  static String _clock(DateTime at) {
    final t = at.toLocal();
    String two(int v) => v.toString().padLeft(2, '0');
    return '${two(t.hour)}:${two(t.minute)}:${two(t.second)}';
  }
}

/// A command from the cabin unit on its way to the car.
class PendingCommandBanner extends StatelessWidget {
  const new({required this.kind, super.key});

  final String kind;

  @override
  Widget build(BuildContext context) {
    final emergency = kind == 'EMERGENCY';
    final color = emergency ? AppColors.amber : AppColors.cyan;
    Widget icon = Icon(
      emergency ? Icons.warning_amber_rounded : Icons.restart_alt_rounded,
      color: color,
      size: 26,
    );
    if (emergency && !Motion.reduced(context)) {
      icon = icon
          .animate(onPlay: (c) => c.repeat(reverse: true))
          .scaleXY(begin: 1, end: 1.15, duration: 500.ms);
    }
    return DecoratedBox(
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: 0.6)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            icon,
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    emergency ? 'Emergency sent to the car' : 'Reset sent',
                    style: _title,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    emergency
                        ? 'The car collects it within a second, then pulls '
                              'over.'
                        : 'The car goes back to ready once it collects it.',
                    style: _muted,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// "On this phone": Bluetooth is only needed to set up the car's network.
class BluetoothSetupCard extends StatelessWidget {
  const new({required this.onPair, this.primary = false, super.key});

  final VoidCallback onPair;

  /// The main action of the screen (no car known yet).
  final bool primary;

  @override
  Widget build(BuildContext context) => SurfaceCard(
    onTap: onPair,
    child: Row(
      children: [
        const Hero(tag: bluetoothBadgeHeroTag, child: BluetoothBadge()),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                primary ? 'Pair with Bluetooth' : 'Set up with Bluetooth',
                style: _title,
              ),
              const SizedBox(height: 3),
              Text(
                primary
                    ? 'Keep the phone next to the car. The 6-digit PIN is on '
                          "the robot's label."
                    : "Only needed to change the car's WiFi. Keep the phone "
                          'next to the car.',
                style: _muted,
              ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        const Icon(Icons.chevron_right_rounded, color: AppColors.slate),
      ],
    ),
  );
}

/// Bluetooth link with the car.
class LinkCard extends StatelessWidget {
  const new({
    required this.link,
    required this.name,
    required this.onReconnect,
    this.firmware,
    super.key,
  });

  final CarLink link;
  final String name;
  final String? firmware;
  final VoidCallback onReconnect;

  @override
  Widget build(BuildContext context) {
    final (color, text) = switch (link) {
      CarLink.connected => (AppColors.mint, 'Connected over Bluetooth'),
      CarLink.connecting => (AppColors.cyan, 'Connecting...'),
      CarLink.none ||
      CarLink.disconnected => (AppColors.slate, 'Out of Bluetooth range'),
    };
    return SurfaceCard(
      child: Row(
        children: [
          Hero(
            tag: bluetoothBadgeHeroTag,
            child: BluetoothBadge(active: link == CarLink.connected),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, style: _title),
                const SizedBox(height: 4),
                Row(
                  children: [
                    _Dot(color),
                    const SizedBox(width: 6),
                    Flexible(child: Text(text, style: _muted)),
                  ],
                ),
                if (firmware != null && link == CarLink.connected)
                  Text('Firmware $firmware', style: _muted),
              ],
            ),
          ),
          if (link == CarLink.connecting)
            const SizedBox.square(
              dimension: 22,
              child: CircularProgressIndicator(
                strokeWidth: 2.5,
                color: AppColors.cyan,
              ),
            )
          else if (link != CarLink.connected)
            TextButton(onPressed: onReconnect, child: const Text('Connect')),
        ],
      ),
    );
  }
}

/// The network the car uses to reach the server.
class NetworkCard extends StatelessWidget {
  const new({required this.status, this.onEdit, super.key});

  final NetworkStatus? status;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final s = status;
    final color = switch (s?.state) {
      NetworkState.connected => AppColors.mint,
      NetworkState.connecting => AppColors.cyan,
      NetworkState.unsupported => AppColors.amber,
      NetworkState.failed ||
      NetworkState.refused ||
      NetworkState.error => AppColors.coral,
      _ => AppColors.slate,
    };
    final icon = s?.mode == NetworkMode.gsm
        ? Icons.sim_card_outlined
        : Icons.wifi_rounded;
    return SurfaceCard(
      onTap: onEdit,
      child: Row(
        children: [
          Icon(icon, color: AppColors.cyan, size: 28),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Eyebrow('Network'),
                const SizedBox(height: 4),
                Row(
                  children: [
                    _Dot(color),
                    const SizedBox(width: 6),
                    Flexible(child: Text(networkLabel(s), style: _title)),
                  ],
                ),
                if (s != null && s.detail.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(s.detail, style: _muted),
                ],
              ],
            ),
          ),
          if (onEdit != null)
            const Icon(Icons.chevron_right_rounded, color: AppColors.slate),
        ],
      ),
    );
  }
}

/// Car-wide link to the server, for the stage's chips.
LinkChip remoteChip(RemoteCar car) => car.online
    ? const LinkChip(
        icon: Icons.cloud_done_outlined,
        label: 'Mediane · live',
        color: AppColors.mint,
        live: true,
      )
    : LinkChip(
        icon: Icons.cloud_off_outlined,
        label: car.reportedAt == null
            ? 'Mediane · never reported'
            : 'Mediane · ${timeAgo(car.reportedAt!)}',
        color: AppColors.slate,
      );

/// Bluetooth link from this phone, for the stage's chips.
LinkChip bluetoothChip(CarLink link, {required bool paired}) => switch (link) {
  CarLink.connected => const LinkChip(
    icon: Icons.bluetooth_connected_rounded,
    label: 'Bluetooth · nearby',
    color: AppColors.cyan,
    live: true,
  ),
  CarLink.connecting => const LinkChip(
    icon: Icons.bluetooth_searching_rounded,
    label: 'Bluetooth · connecting',
    color: AppColors.cyan,
  ),
  _ => LinkChip(
    icon: Icons.bluetooth_disabled_rounded,
    label: paired ? 'Bluetooth · out of range' : 'Bluetooth · not set up',
    color: AppColors.slate,
  ),
};
