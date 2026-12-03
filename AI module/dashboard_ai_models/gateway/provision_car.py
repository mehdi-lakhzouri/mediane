"""Give the car's gateway ESP32 its backend connection, once, over the USB cable.

The ESP32 stores it in flash: afterwards the car runs on batteries with no cable,
reports its state to the backend over WiFi and collects the dashboard's commands.
The WiFi network itself is set from the mobile app over Bluetooth.

Uses the cabin unit configured with `python -m gateway.configure`: same serial, but
the car never receives the unit's secret. It gets a key derived from it
(HMAC-SHA256(secret, "cabinguard/car-link/v1")), which the backend accepts only on
the car's status route. An ESP32 taken apart therefore cannot report medical events
or queue commands. Rotating the unit's secret rotates the car key: provision again.

    python -m gateway.provision_car                 # first ESP32 found
    python -m gateway.provision_car --port COM5
    python -m gateway.provision_car --erase         # forget the backend connection

The car must be stopped (IDLE or PARKED), or the ESP32 refuses.
"""
import argparse
import base64
import hashlib
import hmac
import json
import ssl
import sys
import time
import urllib.parse

from .client import DeviceClient
from .dashboard import load_config

# Caddy (deploy/) gets its certificates from Let's Encrypt. Every chain it
# serves today reaches ISRG Root X1 (the newer Root YE/YR and X2 are sent
# cross-signed by it), so X1 is required; X2 is added when this computer has it.
DEFAULT_ROOTS = ("ISRG Root X1",)
OPTIONAL_ROOTS = ("ISRG Root X2",)
REPLY_TIMEOUT_S = 8
# Must match CAR_KEY_CONTEXT in backend/src/modules/devices/domain/device-signature.ts.
CAR_KEY_CONTEXT = b"cabinguard/car-link/v1"


def car_key(unit_secret: bytes) -> str:
    """base64url of the car's signing key, derived from the unit's 32-byte secret."""
    key = hmac.new(unit_secret, CAR_KEY_CONTEXT, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(key).rstrip(b"=").decode("ascii")


def _trusted_roots():
    """DER of trusted roots: the certifi bundle first, then this computer's store."""
    try:
        import certifi
        with open(certifi.where(), encoding="ascii") as f:
            text = f.read()
        end = "-----END CERTIFICATE-----"
        for block in text.split(end)[:-1]:
            start = block.find("-----BEGIN CERTIFICATE-----")
            if start >= 0:
                yield ssl.PEM_cert_to_DER_cert(block[start:] + end)
    except ImportError:
        pass
    yield from ssl.create_default_context().get_ca_certs(binary_form=True)


def system_roots(names, optional=()):
    """PEM of the named root certificates, plus the optional ones found."""
    wanted = tuple(names) + tuple(optional)
    found = {}
    for der in _trusted_roots():
        info = _subject_cn(der)
        if info in wanted and info not in found:
            found[info] = ssl.DER_cert_to_PEM_cert(der)
    missing = [n for n in names if n not in found]
    if missing:
        raise SystemExit(f"Root certificate(s) not found on this computer: {', '.join(missing)}. "
                         "Pass the server's root CA with --ca-file.")
    return "".join(found[n] for n in wanted if n in found)


def _subject_cn(der):
    # Tiny DER walk: find the last commonName (2.5.4.3) value in the certificate's subject.
    oid = bytes([0x06, 0x03, 0x55, 0x04, 0x03])
    cn, i = None, 0
    while True:
        i = der.find(oid, i)
        if i < 0:
            return cn
        j = i + len(oid)
        length = der[j + 1]
        cn = der[j + 2:j + 2 + length].decode("utf-8", "replace")
        i = j


def pick_port(port):
    from serial.tools import list_ports
    from server.robot_link import ESP32_VIDS
    if port:
        return port
    esp = [p.device for p in list_ports.comports() if p.vid in ESP32_VIDS]
    if not esp:
        raise SystemExit("No ESP32 found on USB. Plug in the gateway ECU or pass --port.")
    return esp[0]


def send_line(port, line):
    import serial
    ser = serial.Serial()
    ser.port, ser.baudrate, ser.timeout = port, 115200, 0.2
    ser.dtr = ser.rts = False        # opening the port must not reboot the ESP32
    ser.open()
    try:
        time.sleep(0.3)
        ser.reset_input_buffer()
        data = (line + "\n").encode()
        for k in range(0, len(data), 128):    # small chunks: the ESP32 also measures distances
            ser.write(data[k:k + 128])
            ser.flush()
            time.sleep(0.02)
        end = time.monotonic() + REPLY_TIMEOUT_S
        buf = b""
        while time.monotonic() < end:
            buf += ser.read(256)
            *lines, buf = buf.split(b"\n")
            for raw in lines:
                text = raw.decode(errors="replace").strip()
                if text.startswith("CLOUD ok") or text.startswith("CLOUD error"):
                    return text
        return None
    finally:
        ser.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", help="serial port of the gateway ECU (default: first ESP32 found)")
    parser.add_argument("--ca-file", help="PEM file with the API's root certificate(s), instead of Let's Encrypt")
    parser.add_argument("--erase", action="store_true", help="forget the backend connection")
    args = parser.parse_args(argv)

    if args.erase:
        payload = {"cloud": "none"}
    else:
        config = load_config()
        if not config.get("serial") or not config.get("secret"):
            raise SystemExit("No cabin unit configured. Run python -m gateway.configure first.")
        # Validates them. Plain HTTP only reaches the car for a development API
        # on the local network, configured with --allow-insecure.
        unit = DeviceClient(config["api"], config["serial"], config["secret"],
                            allow_insecure=config.get("allowInsecure", False))
        api = config["api"].rstrip("/")
        # The firmware's "secret" field holds the car key, never the unit's own secret.
        payload = {"cloud": "set", "api": api, "serial": config["serial"], "secret": car_key(unit.secret), "ca": ""}
        if urllib.parse.urlsplit(api).scheme == "https":
            if args.ca_file:
                with open(args.ca_file, encoding="ascii") as f:
                    payload["ca"] = f.read()
            else:
                payload["ca"] = system_roots(DEFAULT_ROOTS, OPTIONAL_ROOTS)
        else:
            print("Warning: plain HTTP. Use it only with a development API on your own network.")

    port = pick_port(args.port)
    print(f"Sending to the gateway ECU on {port} ...")
    reply = send_line(port, json.dumps(payload, separators=(",", ":")))
    if reply is None:
        raise SystemExit("No answer from the ESP32. Is it the gateway ECU with firmware 1.1.0 or later?")
    print(reply)
    if not reply.startswith("CLOUD ok"):
        sys.exit(1)
    if not args.erase:
        print("Saved in the ESP32's flash. Unplug it: on WiFi it reports to "
              f"{payload['api']} as {payload['serial']}.")


if __name__ == "__main__":
    main()
