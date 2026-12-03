"""Web server: serves the page and streams the car loop to the browser over a WebSocket.

At start-up it loads the data (all scenarios) and the 4 models (in their helper processes).
The browser sends only 3 commands: play one scenario, play all scenarios, stop.
"""
import asyncio
import json
import os
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from gateway.dashboard import DashboardGateway, load_config
from gateway.units import list_units, public, set_active, unit_key
from gateway.replay import verified_manifest
from pipeline.scenarios import ROOT, build_scenarios
from .car_loop import CarLoop, clean
from . import observability
from .model_workers import start_workers
from .robot_link import RobotLink

STATIC = os.path.join(ROOT, "static")
clients = set()                       # one message queue per open browser tab


def encode(msg):
    return json.dumps(clean(msg), allow_nan=False, separators=(",", ":"))


async def broadcast(msg):
    text = encode(msg)
    for q in list(clients):
        if q.full():                  # a tab that cannot keep up loses its oldest message
            q.get_nowait()
        q.put_nowait(text)


@asynccontextmanager
async def lifespan(app):
    # Validate exported artifacts before model workers unpickle them.
    observability.configure_logging()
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
    app.state.manifest = manifest
    gateway = app.state.gateway = DashboardGateway(config, broadcast, manifest=manifest)
    await gateway.start()
    robot = app.state.robot = RobotLink(broadcast, cloud=cloud_of(config))
    robot.start()
    print(f"Robot link: {robot.selected} (can be changed on the page)")

    async def publish(message):
        await app.state.gateway.observe(message)   # the gateway changes with the chosen driver
        await broadcast(message)

    app.state.loop = CarLoop(scenarios, workers, publish, infos, robot=robot)
    app.state.controls = asyncio.Lock()
    print("Ready.")
    try:
        yield
    finally:
        await robot.stop()
        await app.state.loop.stop()
        await app.state.gateway.close()
        for w in workers.values():
            w.close()


def cloud_of(config):
    return config if config.get('serial') and config.get('secret') else None


# Set by environment variables, the unit cannot be changed from the page.
ENV_UNIT = ('CABINGUARD_API_URL', 'CABINGUARD_DEVICE_SERIAL', 'CABINGUARD_DEVICE_SECRET')


def units_message(gateway):
    """The driver list for the page: label, serial and API of each unit, no secret."""
    units = list_units()
    config = gateway.config
    active = unit_key(config) if config.get('api') and config.get('serial') else None
    return {'type': 'units', 'active': active, 'locked': any(os.environ.get(n) for n in ENV_UNIT),
            'units': [public(key, unit) for key, unit in units.items()]}


async def select_unit(key):
    """Publishes for another configured unit from now on."""
    if any(os.environ.get(n) for n in ENV_UNIT):
        return 'Boîtier fixé par les variables d’environnement CABINGUARD_*.'
    loop, robot = app.state.loop, app.state.robot
    if loop.task is not None and not loop.task.done():
        return 'Arrêtez la lecture avant de changer de conducteur.'
    if robot.mode in ('warning', 'emergency'):
        return 'Impossible de changer de conducteur pendant une alerte.'
    config = list_units().get(key)
    if config is None:
        return 'Boîtier inconnu. Ajoutez-le avec python -m gateway.configure.'
    old = app.state.gateway
    if old.config.get('api') and old.config.get('serial') and unit_key(old.config) == key:
        return None
    await old.close()
    gateway = app.state.gateway = DashboardGateway(dict(config), broadcast, manifest=app.state.manifest)
    await gateway.start()
    await robot.set_cloud(cloud_of(config))
    set_active(key)
    return None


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


async def _sender(ws, q):
    while True:
        await ws.send_text(await q.get())


@app.websocket("/ws")
async def websocket(ws: WebSocket):
    host = ws.headers.get('host', '')
    origin = ws.headers.get('origin')
    if urlsplit('http://' + host).hostname not in ('127.0.0.1', 'localhost', '::1') or (
        origin and origin not in ('http://' + host, 'https://' + host)
    ):
        await ws.close(code=1008)
        return
    await ws.accept()
    loop = app.state.loop
    q = asyncio.Queue(maxsize=600)
    await ws.send_text(encode(loop.hello()))
    await ws.send_text(encode(app.state.gateway.snapshot()))
    await ws.send_text(encode(units_message(app.state.gateway)))
    await ws.send_text(encode(app.state.robot.snapshot()))
    for m in loop.snapshot():
        q.put_nowait(encode(m))
    clients.add(q)
    sender = asyncio.create_task(_sender(ws, q))
    try:
        while True:
            cmd = json.loads(await ws.receive_text())
            async with app.state.controls:
                if cmd.get("cmd") == "play" and cmd.get("scenario") in loop.scenarios:
                    if await app.state.gateway.prepare():
                        await loop.stop()
                        loop.play([cmd["scenario"]])
                elif cmd.get("cmd") == "play_all":
                    if await app.state.gateway.prepare():
                        await loop.stop()
                        loop.play(loop.order)
                elif cmd.get("cmd") == "stop":
                    await loop.stop()
                elif cmd.get("cmd") in ("robot_start", "robot_cancel", "robot_reset"):
                    await app.state.robot.command(cmd["cmd"][len("robot_"):])
                elif cmd.get("cmd") == "select_unit":
                    problem = await select_unit(str(cmd.get("unit") or ""))
                    if problem:
                        await ws.send_text(encode({"type": "error", "text": problem}))
                    await broadcast(units_message(app.state.gateway))
                elif cmd.get("cmd") == "robot_port":
                    await app.state.robot.select(cmd.get("port"))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        clients.discard(q)
        sender.cancel()
