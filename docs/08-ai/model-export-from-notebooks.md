---
title: Exporting models from the training notebooks
document_id: MED-AI-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: procedure (migrated from the former EXPORT_FROM_NOTEBOOKS.md)
deployment_status: not applicable
validation_scope: procedure text; the four current model files and their hashes in models/manifest.json
classification: public-sanitized
---

# Exporting models from the training notebooks

The models are trained in Google Colab notebooks and exported as one file each. This page describes
how to export a new version and install it in `AI module/dashboard_ai_models/models/`. It replaces
`old/EXPORT_FROM_NOTEBOOKS.md`, which was written for the former Streamlit app in `old/` (no longer
maintained).

## Current files

| Model | Notebook | File in `models/` |
| --- | --- | --- |
| Cardiac | Cardiac arrest notebook (section 11 saves the model) | `cardiac_arrest_HAJER.pkl` |
| Seizure detection | Seizure detection notebook (section 9 saves the model) | `seizure_detection_GHAYA.pkl` |
| Seizure type | Seizure type notebook, cell A below | `seizure_type_KENZA.pkl` |
| Stroke | Stroke detection notebook, cell B below | `stroke_detection_DAOUSSAR.pkl` |

Each notebook writes its file to the author's Google Drive under `MyDrive/AI_outputs/<notebook>/`.

## Cell A: seizure type (end of the notebook, after section 3)

```python
import pickle
final = clone(modele).fit(X, y)                       # trained on all seizures
bundle = {"model": final, "features": list(X.columns), "classes": CLASSES}
pickle.dump(bundle, open(SORTIES / "seizure_type_bundle.pkl", "wb"))
```

Check before use: the seven values per 5 s block were produced by a script (`code_modeles_v2`) that is
not in the notebook. The dashboard recomputes them in `pipeline/seizure_features.py`
(`kenza_window_features`) from the column names. Compare with the original script and correct that
function if they differ; otherwise the model receives wrong inputs. A three-class variant can be
saved the same way with `"classes": ["Tonic-Clonic", "Other", "Aura"]`.

## Cell B: stroke, face and voice (end of the notebook)

```python
import pickle
bundle = {"face_model": visage_final().fit(X_sp, y_sp), "face_features": colonnes,
          "audio_model": audio_final().fit(X_aud, y_aud), "audio_family": FAMILLE,
          "w_face": 0.7, "threshold": 0.5}
pickle.dump(bundle, open(f"{PROJ}/stroke_bundle.pkl", "wb"))
```

## Stroke clips

Use the MediaPipe landmark files (`.npz`) of **non-speech** face tasks (KISS, SPREAD, BROW, OPEN,
BLOW) and one speech recording (`.wav`: NORMAL, PA or PATAKA) of the **same person**. Either copy them
into `data/stroke_clips/`, or generate them from the raw NeuroFace videos with
`python make_clips.py <neuroface-folder>` (two healthy and two post-stroke people by default,
`--people 3` for more). `data/` is ignored by Git: NeuroFace is licensed and must not be published.

## Library versions

A pickled model must be opened with the versions that saved it. In Colab:

```python
import sklearn, lightgbm, xgboost; print(sklearn.__version__, lightgbm.__version__, xgboost.__version__)
```

The current files need `scikit-learn==1.6.1` and `lightgbm==4.6.0` (`requirements.txt`).

## Installing a new model file

1. Copy the file into `models/` under the expected name (`MODEL_FILES` in `pipeline/detectors.py`).
2. Compute its SHA-256 and update `models/manifest.json`; the dashboard refuses a file whose hash
   differs.
3. For the cardiac, seizure and stroke models, update the same hash in
   `backend/src/modules/safety/domain/ai-model-manifest.ts` and deploy the backend; otherwise the API
   rejects the new detections.
4. Run `python check_scenarios.py --json-report <path>` and record the result
   ([model validation](model-validation.md)).
5. Treat a pickle from an untrusted source as code: loading it executes it.
