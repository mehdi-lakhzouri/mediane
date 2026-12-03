import 'package:flutter/material.dart';

/// Font families bundled with the app (assets/fonts, SIL Open Font License),
/// so text renders the same offline and nothing is fetched at runtime.
abstract final class AppFonts {
  /// Every interface text, alerts, instructions and SOS included: designed
  /// by the Braille Institute so that no two characters can be confused
  /// (I l 1, O 0), even read fast, at night or with low vision.
  static const sans = 'AtkinsonHyperlegibleNext';

  /// Codes to copy or type: recovery codes, authenticator keys.
  static const mono = 'AtkinsonHyperlegibleMono';

  /// Instrument Serif Italic, see [AppType.display].
  static const display = 'InstrumentSerif';
}

/// Shared text styles that carry a typographic decision.
abstract final class AppType {
  /// Large titles of non-critical screens and greetings only. Never alerts,
  /// instructions or SOS: those stay in [AppFonts.sans]. A single weight;
  /// set larger than a sans title because the face is condensed.
  static const display = TextStyle(
    fontFamily: AppFonts.display,
    fontStyle: FontStyle.italic,
    fontWeight: FontWeight.w400,
    fontSize: 42,
    height: 1.05,
    letterSpacing: -0.2,
    color: Colors.white,
  );
}
