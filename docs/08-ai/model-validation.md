---
title: AI model validation status
document_id: MED-AI-002
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: research models
deployment_status: replay only (non-actionable)
validation_scope: historical synthetic baseline (2026-11-16); performance figures reported by the Phase 1 paper, not reproduced
classification: public-sanitized
---

# AI model validation status

## Summary

| Question | Answer | Evidence class |
| --- | --- | --- |
| Do the four exported models load and run end to end? | Yes, with no runtime error in the eight synthetic scenarios | Repository (`docs/ai-synthetic-baseline.json`, 2026-11-16) |
| Do the scenarios pass the quality gate? | **No**: nine quality findings | Repository, same baseline |
| Are the models accurate on real drivers? | **Not established** | Gap |
| Were the paper's performance figures reproduced in this repository? | No | Reported only |
| Can a detection from the dashboard open an emergency incident? | No: every dashboard detection is `REPLAY` | Repository (`ai-detection.ts`, backend tests) |

## Quality gate

`python check_scenarios.py` plays every scenario at full speed through the same code as the
dashboard. It exits with an error on a missed expected decision, an unexpected final alarm, or a
decision before the labelled event. `--json-report <path>` saves the findings; `--smoke` checks
execution only and does not turn failures into a pass. Thresholds and weights were never tuned to
make the scenarios pass.

## Historical baseline (2026-11-16, simulated signals)

All eight scenarios ran on **simulated** signals (`simulated: true`), because the datasets were not
present on the machine that captured the baseline. Times are seconds from the start of a 240 s
scenario; labelled events start at 120 s for cardiac scenarios.

| Scenario | Expected | Final decision | First correct decision | Other alarms |
| --- | --- | --- | --- | --- |
| Normal driving | Normal | Stroke | — | Stroke at 20.2 |
| Cardiac: ventricular tachycardia | Cardiac | Stroke | 130.0 (10 s after onset) | Stroke at 20.2 and 140.0 |
| Cardiac: ventricular fibrillation | Cardiac | Stroke | 130.0 (10 s) | Stroke at 20.2 and 140.0 |
| Cardiac: asystole | Cardiac | Stroke | **Missed** | Stroke at 20.2 |
| Cardiac: extreme bradycardia | Cardiac | Cardiac | 130.0 (10 s) | Stroke at 20.2, convulsive seizure at 135.0 |
| Seizure: tonic-clonic | Seizure | Seizure (convulsive) | 75.0 (15 s) | Stroke at 20.2 |
| Seizure: aura | Seizure | Stroke | 70.0 (10 s) | Stroke at 20.2 and 160.0 |
| Stroke | Stroke | Stroke | 20.2 (**39.8 s before** the labelled event) | — |

Findings:

1. The synthetic healthy face produces a stroke alarm at 20.2 s in every scenario.
2. The asystole case is missed by the final decision, although the cardiac detector fires.
3. The stroke "detection" precedes its labelled onset, so it is the same false alarm, not a detection.
4. Cardiac (VT, VF, bradycardia) and seizure detectors react 10 to 15 s after onset, but the final
   decision is often overwritten by the stroke false alarm.

These results show that the runtime works. They say nothing about detection quality on real signals.
No baseline with the real datasets is stored in the repository.

## Performance reported by the team (not reproduced)

The Phase 1 paper and the challenge material report results from the training notebooks:

| Model | Reported figure | Status here |
| --- | --- | --- |
| Seizure detection | AUC 0.851 | Reported; not reproduced |
| Cardiac | AUC 0.991 and 0.941 (two evaluations) | Reported; not reproduced |
| Stroke (face + voice) | AUC 0.94 | Reported; not reproduced |

Caveats that apply to every figure: public datasets recorded outside a car; small cohorts; seizure and
stroke models trained on all their data, so the replayed recordings were seen in training; seizure-type
features reconstructed without the original script; probabilities not calibrated against each other.

## What a validation would need

- a held-out evaluation set per model, with the split recorded and scripts committed;
- a baseline run on the real datasets, stored with its commit and library versions;
- calibration of the three probabilities before comparing them in the decision rule;
- in-car signals (driving motion, steering-wheel ECG contact quality) before any live use;
- a clinical and regulatory assessment ([standards and regulations](../11-privacy-and-compliance/standards-and-regulations.md)).

See also the [test inventory](../16-testing-and-validation/README.md).
