"""Metrics of the AI pipeline: counted in the server process, bounded labels."""
import json
import os
import tempfile
import unittest

from pipeline.detectors import ModelIntegrityError
from server import observability as obs


def sample(name, labels):
    return obs.REGISTRY.get_sample_value(name, labels) or 0.0


class StepMetricsTest(unittest.TestCase):
    def setUp(self):
        obs.reset_episodes()

    def test_counts_predictions_scores_and_one_detection_per_alarm_episode(self):
        before = sample("mediane_ai_detections_total", {"model": "Stroke", "event": "stroke"})
        steps = [0.2, 0.9, 0.95, 0.1, 0.8]
        for p in steps:
            obs.record_step("Stroke", {"p": p, "alarm": p > 0.5}, 0.12)

        self.assertEqual(
            sample("mediane_ai_detections_total", {"model": "Stroke", "event": "stroke"}) - before, 2)
        self.assertGreaterEqual(sample("mediane_ai_predictions_total", {"model": "Stroke"}), len(steps))
        self.assertGreaterEqual(
            sample("mediane_ai_confidence_score_bucket", {"model": "Stroke", "le": "+Inf"}), len(steps))
        self.assertGreaterEqual(
            sample("mediane_ai_inference_duration_seconds_count", {"model": "Stroke"}), len(steps))

    def test_a_new_scenario_starts_out_of_alarm(self):
        labels = {"model": "Cardiac", "event": "cardiac_emergency"}
        obs.record_step("Cardiac", {"p": 0.99, "alarm": True}, 0.2)
        before = sample("mediane_ai_detections_total", labels)
        obs.reset_episodes()
        obs.record_step("Cardiac", {"p": 0.99, "alarm": True}, 0.2)
        self.assertEqual(sample("mediane_ai_detections_total", labels) - before, 1)

    def test_scores_outside_zero_one_are_clamped(self):
        obs.record_step("Seizure", {"p": 1.7, "alarm": False}, 0.05)
        self.assertGreaterEqual(
            sample("mediane_ai_confidence_score_bucket", {"model": "Seizure", "le": "1.0"}), 1)


class LoadMetricsTest(unittest.TestCase):
    def test_integrity_failures_are_counted_separately(self):
        before = sample("mediane_ai_integrity_failures_total", {"model": "Seizure"})
        obs.record_load_failure("Seizure", ModelIntegrityError("Unapproved model artifact: x.pkl"))
        obs.record_load_failure("Seizure", FileNotFoundError("missing"))
        self.assertEqual(sample("mediane_ai_integrity_failures_total", {"model": "Seizure"}) - before, 1)

    def test_model_info_carries_the_approved_hash(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "manifest.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"version": "7", "models": {"Stroke": {"file": "s.pkl", "sha256": "ab12"}}}, f)
            obs.record_model_files("Stroke", ["s.pkl"], path)
        self.assertEqual(sample("mediane_ai_model_info", {
            "model": "Stroke", "file": "s.pkl", "sha256": "ab12", "manifest_version": "7"}), 1)


class _Worker:
    def __init__(self, pid, broken=False):
        self.pid, self.broken = pid, broken


class WorkerCollectorTest(unittest.TestCase):
    def tearDown(self):
        obs.WORKERS.track({})

    def test_reports_liveness_and_server_resources(self):
        obs.WORKERS.track({"Cardiac": _Worker(os.getpid()), "Stroke": _Worker(os.getpid(), broken=True),
                           "Seizure": _Worker(None)})
        self.assertEqual(sample("mediane_ai_worker_up", {"model": "Cardiac"}), 1)
        self.assertEqual(sample("mediane_ai_worker_up", {"model": "Stroke"}), 0)
        self.assertEqual(sample("mediane_ai_worker_up", {"model": "Seizure"}), 0)
        self.assertGreater(sample("mediane_ai_process_resident_memory_bytes", {"process": "server"}), 0)
        self.assertGreater(sample("mediane_ai_process_cpu_seconds_total", {"process": "server"}), 0)

    def test_payload_is_prometheus_text(self):
        text = obs.metrics_payload().decode()
        self.assertIn("# TYPE mediane_ai_inference_duration_seconds histogram", text)


if __name__ == "__main__":
    unittest.main()
