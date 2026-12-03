"""Link to the robot car (Drive ECU) over the USB serial cable.

The cabin unit sends only 3 commands to the vehicle: '0' normal, '1' emergency, 'R' reset.
While the car drives, the command is repeated every 100 ms. This is also the keep-alive:
if the Drive ECU stops hearing it, it pulls over by itself.

When the final decision becomes Cardiac / Seizure / Stroke, the driver first gets a few
seconds to cancel a false alarm (hold the button 2 s). Without it, '1' is sent and the car
pulls over. A reset is only accepted once the car is parked.

The Drive ECU prints a status line every 250 ms ("STATE=NORMAL SPD=60 ..."), read back here
and shown on the page.

Without the cable ("cloud"): the robot runs on batteries and its gateway ECU talks to the
backend over WiFi (firmware/sensor_ecu/cloud_link.h). The emergency or reset is queued in the
backend with the cabin unit's signed client and collected by the car within about a second;
the car's state is read back from the backend. There is no keep-alive over the network:
the robot waits stopped (IDLE) and an emergency makes it run the pull-over.

The robot is chosen on the page (list of serial ports, refreshed every 2 s). The start-up
choice can be set with environment variables:
  ROBOT_PORT       "auto" (default): the first ESP32 found. A port (e.g. COM5).
                   "cloud": through the backend (needs python -m gateway.configure).
                   "fake": a simulated robot (no hardware needed). "off": no robot.
  ROBOT_CANCEL_S   seconds the driver has to cancel a false alarm (default 5)
"""
import asyncio
import os
import re
import time

TICK = 0.1                 # s between two commands (keep-alive)
STATUS_EVERY = 0.25        # s between two status messages to the browser
RETRY_EVERY = 2.0          # s between two attempts to open the port
STALE_AFTER = 1.5          # s without a status line -> robot not answering

# USB-serial chips found on ESP32 boards: CP210x, CH340/CH9102, Espressif native USB, FTDI
ESP32_VIDS = {0x10C4, 0x1A86, 0x303A, 0x0403}

STATUS_RE = re.compile(r"(\w+)=(\S+)")
CLOUD_POLL = 1.0           # s between two reads of the car state from the backend
PULLING_OVER = {"WARN", "CHECK", "MOVE", "STRAIGHTEN", "STOP_IN_LANE"}


class CloudRobot:
    """The car reached through the backend: same role as the serial port, other transport."""

    port = "backend"

    def __init__(self, client):
        self.client = client

    def status(self):
        """Car state in the same shape as a parsed serial status line, or None if offline."""
        view = self.client.request("GET", "/device/car")
        s = view.get("status")
        if not view.get("online") or not s:
            return None
        return {"state": s["state"], "spd": str(s["speed"]), "steer": str(s["steer"]),
                "f": str(s["front"]), "r": str(s["right"]), "b": str(s["rear"]),
                "link": "ok" if s["link"] else "LOST", "faults": str(s["faults"])}

    def command(self, kind, cause=None):
        payload = {"kind": kind}
        if cause:
            payload["cause"] = re.sub(r"[^A-Za-z0-9 ._-]", "", cause)[:40] or None
            if not payload["cause"]:
                del payload["cause"]
        return self.client.request("POST", "/device/car/commands", payload)

    def close(self):
        pass


class FakeRobot:
    """Behaves like the Drive ECU firmware on the serial port, for tests without the car."""

    port = "fake"

    def __init__(self):
        self.state, self.t_state = "IDLE", time.monotonic()
        self.speed, self.steer = 0.0, 90.0
        self.front, self.right, self.rear = 1500.0, 400.0, 2000.0
        self.out = b""
        self.last_cmd = None
        self.last_status = 0.0
        self.last_update = time.monotonic()
        self.boot = time.monotonic()

    # ---- serial-like interface
    @property
    def in_waiting(self):
        self._update()
        return len(self.out)

    def read(self, n):
        data, self.out = self.out[:n], self.out[n:]
        return data

    def write(self, data):
        for c in data.decode(errors="ignore"):
            self._command(c)

    def close(self):
        pass

    # ---- simulation
    def _say(self, text):
        self.out += (text + "\n").encode()

    def _set(self, state):
        ms = int(1000 * (time.monotonic() - self.boot))
        self._say(f"[{ms}] {self.state} -> {state}")
        self.state, self.t_state = state, time.monotonic()

    def _command(self, c):
        if c in "01":
            self.last_cmd = time.monotonic()
        if c == "0" and self.state == "IDLE":
            self._set("NORMAL")
        elif c == "1" and self.state == "NORMAL":
            self._set("WARN")
        elif c == "1" and self.state == "IDLE":
            self._set("WARN")          # firmware EMERGENCY_FROM_IDLE: the waiting robot pulls over
        elif c in "Rr":
            if self.state == "PARKED" and self.speed < 0.5:
                self.right = 400.0
                self._set("IDLE")
            elif self.state != "IDLE":
                self._say("Reset refused: car not parked")

    def _update(self):
        now = time.monotonic()
        dt, self.last_update = now - self.last_update, now
        t = now - self.t_state
        target_speed, target_steer = 0.0, 90.0
        if self.state == "NORMAL":
            target_speed = 60
            if self.last_cmd and now - self.last_cmd > 1.0:
                self._say("Keep-alive lost -> pull over")
                self._set("WARN")
        elif self.state == "WARN":
            target_speed = 35
            if t > 1.5:
                self._set("CHECK")
        elif self.state == "CHECK":
            target_speed = 35
            if t > 0.5 and self.right > 250:
                self._set("MOVE")
        elif self.state == "MOVE":
            target_speed, target_steer = 35, 60
            self.right = max(130.0, self.right - 160 * dt)
            if self.right <= 130:
                self.move_time = t
                self._set("STRAIGHTEN")
        elif self.state == "STRAIGHTEN":
            target_speed, target_steer = 35, 120
            self.right = max(80.0, self.right - 40 * dt)
            if t > 0.8 * getattr(self, "move_time", 1.5):
                self._set("STOP_IN_LANE")
        elif self.state == "STOP_IN_LANE":
            if self.speed < 0.5:
                self._set("PARKED")
        step = (25 if self.state in ("WARN", "CHECK") else 60) * dt
        self.speed += max(-step, min(step, target_speed - self.speed))
        self.steer += max(-150 * dt, min(150 * dt, target_steer - self.steer))
        if now - self.last_status >= 0.25:
            self.last_status = now
            self._say(f"STATE={self.state} SPD={self.speed:.0f} STEER={self.steer:.0f} "
                      f"F={self.front:.0f} R={self.right:.0f} B={self.rear:.0f} LINK=ok FAULTS=0 BAD=0")


def scan_ports():
    from serial.tools import list_ports
    return sorted(({"device": p.device, "desc": p.description or p.device, "esp32": p.vid in ESP32_VIDS}
                   for p in list_ports.comports()), key=lambda p: (not p["esp32"], p["device"]))


def open_serial(port):
    import serial
    ser = serial.Serial()
    ser.port, ser.baudrate = port, 115200
    ser.timeout, ser.write_timeout = 0, 0.2
    ser.dtr = ser.rts = False          # opening the port must not reboot the ESP32
    ser.open()
    return ser


class RobotLink:
    def __init__(self, send, port=None, cancel_window=None, cloud=None):
        self.send = send
        self.cloud = cloud            # cabin unit connection (api, serial, secret) or None
        self.selected = (port if port is not None else os.environ.get("ROBOT_PORT", "")).strip() or "auto"
        if self.selected.lower() in ("auto", "cloud", "fake", "off"):
            self.selected = self.selected.lower()
        self.ports = []               # serial ports seen on the computer
        self.next_scan = 0.0
        self.cancel_window = float(cancel_window if cancel_window is not None
                                   else os.environ.get("ROBOT_CANCEL_S", 5))
        self.ser = None
        self.buf = b""
        self.mode = "idle"            # idle | driving | warning | emergency
        self.before_warning = "idle"
        self.cause = None             # decision that started the alarm
        self.deadline = None          # end of the cancel window
        self.robot = None             # last status line, parsed
        self.robot_at = 0.0
        self.next_open = 0.0
        self.next_poll = 0.0
        self.cloud_sent, self.next_cloud_try = True, 0.0
        self.task = None

    # ------------------------------------------------------------------ main loop
    def start(self):
        self.task = asyncio.create_task(self._run())

    async def stop(self):
        if self.task:
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass
        self._close()

    async def _run(self):
        last_status = 0.0
        while True:
            now = time.monotonic()
            if now >= self.next_scan:
                self.next_scan = now + RETRY_EVERY
                try:
                    self.ports = await asyncio.to_thread(scan_ports)
                except Exception:
                    self.ports = []
            if self.ser is None and now >= self.next_open and self.selected != "off":
                await self._open()
            if self.ser is not None:
                try:
                    self._keep_alive(now)
                    await self._read()
                except Exception as e:  # cable pulled out, port gone ...
                    await self._log(f"robot link lost ({type(e).__name__}), retrying", "error")
                    self._close()
            if self.mode == "warning" and now >= self.deadline:
                self.mode = "emergency"
                self.cloud_sent, self.next_cloud_try = False, 0.0
                if not self._cloud():
                    await self._log(f"no cancel from the driver: emergency command sent ({self.cause})", "alarm")
            if (self.mode == "emergency" and self._cloud() and not self.cloud_sent
                    and now >= self.next_cloud_try):
                # retried until the backend has it (it then keeps it 30 s for the car)
                self.next_cloud_try = now + RETRY_EVERY
                self.cloud_sent = await self._send_cloud("EMERGENCY", self.cause)
            if now - last_status >= STATUS_EVERY:
                last_status = now
                await self.send(self.snapshot())
            await asyncio.sleep(TICK)

    async def _open(self):
        self.next_open = time.monotonic() + RETRY_EVERY
        choice = self.selected
        try:
            if choice == "fake":
                self.ser = FakeRobot()
            elif choice == "cloud":
                if not self.cloud:
                    raise RuntimeError("no cabin unit configured (python -m gateway.configure)")
                from gateway.client import DeviceClient
                c = self.cloud
                self.ser = CloudRobot(DeviceClient(c["api"], c["serial"], c["secret"],
                                                   allow_insecure=c.get("allowInsecure", False)))
            else:
                port = choice
                if choice == "auto":
                    esp = [p["device"] for p in self.ports if p["esp32"]]
                    if not esp:
                        return
                    port = esp[0]
                self.ser = await asyncio.to_thread(open_serial, port)
            self.buf, self.robot = b"", None
            await self._log("robot reached through the backend (WiFi)" if self._cloud()
                            else f"robot connected on {self.ser.port}")
        except Exception as e:
            self.ser = None
            if choice != "auto":
                await self._log(f"cannot open {choice}: {e}", "error")

    def _close(self):
        if self.ser is not None:
            try:
                self.ser.close()
            except Exception:
                pass
        self.ser = None

    def _cloud(self):
        return isinstance(self.ser, CloudRobot)

    async def _send_cloud(self, kind, cause=None):
        try:
            await asyncio.to_thread(self.ser.command, kind, cause)
            await self._log(f"{kind.lower()} command queued in the backend"
                            f"{f' ({cause})' if cause else ''}: the car collects it within ~1 s", "alarm"
                            if kind == "EMERGENCY" else "info")
            return True
        except Exception as e:
            await self._log(f"could not queue the {kind.lower()} command in the backend: {e}", "error")
            return False

    def _keep_alive(self, now):
        if self._cloud():
            return                    # no keep-alive over the network
        if self.mode == "emergency":
            self.ser.write(b"1")
        elif self.mode == "driving" or (self.mode == "warning" and self.before_warning == "driving"):
            self.ser.write(b"0")      # keep-alive only for a car that was driving: never start a stopped one

    async def _read(self):
        if self._cloud():
            now = time.monotonic()
            if now >= self.next_poll:
                self.next_poll = now + CLOUD_POLL
                status = await asyncio.to_thread(self.ser.status)
                if status:
                    self.robot, self.robot_at = status, time.monotonic()
            return
        n = self.ser.in_waiting
        if not n:
            return
        self.buf += self.ser.read(n)
        *lines, self.buf = self.buf.split(b"\n")
        for raw in lines:
            line = raw.decode(errors="replace").strip()
            if line.startswith("STATE="):
                self.robot = {k.lower(): v for k, v in STATUS_RE.findall(line)}
                self.robot_at = time.monotonic()
            elif line:
                await self._log(line, "robot")

    # ------------------------------------------------------------------ actions
    def on_decision(self, decision, t):
        """Called by the car loop each time the final decision changes."""
        if decision["group"] == "Normal" or self.mode not in ("idle", "driving"):
            return
        self.before_warning = self.mode
        self.mode = "warning"
        self.cause = decision["state"]
        self.deadline = time.monotonic() + self.cancel_window
        asyncio.create_task(self._log(
            f"{self.cause} at {t:.0f} s: alarm on, the driver has {self.cancel_window:.0f} s to cancel", "alarm"))

    async def set_cloud(self, cloud):
        """Another cabin unit was chosen on the page: its car is the one reached over WiFi."""
        self.cloud = cloud
        if self.selected == "cloud":
            self._close()
            self.mode, self.robot, self.next_open = "idle", None, 0.0
            if not cloud:
                self.selected = "off"
        await self.send(self.snapshot())

    async def select(self, choice):
        """Port picked on the page: "auto", "fake", "off" or a port name."""
        choice = str(choice or "").strip()
        if choice == "cloud" and not self.cloud:
            return await self._log("no cabin unit configured: run python -m gateway.configure", "error")
        if choice not in ("auto", "cloud", "fake", "off") and choice not in {p["device"] for p in self.ports}:
            return await self._log(f"unknown port {choice}", "error")
        if self.mode in ("warning", "emergency"):
            return await self._log("cannot change the robot during an emergency", "error")
        self._close()
        self.selected, self.mode, self.robot = choice, "idle", None
        self.next_open = 0.0
        await self._log({"auto": "robot: auto-detect an ESP32", "fake": "robot: simulated",
                         "cloud": "robot: through the backend (WiFi)",
                         "off": "robot link off"}.get(choice, f"robot: {choice}"))
        await self.send(self.snapshot())

    async def command(self, cmd):
        """Buttons on the page: start, cancel (false alarm), reset."""
        robot_state = self.robot["state"] if self.robot and self._fresh() else None
        if cmd == "start":
            if self._cloud():
                return await self._log("no driving through the backend: the robot waits stopped, "
                                       "an emergency makes it pull over", "error")
            if self.ser is None or robot_state is None:
                return await self._log("start refused: robot not connected", "error")
            if self.mode != "idle" or robot_state != "IDLE":
                return await self._log("start refused: the car is not stopped and ready", "error")
            self.mode = "driving"
            await self._log("driving: command 0 sent every 100 ms")
        elif cmd == "cancel":
            if self.mode != "warning":
                return await self._log("nothing to cancel", "error")
            self.mode, self.cause, self.deadline = self.before_warning, None, None
            await self._log("false alarm cancelled by the driver (held 2 s)")
        elif cmd == "reset":
            if robot_state == "PARKED":
                if self._cloud():
                    if not await self._send_cloud("RESET"):
                        return
                else:
                    self.ser.write(b"R")
                    await self._log("reset sent")
            elif self.mode == "emergency" and robot_state not in PULLING_OVER:
                # the car never acted on the alarm (not answering, refused, command expired):
                # clear it here so the next alarm is handled again
                if self._cloud() and not await self._send_cloud("RESET"):
                    return            # RESET replaces the emergency the car has not collected yet
                await self._log("alarm cleared on the dashboard: the car did not pull over "
                                f"({robot_state or 'not answering'})")
            else:
                return await self._log("reset refused: only when the car is parked, "
                                       "or to clear an alarm the car did not act on", "error")
            self.mode, self.cause, self.deadline = "idle", None, None
        await self.send(self.snapshot())

    # ------------------------------------------------------------------ messages
    def _fresh(self):
        return time.monotonic() - self.robot_at < STALE_AFTER

    def snapshot(self):
        if self.selected == "off":
            link = "off"
        elif self.ser is None:
            link = "searching"
        else:
            link = "connected" if self._fresh() else "silent"
        countdown = max(0.0, self.deadline - time.monotonic()) if self.mode == "warning" else None
        return {"type": "vehicle", "link": link, "port": getattr(self.ser, "port", None),
                "selected": self.selected, "ports": self.ports, "cloud_available": bool(self.cloud),
                "mode": self.mode, "cause": self.cause, "countdown": countdown,
                "cancel_window": self.cancel_window,
                "robot": self.robot if self._fresh() else None}

    async def _log(self, text, level="info"):
        await self.send({"type": "vehicle_log", "text": text, "level": level})
