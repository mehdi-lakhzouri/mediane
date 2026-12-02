"""Prometheus metrics and JSON logs for the AI pipeline.

The models run in helper processes (server/model_workers.py). Everything is
measured here, in the server process: the time of each worker call, its
result, and the CPU and memory of every worker read with psutil. The helper
processes therefore need no metrics code of their own.

Labels are bounded: the model name, never a driver, a recording or a value.
Served at GET /metrics by server/app.py (bound to 127.0.0.1 by run.py).
"""
import json
import logging
import os
import time

import psutil
from prometheus_client import (CollectorRegistry, Counter, Gauge, Histogram, disable_created_metrics,
                               generate_latest)
from prometheus_client.core import CounterMetricFamily, GaugeMetricFamily

disable_created_metrics()          # no *_created series: they only add noise here
REGISTRY = CollectorRegistry(auto_describe=True)

# An inference streams every few seconds; anything above 1 s falls behind.
INFERENCE_BUCKETS = (0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1.0, 2.0, 5.0)
SCORE_BUCKETS = tuple(round(0.1 * i, 1) for i in range(1, 11))

# What each model detects, as reported to the application API.
EVENT_OF_MODEL = {"Cardiac": "cardiac_emergency", "Seizure": "seizure", "Stroke": "stroke"}

inference_seconds = Histogram(
    "mediane_ai_inference_duration_seconds",
    "Time of one model step (features + model), measured around the worker call.",
    ["model"], buckets=INFERENCE_BUCKETS, registry=REGISTRY)
model_load_seconds = Gauge(
    "mediane_ai_model_load_duration_seconds",
    "Time the worker took to load and verify its model files, last load.",
    ["model"], registry=REGISTRY)
predictions = Counter(
    "mediane_ai_predictions_total", "Model steps that produced a score.",
    ["model"], registry=REGISTRY)
detections = Counter(
    "mediane_ai_detections_total",
    "Alarm episodes started (a run of alarming steps counts once).",
    ["model", "event"], registry=REGISTRY)
confidence = Histogram(
    "mediane_ai_confidence_score", "Distribution of the model scores (0..1).",
    ["model"], buckets=SCORE_BUCKETS, registry=REGISTRY)
inference_errors = Counter(
    "mediane_ai_inference_errors_total", "Model steps that raised an error.",
    ["model"], registry=REGISTRY)
integrity_failures = Counter(
    "mediane_ai_integrity_failures_total",
    "Model files refused because their SHA-256 does not match models/manifest.json.",
    ["model"], registry=REGISTRY)
model_info = Gauge(
    "mediane_ai_model_info", "Loaded model files and their approved hash (value is always 1).",
    ["model", "file", "sha256", "manifest_version"], registry=REGISTRY)

_in_alarm = {}
log = logging.getLogger("mediane.ai")


def record_step(model, result, seconds):
    inference_seconds.labels(model).observe(seconds)
    predictions.labels(model).inc()
    score = result.get("p")
    if score is not None:
        confidence.labels(model).observe(min(max(float(score), 0.0), 1.0))
    alarm = bool(result.get("alarm"))
    if alarm and not _in_alarm.get(model):
        detections.labels(model, EVENT_OF_MODEL.get(model, "other")).inc()
        log.info("alarm episode started", extra={"model": model})
    _in_alarm[model] = alarm


def record_error(model, error):
    inference_errors.labels(model).inc()
    log.error("inference failed", extra={"model": model, "error": type(error).__name__})


def record_load(model, seconds):
    model_load_seconds.labels(model).set(seconds)


def record_load_failure(model, error):
    from pipeline.detectors import ModelIntegrityError
    if isinstance(error, ModelIntegrityError):
        integrity_failures.labels(model).inc()
        log.error("model integrity check failed", extra={"model": model})
    else:
        log.error("model failed to load", extra={"model": model, "error": type(error).__name__})


def reset_episodes():
    """A new scenario starts with every detector out of alarm."""
    _in_alarm.clear()


def record_model_files(model, files, manifest_path):
    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)
    hashes = {entry["file"]: entry["sha256"] for entry in manifest["models"].values()}
    for name in files:
        model_info.labels(model, name, hashes.get(name, "unknown"),
                          str(manifest.get("version", "unknown"))).set(1)


class WorkerCollector:
    """Liveness, CPU time and memory of the server and of each model worker."""

    def __init__(self):
        self.workers = {}

    def track(self, workers):
        self.workers = workers

    def collect(self):
        up = GaugeMetricFamily("mediane_ai_worker_up",
                               "1 when the model worker process is alive and usable.", labels=["model"])
        cpu = CounterMetricFamily("mediane_ai_process_cpu_seconds",
                                  "CPU time (user + system) of the AI processes.", labels=["process"])
        rss = GaugeMetricFamily("mediane_ai_process_resident_memory_bytes",
                                "Resident memory of the AI processes.", labels=["process"])
        processes = {"server": os.getpid()}
        for name, worker in self.workers.items():
            alive = worker.pid is not None and not worker.broken and psutil.pid_exists(worker.pid)
            up.add_metric([name], 1.0 if alive else 0.0)
            if alive:
                processes[name] = worker.pid
        for name, pid in processes.items():
            try:
                proc = psutil.Process(pid)
                times = proc.cpu_times()
                cpu.add_metric([name], times.user + times.system)
                rss.add_metric([name], proc.memory_info().rss)
            except psutil.Error:
                continue
        yield up
        yield cpu
        yield rss


WORKERS = WorkerCollector()
REGISTRY.register(WORKERS)


def metrics_payload():
    return generate_latest(REGISTRY)


class _JsonFormatter(logging.Formatter):
    def format(self, record):
        entry = {"time": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(record.created)),
                 "level": record.levelname.lower(), "logger": record.name, "msg": record.getMessage()}
        for key in ("model", "error", "viewer", "cmd"):
            if hasattr(record, key):
                entry[key] = getattr(record, key)
        return json.dumps(entry)


def configure_logging():
    """JSON lines to stdout in a container (MEDIANE_AI_LOG_STDOUT=1, collected by
    Alloy from Docker), or to MEDIANE_AI_LOG_FILE on a workstation."""
    log.setLevel(logging.INFO)
    if log.handlers:
        return
    path = os.environ.get("MEDIANE_AI_LOG_FILE")
    if os.environ.get("MEDIANE_AI_LOG_STDOUT") == "1":
        handler = logging.StreamHandler()
    elif path:
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        handler = logging.FileHandler(path, encoding="utf-8")
    else:
        return
    handler.setFormatter(_JsonFormatter())
    log.addHandler(handler)
    log.propagate = False
