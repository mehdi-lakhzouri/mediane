import 'dart:math' as math;
import 'dart:ui' show lerpDouble;

import 'package:driver_health_app/core/presentation/motion/motion.dart';
import 'package:driver_health_app/core/theme/app_colors.dart';
import 'package:driver_health_app/features/car/domain/car_models.dart';
import 'package:flutter/material.dart';

/// One colour per kind of situation, shared by the stage, the track and the
/// timeline so a state reads the same everywhere.
enum CarTone {
  unknown(AppColors.slate),
  ready(AppColors.mint),
  driving(AppColors.cyan),
  pullingOver(AppColors.amber),
  stoppedInLane(AppColors.coral),
  parked(AppColors.mint);

  new(this.color);

  final Color color;

  static CarTone of(CarStatus? status) {
    if (status == null || !status.online) return CarTone.unknown;
    return forState(status.state);
  }

  static CarTone forState(String state) => switch (state) {
    'IDLE' => CarTone.ready,
    'NORMAL' => CarTone.driving,
    'WARN' || 'CHECK' || 'MOVE' || 'STRAIGHTEN' => CarTone.pullingOver,
    'STOP_IN_LANE' => CarTone.stoppedInLane,
    'PARKED' => CarTone.parked,
    _ => CarTone.unknown,
  };
}

/// Small uppercase label, like the markings on an instrument panel.
class Eyebrow extends StatelessWidget {
  const new(this.text, {this.color = AppColors.slate, super.key});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Text(
    text.toUpperCase(),
    style: TextStyle(
      color: color,
      fontSize: 11.5,
      fontWeight: FontWeight.w700,
      letterSpacing: 1.6,
    ),
  );
}

/// A short label that rolls to its new value like a split-flap display:
/// the old text leaves upwards as the new one rises from below, clipped so
/// the two never overlap. For one-line state names that change live.
class RollingText extends StatelessWidget {
  const new(this.text, {required this.style, super.key});

  final String text;
  final TextStyle style;

  @override
  Widget build(BuildContext context) {
    final label = Text(text, key: ValueKey(text), style: style);
    if (Motion.reduced(context)) return label;
    return ClipRect(
      child: AnimatedSwitcher(
        duration: Motion.long,
        layoutBuilder: (current, previous) => Stack(
          alignment: Alignment.topLeft,
          children: [...previous, ?current],
        ),
        transitionBuilder: (child, animation) {
          final incoming = child.key == ValueKey(text);
          // The outgoing animation runs from 1 to 0: it slides up and away.
          final slide = Tween<Offset>(
            begin: Offset(0, incoming ? 0.7 : -0.7),
            end: Offset.zero,
          ).chain(CurveTween(curve: Motion.emphasized));
          return FadeTransition(
            opacity: CurvedAnimation(
              parent: animation,
              curve: const Interval(0.3, 1),
            ),
            child: SlideTransition(
              position: animation.drive(slide),
              child: child,
            ),
          );
        },
        child: label,
      ),
    );
  }
}

/// The car seen from above on its lane, with what its three ultrasonic
/// sensors measure. During an emergency the hazard lights blink and the car
/// moves to the curb as the drive unit does, so the driver's family can read
/// the pull-over at a glance.
class CarStage extends StatefulWidget {
  const new({
    required this.status,
    required this.headline,
    required this.caption,
    this.chips = const [],
    super.key,
  });

  /// Null or offline: the car is drawn dimmed, without its sensors.
  final CarStatus? status;
  final String headline;
  final String caption;
  final List<Widget> chips;

  @override
  State<CarStage> createState() => _CarStageState();
}

class _CarStageState extends State<CarStage>
    with SingleTickerProviderStateMixin {
  /// Drives the hazard blink and the road scrolling; idle otherwise.
  late final AnimationController _tick = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );

  bool get _hazard => CarTone.of(widget.status) == CarTone.pullingOver;
  bool get _moving =>
      (widget.status?.online ?? false) && (widget.status?.speed ?? 0) > 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncTicker();
  }

  @override
  void didUpdateWidget(CarStage oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncTicker();
  }

  void _syncTicker() {
    final run = (_hazard || _moving) && !Motion.reduced(context);
    if (run && !_tick.isAnimating) {
      _tick.repeat();
    } else if (!run && _tick.isAnimating) {
      _tick
        ..stop()
        ..value = 0;
    }
  }

  @override
  void dispose() {
    _tick.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final status = widget.status;
    final tone = CarTone.of(status);
    final online = status?.online ?? false;
    final pose = _Pose(
      lane: _laneFor(status),
      front: online ? status!.frontMm.toDouble() : 2000,
      right: online ? status!.rightMm.toDouble() : 2000,
      rear: online ? status!.rearMm.toDouble() : 2000,
      color: tone.color,
    );

    return AnimatedContainer(
      duration: Motion.long,
      curve: Motion.standard,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(28),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            AppColors.navy900.withValues(alpha: 0.9),
            AppColors.navy950.withValues(alpha: 0.92),
          ],
        ),
        border: Border.all(color: tone.color.withValues(alpha: 0.4)),
        boxShadow: [
          BoxShadow(
            color: tone.color.withValues(
              alpha: tone == CarTone.unknown ? 0 : 0.16,
            ),
            blurRadius: 32,
            spreadRadius: -6,
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (widget.chips.isNotEmpty)
              Wrap(spacing: 8, runSpacing: 8, children: widget.chips),
            const SizedBox(height: 4),
            Semantics(
              image: true,
              label: _describe(status),
              excludeSemantics: true,
              child: SizedBox(
                height: 228,
                width: double.infinity,
                child: TweenAnimationBuilder<_Pose>(
                  tween: _PoseTween(end: pose),
                  duration: const Duration(milliseconds: 900),
                  curve: Curves.easeInOutCubic,
                  builder: (context, value, _) => CustomPaint(
                    painter: _StagePainter(
                      pose: value,
                      online: online,
                      faults: online ? status!.faults : 0,
                      hazard: _hazard,
                      moving: _moving,
                      tick: _tick,
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 6),
            Eyebrow('Car', color: tone.color.withValues(alpha: 0.9)),
            const SizedBox(height: 4),
            RollingText(
              widget.headline,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 26,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.4,
                height: 1.15,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              widget.caption,
              style: const TextStyle(
                color: AppColors.slate,
                fontSize: 14,
                height: 1.35,
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// 0: in its lane, 1: against the curb.
  static double _laneFor(CarStatus? s) {
    if (s == null || !s.online) return 0;
    return switch (s.state) {
      'MOVE' => 0.55,
      'STRAIGHTEN' || 'PARKED' => 1,
      _ => 0,
    };
  }

  static String _describe(CarStatus? s) {
    if (s == null || !s.online) return 'Car diagram: no live data.';
    String cm(int mm) =>
        mm >= 2000 ? 'over 2 metres' : '${(mm / 10).round()} centimetres';
    return 'Car diagram: ${s.label}. Front ${cm(s.frontMm)}, '
        'right ${cm(s.rightMm)}, rear ${cm(s.rearMm)}.';
  }
}

/// What the stage animates between two reports.
class _Pose {
  const new({
    required this.lane,
    required this.front,
    required this.right,
    required this.rear,
    required this.color,
  });

  factory lerp(_Pose a, _Pose b, double t) => _Pose(
    lane: lerpDouble(a.lane, b.lane, t)!,
    front: lerpDouble(a.front, b.front, t)!,
    right: lerpDouble(a.right, b.right, t)!,
    rear: lerpDouble(a.rear, b.rear, t)!,
    color: Color.lerp(a.color, b.color, t)!,
  );

  final double lane;
  final double front;
  final double right;
  final double rear;
  final Color color;
}

class _PoseTween extends Tween<_Pose> {
  new({super.end});

  @override
  _Pose lerp(double t) => _Pose.lerp(begin ?? end!, end!, t);
}

class _StagePainter extends CustomPainter {
  new({
    required this.pose,
    required this.online,
    required this.faults,
    required this.hazard,
    required this.moving,
    required this.tick,
  }) : super(repaint: tick);

  final _Pose pose;
  final bool online;
  final int faults;
  final bool hazard;
  final bool moving;
  final Animation<double> tick;

  static const _carW = 54.0;
  static const _carL = 92.0;
  static const _dash = 14.0;
  static const _gap = 12.0;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.clipRect(Offset.zero & size);
    final w = size.width;
    final h = size.height;
    final curbX = w * 0.84;
    final laneX = w * 0.34;
    final inLane = w * 0.55;
    final atCurb = curbX - _carW / 2 - 10;
    final cx = lerpDouble(inLane, atCurb, pose.lane)!;
    final cy = h / 2;

    _road(canvas, size, laneX, curbX);

    // Soft glow under the car, in the colour of its state.
    canvas.drawOval(
      Rect.fromCenter(center: Offset(cx, cy), width: 120, height: 150),
      Paint()
        ..color = pose.color.withValues(alpha: online ? 0.16 : 0.05)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 26),
    );

    if (online) {
      _sensor(
        canvas,
        Offset(cx, cy - _carL / 2),
        -math.pi / 2,
        pose.front,
        faults & 1 != 0,
      );
      _sensor(
        canvas,
        Offset(cx + _carW / 2, cy),
        0,
        pose.right,
        faults & 2 != 0,
      );
      _sensor(
        canvas,
        Offset(cx, cy + _carL / 2),
        math.pi / 2,
        pose.rear,
        faults & 4 != 0,
      );
    }
    _car(canvas, Offset(cx, cy));
  }

  void _road(Canvas canvas, Size size, double laneX, double curbX) {
    final h = size.height;
    final line = Paint()
      ..color = AppColors.slate.withValues(alpha: 0.22)
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    // Lane divider: scrolls while the car moves.
    final phase = moving ? tick.value * (_dash + _gap) : 0.0;
    for (var y = -_dash + phase; y < h; y += _dash + _gap) {
      canvas.drawLine(
        Offset(laneX, math.max(0, y)),
        Offset(laneX, math.min(h, y + _dash)),
        line,
      );
    }
    // Curb and pavement: where the car pulls over.
    canvas.drawLine(
      Offset(curbX, 0),
      Offset(curbX, h),
      Paint()
        ..color = AppColors.slate.withValues(alpha: 0.5)
        ..strokeWidth = 3,
    );
    final hatch = Paint()
      ..color = AppColors.slate.withValues(alpha: 0.1)
      ..strokeWidth = 1.5;
    for (var y = -size.width; y < h; y += 14) {
      canvas.drawLine(Offset(curbX + 4, y + 30), Offset(size.width, y), hatch);
    }
  }

  /// A fan from the sensor; its edge sits at the measured distance.
  void _sensor(
    Canvas canvas,
    Offset origin,
    double facing,
    double mm,
    bool fault,
  ) {
    const spread = 0.62;
    const minR = 16.0;
    const maxR = 58.0;
    final r = minR + (mm.clamp(0, 2000) / 2000) * (maxR - minR);
    final color = fault ? AppColors.coral : pose.color;
    final rect = Rect.fromCircle(center: origin, radius: r);
    final fan = Path()
      ..moveTo(origin.dx, origin.dy)
      ..arcTo(rect, facing - spread, spread * 2, false)
      ..close();
    canvas
      ..drawPath(
        fan,
        Paint()
          ..shader = RadialGradient(
            colors: [
              color.withValues(alpha: 0.02),
              color.withValues(alpha: 0.2),
            ],
          ).createShader(rect),
      )
      ..drawArc(
        Rect.fromCircle(center: origin, radius: maxR),
        facing - spread,
        spread * 2,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1
          ..color = AppColors.slate.withValues(alpha: 0.14),
      )
      ..drawArc(
        rect,
        facing - spread,
        spread * 2,
        false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5
          ..strokeCap = StrokeCap.round
          ..color = color.withValues(alpha: fault ? 0.7 : 0.95),
      );
  }

  void _car(Canvas canvas, Offset c) {
    final body = RRect.fromRectAndRadius(
      Rect.fromCenter(center: c, width: _carW, height: _carL),
      const Radius.circular(16),
    );
    final wheel = Paint()..color = const Color(0xFF01070F);
    for (final dx in [-1, 1]) {
      for (final dy in [-1, 1]) {
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(
              center: c.translate(dx * (_carW / 2 + 1), dy * _carL * 0.3),
              width: 8,
              height: 20,
            ),
            const Radius.circular(3),
          ),
          wheel,
        );
      }
    }
    canvas
      ..drawRRect(body, Paint()..color = AppColors.navy800)
      ..drawRRect(
        body,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6
          ..color = pose.color.withValues(alpha: online ? 0.9 : 0.35),
      );
    final glass = Paint()..color = AppColors.ice.withValues(alpha: 0.14);
    canvas
      ..drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(
            center: c.translate(0, -_carL * 0.18),
            width: _carW - 14,
            height: 20,
          ),
          const Radius.circular(6),
        ),
        glass,
      )
      ..drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(
            center: c.translate(0, _carL * 0.28),
            width: _carW - 16,
            height: 12,
          ),
          const Radius.circular(5),
        ),
        glass,
      );

    // Headlights, then the four hazard lights at the corners.
    if (online) {
      final head = Paint()..color = AppColors.ice.withValues(alpha: 0.85);
      for (final dx in [-1, 1]) {
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(
              center: c.translate(dx * (_carW / 2 - 9), -_carL / 2 + 3),
              width: 10,
              height: 3.5,
            ),
            const Radius.circular(2),
          ),
          head,
        );
      }
    }
    if (hazard) {
      final on = tick.value < 0.5;
      for (final dx in [-1, 1]) {
        for (final dy in [-1, 1]) {
          final at = c.translate(dx * (_carW / 2 - 4), dy * (_carL / 2 - 5));
          canvas
            ..drawCircle(
              at,
              on ? 11 : 6,
              Paint()
                ..color = AppColors.amber.withValues(alpha: on ? 0.45 : 0.08)
                ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
            )
            ..drawCircle(
              at,
              3,
              Paint()..color = AppColors.amber.withValues(alpha: on ? 1 : 0.35),
            );
        }
      }
    }
  }

  @override
  bool shouldRepaint(_StagePainter old) =>
      old.pose != pose ||
      old.online != online ||
      old.faults != faults ||
      old.hazard != hazard ||
      old.moving != moving;
}
