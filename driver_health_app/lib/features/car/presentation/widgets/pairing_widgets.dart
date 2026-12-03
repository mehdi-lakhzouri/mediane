import 'dart:math' as math;

import 'package:driver_health_app/core/presentation/motion/motion.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:flutter/material.dart';

/// Hero tag shared by the Bluetooth badge on "My car" and the centre of the
/// radar, so opening the pairing screen reads as one continuous gesture.
const bluetoothBadgeHeroTag = 'car-bluetooth-badge';

/// Round Bluetooth mark used as the starting point of the pairing flow.
class BluetoothBadge extends StatelessWidget {
  const new({this.size = 48, this.active = false, super.key});

  final double size;

  /// Highlighted while the phone is searching or connected.
  final bool active;

  @override
  Widget build(BuildContext context) => AnimatedContainer(
    duration: Motion.medium,
    curve: Motion.standard,
    width: size,
    height: size,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      gradient: LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: active
            ? const [AppColors.cyan, AppColors.cobalt]
            : [
                AppColors.cyan.withValues(alpha: 0.2),
                AppColors.cobalt.withValues(alpha: 0.2),
              ],
      ),
      border: Border.all(color: AppColors.cyan.withValues(alpha: 0.5)),
    ),
    child: Icon(
      Icons.bluetooth_rounded,
      color: active ? AppColors.navy950 : AppColors.cyan,
      size: size * 0.5,
    ),
  );
}

/// A car heard by the radar: [closeness] is 0 at the edge, 1 next to the
/// phone, from the Bluetooth signal strength.
class RadarBlip {
  const new({required this.id, required this.closeness, this.selected = false});

  final String id;
  final double closeness;
  final bool selected;
}

/// Bluetooth rings around the phone; each car found sits closer to the
/// centre the stronger its signal.
class BluetoothRadar extends StatefulWidget {
  const new({required this.scanning, required this.blips, super.key});

  final bool scanning;
  final List<RadarBlip> blips;

  @override
  State<BluetoothRadar> createState() => _BluetoothRadarState();
}

class _BluetoothRadarState extends State<BluetoothRadar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2400),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(BluetoothRadar oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  void _sync() {
    final run = widget.scanning && !Motion.reduced(context);
    if (run && !_pulse.isAnimating) {
      _pulse.repeat();
    } else if (!run && _pulse.isAnimating) {
      _pulse.stop();
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 232,
    width: double.infinity,
    child: Stack(
      alignment: Alignment.center,
      children: [
        Positioned.fill(
          child: CustomPaint(
            painter: _RadarPainter(
              pulse: _pulse,
              scanning: widget.scanning,
              blips: widget.blips,
            ),
          ),
        ),
        Hero(
          tag: bluetoothBadgeHeroTag,
          child: BluetoothBadge(size: 64, active: widget.scanning),
        ),
      ],
    ),
  );
}

class _RadarPainter extends CustomPainter {
  new({required this.pulse, required this.scanning, required this.blips})
    : super(repaint: pulse);

  final Animation<double> pulse;
  final bool scanning;
  final List<RadarBlip> blips;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final maxR = size.shortestSide / 2 - 6;

    final guide = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..color = AppColors.slate.withValues(alpha: 0.16);
    for (final f in const [0.38, 0.69, 1.0]) {
      canvas.drawCircle(c, maxR * f, guide);
    }

    if (scanning) {
      // Three waves leaving the phone, a third of a period apart.
      for (var i = 0; i < 3; i++) {
        final t = (pulse.value + i / 3) % 1;
        canvas.drawCircle(
          c,
          36 + (maxR - 36) * t,
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2
            ..color = AppColors.cyan.withValues(alpha: 0.5 * (1 - t)),
        );
      }
    }

    for (final blip in blips) {
      final angle = _angleFor(blip.id);
      final r = 48 + (maxR - 48) * (1 - blip.closeness.clamp(0, 1));
      final at = c + Offset(math.cos(angle), math.sin(angle)) * r;
      final color = blip.selected ? AppColors.mint : AppColors.cyan;
      canvas
        ..drawCircle(
          at,
          blip.selected ? 16 : 12,
          Paint()
            ..color = color.withValues(alpha: 0.35)
            ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8),
        )
        ..drawCircle(at, blip.selected ? 7 : 5.5, Paint()..color = color);
    }
  }

  /// A stable direction per car, so a blip does not jump between scans.
  static double _angleFor(String id) {
    var hash = 0;
    for (final unit in id.codeUnits) {
      hash = (hash * 31 + unit) & 0x7fffffff;
    }
    return (hash % 360) * math.pi / 180;
  }

  @override
  bool shouldRepaint(_RadarPainter old) =>
      old.scanning != scanning || old.blips != blips;
}

/// The three steps of setting up a car, shown on the pairing and network
/// screens: where the driver is and what comes next.
class SetupSteps extends StatelessWidget {
  const new({required this.current, super.key});

  /// 0: find the car, 1: enter the PIN, 2: connect to WiFi.
  final int current;

  static const _labels = ['Find the car', 'Enter the PIN', 'Connect to WiFi'];

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Step ${current + 1} of 3: ${_labels[current]}',
    excludeSemantics: true,
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < _labels.length; i++) ...[
          if (i > 0) const SizedBox(width: 8),
          Expanded(
            child: _Step(index: i, current: current, label: _labels[i]),
          ),
        ],
      ],
    ),
  );
}

class _Step extends StatelessWidget {
  const new({required this.index, required this.current, required this.label});

  final int index;
  final int current;
  final String label;

  @override
  Widget build(BuildContext context) {
    final done = index < current;
    final active = index == current;
    final color = done
        ? AppColors.mint
        : active
        ? AppColors.cyan
        : AppColors.slate.withValues(alpha: 0.35);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        AnimatedContainer(
          duration: Motion.long,
          curve: Motion.emphasized,
          height: active ? 5 : 4,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(99),
            boxShadow: active
                ? [
                    BoxShadow(
                      color: AppColors.cyan.withValues(alpha: 0.5),
                      blurRadius: 10,
                    ),
                  ]
                : null,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            if (done) ...[
              const Icon(Icons.check_rounded, size: 14, color: AppColors.mint),
              const SizedBox(width: 4),
            ],
            Flexible(
              child: Text(
                label,
                maxLines: 2,
                style: TextStyle(
                  color: active || done ? AppColors.ice : AppColors.slate,
                  fontSize: 12.5,
                  fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                  height: 1.25,
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// Four bars from the Bluetooth signal strength (RSSI, in dBm).
class SignalBars extends StatelessWidget {
  const new({required this.rssi, super.key});

  final int rssi;

  int get level => rssi > -55
      ? 4
      : rssi > -67
      ? 3
      : rssi > -80
      ? 2
      : 1;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.end,
    children: [
      for (var i = 0; i < 4; i++) ...[
        if (i > 0) const SizedBox(width: 3),
        AnimatedContainer(
          duration: Motion.medium,
          width: 4,
          height: 6 + i * 4,
          decoration: BoxDecoration(
            color: i < level
                ? AppColors.cyan
                : AppColors.slate.withValues(alpha: 0.25),
            borderRadius: BorderRadius.circular(2),
          ),
        ),
      ],
    ],
  );
}
