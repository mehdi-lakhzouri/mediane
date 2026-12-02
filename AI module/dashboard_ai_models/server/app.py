"""Web server: serves the page and streams the car loop to the browser over a WebSocket.

At start-up it loads the data (all scenarios) and the 4 models (in their helper processes).
The browser sends only 3 commands: play one scenario, play all scenarios, stop.
"""
import asyncio
import json
import os
import time
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from gateway.dashboard import DashboardGateway, load_config
from gateway.replay import verified_manifest
from pipeline.scenarios import ROOT, build_scenarios
from .car_loop import CarLoop, clean
from . import observability, remote_access
from .model_workers import start_workers

STATIC = os.path.join(ROOT, "static")
clients = set()                       # one message queue per open browser tab
remote_viewers = set()                # the same, for the web dashboard's public viewers
EDGE_HEADER = "x-mediane-edge"        # set by the public proxy (deploy/Caddyfile), never by a client
AUTH_TIMEOUT_SECONDS = 5
COMMANDS = ("play", "play_all", "stop")
COMMAND_INTERVAL_SECONDS = 1.0        # a web viewer's commands closer than this are ignored
PRIVATE_GATEWAY_FIELDS = ("api", "serial", "driver")
log = observability.log


def encode(msg):
    return json.dumps(clean(msg), allow_nan=False, separators=(",", ":"))


def public_view(msg):
    """What a web viewer (anyone with the public page) may see: the delivery
    counters, not the API address, the unit's serial or the paired driver."""
    if msg.get("type") != "gateway":
        return msg
    return {**msg, **{field: None for field in PRIVATE_GATEWAY_FIELDS}}


def _push(q, text):
    if q.full():                      # a tab that cannot keep up loses its oldest message
        q.get_nowait()
    q.put_nowait(text)


async def broadcast(msg):
    text = encode(msg)
    public = encode(public_view(msg)) if msg.get("type") == "gateway" else text
    for q in list(clients):
        _push(q, public if q in remote_viewers else text)


@asynccontextmanager
async def lifespan(app):
    # Validate exported artifacts before model workers unpickle them.
    observability.configure_logging()
    app.state.remote = remote_access.from_env()      # refuses to start on a half configuration
    manifest = verified_manifest()
    config = load_config()
    print("Loading the data of every scenario ...")
    scenarios = await asyncio.to_thread(build_scenarios, lambda m: print("  ", m))
    for s in scenarios:
        print(f"   {s.name:36s} {s.duration:5.0f} s  {'SIMULATED' if s.simulated else 'real recordings'}")
    print("Loading the 4 models (one helper process per model) ...")
    workers, infos = await start_workers()
    for i in infos:
        print(f"   {i['model']:8s} {', '.join(i['files'])}")
    gateway = app.state.gateway = DashboardGateway(config, broadcast, manifest=manifest)
    await gateway.start()

    async def publish(message):
        await gateway.observe(message)
        await broadcast(message)

    app.state.loop = CarLoop(scenarios, workers, publish, infos)
    app.state.controls = asyncio.Lock()
    print("Ready.")
    try:
        yield
    finally:
        await app.state.loop.stop()
        await gateway.close()
        for w in workers.values():
            w.close()


app = FastAPI(lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/metrics", include_in_schema=False)
def metrics():
    """Prometheus scrape endpoint. The server listens on 127.0.0.1 only (run.py);
    a deployed service must keep this port on an internal network."""
    return Response(observability.metrics_payload(),
                    media_type="text/plain; version=0.0.4; charset=utf-8")


@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC, "index.html"), headers={"Cache-Control": "no-store"})


def _local_request(ws):
    """The page this server serves itself, opened on the same machine (or through an SSH tunnel)."""
    host = ws.headers.get('host', '')
    origin = ws.headers.get('origin')
    return urlsplit('http://' + host).hostname in ('127.0.0.1', 'localhost', '::1') and (
        not origin or origin in ('http://' + host, 'https://' + host))


async def _remote_viewer(ws):
    """Accepts a web dashboard connection that carries a ticket the API issued for it.
    Returns the viewer's id (from the ticket), or None once the connection is refused."""
    remote = app.state.remote
    if remote is None or not remote.allows_origin(ws.headers.get('origin')) or (
            len(remote_viewers) >= remote.max_clients):
        await ws.close(code=1008)
        return None
    await ws.accept()
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), AUTH_TIMEOUT_SECONDS))
        if not isinstance(first, dict) or first.get('cmd') != 'auth':
            raise remote_access.TicketError('the first message must be the ticket')
        claims = remote.verifier.verify(first.get('ticket'))
    except (asyncio.TimeoutError, ValueError, remote_access.TicketError, WebSocketDisconnect, RuntimeError) as error:
        log.warning('web dashboard connection refused', extra={'error': str(error) or type(error).__name__})
        try:
            await ws.close(code=4401)
        except RuntimeError:
            pass                      # the browser already left
        return None
    log.info('web dashboard viewer connected', extra={'viewer': claims['sub']})
    return claims['sub']


async def _sender(ws, q):
    while True:
        await ws.send_text(await q.get())


@app.websocket("/ws")
async def websocket(ws: WebSocket):
    remote = app.state.remote
    # Through the proxy, or from the web dashboard's origin (also in local
    # development, without the proxy): the API ticket is required either way.
    if ws.headers.get(EDGE_HEADER) or (remote and remote.allows_origin(ws.headers.get('origin'))):
        viewer = await _remote_viewer(ws)
        if viewer is None:
            return
    elif _local_request(ws):
        viewer = None
        await ws.accept()
    else:
        await ws.close(code=1008)
        return
    loop = app.state.loop
    q = asyncio.Queue(maxsize=600)
    gateway_status = app.state.gateway.snapshot()
    await ws.send_text(encode(loop.hello()))
    await ws.send_text(encode(public_view(gateway_status) if viewer else gateway_status))
    for m in loop.snapshot():
        q.put_nowait(encode(m))
    if viewer:
        remote_viewers.add(q)         # before clients: never a private gateway status
    clients.add(q)
    sender = asyncio.create_task(_sender(ws, q))
    last_command = float("-inf")
    try:
        while True:
            try:
                cmd = json.loads(await ws.receive_text())
            except ValueError:
                continue
            if not isinstance(cmd, dict) or cmd.get("cmd") not in COMMANDS:
                continue
            if viewer:
                # The page is public: one viewer cannot flood the shared playback.
                now = time.monotonic()
                if now - last_command < COMMAND_INTERVAL_SECONDS:
                    continue
                last_command = now
                log.info('web dashboard command', extra={'viewer': viewer, 'cmd': cmd["cmd"]})
            async with app.state.controls:
                if cmd["cmd"] == "play" and cmd.get("scenario") in loop.scenarios:
                    if await app.state.gateway.prepare():
                        await loop.stop()
                        loop.play([cmd["scenario"]])
                elif cmd["cmd"] == "play_all":
                    if await app.state.gateway.prepare():
                        await loop.stop()
                        loop.play(loop.order)
                elif cmd["cmd"] == "stop":
                    await loop.stop()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        clients.discard(q)
        remote_viewers.discard(q)
        sender.cancel()
