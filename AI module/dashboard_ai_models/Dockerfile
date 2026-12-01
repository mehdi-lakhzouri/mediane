# syntax=docker/dockerfile:1
# Mediane AI service: the research dashboard and its 4 model workers, with
# Prometheus metrics at GET /metrics. Build context: this directory.
#
#   docker build -t mediane-ai .
#
# data/ is never copied (NeuroFace is licensed: see .gitignore). Without it the
# scenarios use simulated signals; mount data/ read-only to use recordings.
# No .gateway/ either: playback stays local unless a gateway is configured.

ARG PYTHON_IMAGE=python:3.12.16-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

FROM ${PYTHON_IMAGE} AS deps
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.lock ./
# The lock was validated on Python 3.12; the models need these exact versions.
RUN python -m venv /venv && /venv/bin/pip install --require-virtualenv -r requirements.lock

FROM ${PYTHON_IMAGE} AS runtime
# LightGBM needs the OpenMP runtime (version of the pinned Debian trixie base).
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1=14.2.0-19 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin mediane
ENV PATH=/venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    NUMBA_CACHE_DIR=/tmp/numba \
    MPLCONFIGDIR=/tmp/matplotlib \
    MEDIANE_AI_LOG_STDOUT=1
WORKDIR /app
COPY --from=deps /venv /venv
# Files stay owned by root: the service can read them, never rewrite them.
COPY pipeline ./pipeline
COPY server ./server
COPY gateway ./gateway
COPY models ./models
COPY static ./static
COPY run.py ./
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/metrics', timeout=4).status == 200 else 1)"]
CMD ["uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "8000", "--log-level", "warning"]
