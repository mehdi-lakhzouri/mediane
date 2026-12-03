"""The dashboard's link to the robot car, run against the simulated robot (no hardware)."""
import asyncio
import os
import sys
import unittest
import unittest.mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from server import robot_link
from server.robot_link import RobotLink

ALARM = {"group": "Cardiac", "state": "Cardiac arrest"}
NORMAL = {"group": "Normal", "state": "Normal"}


class RobotLinkTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.messages = []
        robot_link.scan_ports = lambda: []          # never touch the computer's real serial ports

        async def send(message):
            self.messages.append(message)

        self.link = RobotLink(send, port="fake", cancel_window=0.5)
        self.link.start()
        await self.wait_for(lambda s: s["robot"] and s["robot"]["state"] == "IDLE")

    async def asyncTearDown(self):
        await self.link.stop()

    async def wait_for(self, check, timeout=15):
        end = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < end:
            if check(self.link.snapshot()):
                return self.link.snapshot()
            await asyncio.sleep(0.05)
        self.fail(f"timed out, last snapshot: {self.link.snapshot()}")

    async def test_alarm_without_cancel_pulls_over_then_reset(self):
        await self.link.command("start")
        await self.wait_for(lambda s: s["robot"]["state"] == "NORMAL")

        self.link.on_decision(NORMAL, 1)
        self.assertEqual(self.link.mode, "driving")

        self.link.on_decision(ALARM, 2)
        self.assertEqual(self.link.snapshot()["mode"], "warning")
        await self.wait_for(lambda s: s["mode"] == "emergency")
        await self.wait_for(lambda s: s["robot"]["state"] == "PARKED")

        await self.link.command("reset")
        await self.wait_for(lambda s: s["robot"]["state"] == "IDLE" and s["mode"] == "idle")

    async def test_driver_cancel_keeps_driving(self):
        await self.link.command("start")
        await self.wait_for(lambda s: s["robot"]["state"] == "NORMAL")
        self.link.on_decision(ALARM, 2)
        await self.link.command("cancel")
        await asyncio.sleep(1.2)                   # past the cancel window and the keep-alive timeout
        snap = self.link.snapshot()
        self.assertEqual(snap["mode"], "driving")
        self.assertEqual(snap["robot"]["state"], "NORMAL")

    async def test_alarm_while_stopped_makes_the_robot_pull_over(self):
        self.link.on_decision(ALARM, 1)
        await self.wait_for(lambda s: s["mode"] == "emergency")
        await self.wait_for(lambda s: s["robot"]["state"] == "PARKED")
        self.assertTrue(any(m.get("type") == "vehicle_log" and "IDLE -> WARN" in m["text"]
                            for m in self.messages))

    async def test_reset_refused_while_driving(self):
        await self.link.command("start")
        await self.wait_for(lambda s: s["robot"]["state"] == "NORMAL")
        await self.link.command("reset")
        self.assertTrue(any(m.get("type") == "vehicle_log" and "reset refused" in m["text"]
                            for m in self.messages))
        self.assertEqual(self.link.mode, "driving")


class FakeBackend:
    """Stands in for DeviceClient: the car state lives in the backend, commands are queued there."""

    def __init__(self, *args, **kwargs):
        self.state = "IDLE"
        self.online = True
        self.commands = []
        self.fail_next = 0
        FakeBackend.last = self

    def request(self, method, route, payload=None):
        if route == "/device/car" and method == "GET":
            status = {"state": self.state, "speed": 0, "steer": 90, "front": 1500,
                      "right": 400, "rear": 2000, "link": True, "faults": 0}
            return {"online": self.online, "status": status, "reportedAt": None, "pendingCommand": None}
        if route == "/device/car/commands" and method == "POST":
            if self.fail_next:
                self.fail_next -= 1
                raise OSError("network down")
            self.commands.append(payload)
            return {"id": "cmd", "kind": payload["kind"], "expiresAt": "2026-12-02T10:00:30Z"}
        raise AssertionError(f"unexpected {method} {route}")


class CloudRobotLinkTests(unittest.IsolatedAsyncioTestCase):
    CLOUD = {"api": "https://api.example.test/api/v1", "serial": "CG-1", "secret": "x"}

    async def asyncSetUp(self):
        self.messages = []
        robot_link.scan_ports = lambda: []
        self.patch = unittest.mock.patch("gateway.client.DeviceClient", FakeBackend)
        self.patch.start()

        async def send(message):
            self.messages.append(message)

        self.link = RobotLink(send, port="cloud", cancel_window=0.3, cloud=self.CLOUD)
        self.link.start()
        await self.wait_for(lambda s: s["link"] == "connected" and s["robot"]["state"] == "IDLE")
        self.backend = FakeBackend.last

    async def asyncTearDown(self):
        await self.link.stop()
        self.patch.stop()

    wait_for = RobotLinkTests.wait_for

    async def test_alarm_from_idle_queues_one_emergency_in_the_backend(self):
        self.link.on_decision(ALARM, 2)
        await self.wait_for(lambda s: s["mode"] == "emergency")
        await asyncio.sleep(0.5)          # several loop ticks: still a single command
        self.assertEqual(self.backend.commands, [{"kind": "EMERGENCY", "cause": "Cardiac arrest"}])

    async def test_emergency_is_retried_until_the_backend_has_it(self):
        self.backend.fail_next = 1
        self.link.on_decision(ALARM, 2)
        await self.wait_for(lambda s: s["mode"] == "emergency")
        for _ in range(80):
            if self.backend.commands:
                break
            await asyncio.sleep(0.05)
        self.assertEqual(len(self.backend.commands), 1)

    async def test_reset_goes_through_the_backend_once_parked(self):
        await self.link.command("reset")
        self.assertEqual(self.backend.commands, [])            # refused: not parked
        self.backend.state = "PARKED"
        await self.wait_for(lambda s: s["robot"]["state"] == "PARKED")
        await self.link.command("reset")
        self.assertEqual(self.backend.commands, [{"kind": "RESET"}])

    async def test_alarm_the_car_never_acted_on_can_be_cleared_then_a_new_one_is_sent(self):
        self.backend.state = "OFFLINE"          # gateway reports, drive unit does not answer
        await self.wait_for(lambda s: s["robot"]["state"] == "OFFLINE")
        self.link.on_decision(ALARM, 2)
        await self.wait_for(lambda s: s["mode"] == "emergency")
        await self.wait_for(lambda s: len(self.backend.commands) == 1)
        self.link.on_decision(ALARM, 9)         # ignored while the first alarm is active
        await self.link.command("reset")
        self.assertEqual(self.link.mode, "idle")
        self.assertEqual(self.backend.commands[-1], {"kind": "RESET"})   # replaces the uncollected emergency
        self.link.on_decision(ALARM, 12)
        await self.wait_for(lambda s: s["mode"] == "emergency")
        await self.wait_for(lambda s: len(self.backend.commands) == 3)
        self.assertEqual(self.backend.commands[-1]["kind"], "EMERGENCY")

    async def test_alarm_cannot_be_cleared_while_the_car_pulls_over(self):
        self.link.on_decision(ALARM, 2)
        await self.wait_for(lambda s: s["mode"] == "emergency")
        self.backend.state = "MOVE"
        await self.wait_for(lambda s: s["robot"]["state"] == "MOVE")
        await self.link.command("reset")
        self.assertEqual(self.link.mode, "emergency")

    async def test_no_driving_through_the_backend(self):
        await self.link.command("start")
        self.assertEqual(self.link.mode, "idle")

    async def test_offline_car_is_shown_silent(self):
        self.backend.online = False
        await self.wait_for(lambda s: s["link"] == "silent" and s["robot"] is None)


if __name__ == "__main__":
    unittest.main()
