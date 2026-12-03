/*
 * Link to the Mediane backend over WiFi (gateway only).
 *
 * Once the car is on WiFi (set up from the app over Bluetooth), the gateway
 * reports the car state about once a second:
 *     POST <api>/device/car/status
 * signed like the AI gateway's requests (backend: devices/domain/device-signature.ts)
 * but with the car key, derived from the cabin unit's secret by provision_car.py.
 * The backend accepts that key on this route only. The answer carries the next
 * command queued by the dashboard (EMERGENCY or RESET), forwarded to the
 * Drive ECU and confirmed ("ack") in the next report.
 *
 * Setup, once, over the USB cable while the car is stopped:
 *     python -m gateway.provision_car --port COM5      (in AI module/dashboard_ai_models)
 * It sends one line {"cloud":"set","api":...,"serial":...,"secret":...,"ca":...},
 * where "secret" is the car key, never the unit's own secret.
 * Everything is stored in flash and survives power off: the car then works on
 * batteries with no cable. {"cloud":"none"} erases it.
 *
 * The network work runs in its own task on core 0, so a slow HTTPS request
 * never delays the 50 ms frames to the Drive ECU.
 */
#pragma once

#include <Arduino.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <mbedtls/base64.h>
#include <mbedtls/md.h>
#include <time.h>

namespace cloud {

const unsigned long REPORT_EVERY_MS = 1000;
const unsigned long RETRY_AFTER_ERROR_MS = 3000;
const time_t VALID_TIME = 1700000000;   // clock not set before NTP answers

struct CarState {
  bool online = false;      // the Drive ECU answers
  const char *state = "IDLE";
  uint8_t speed = 0, steer = 90, faults = 0;
  uint16_t front = 2000, right = 2000, rear = 2000;
  bool link = false;
};

// ---------- shared between the main loop and the network task ----------
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
CarState shared;
uint8_t sharedNotice = 0;        // drive notice waiting to be reported
volatile bool urgent = false;    // state changed: report now
char incomingCmd = 0;            // '1' or 'R', taken by the main loop

// ---------- settings (flash) ----------
Preferences prefs;

struct Api {
  String base, host, prefix;
  uint16_t port = 443;
  bool https = true;
};

// only the network task reads or changes these
Api api;
String serialNo, caPem;
uint8_t secret[32];
bool configured = false;
volatile bool reloadRequested = true;   // load the settings at start-up and after USB setup
const char *firmware = "1.1.0";

String lastCmdId = "", ackId = "";

// ---------- helpers ----------
bool getField(const char *js, const char *key, String &out) {
  String pat = String("\"") + key + "\"";
  const char *p = strstr(js, pat.c_str());
  if (!p) return false;
  p += pat.length();
  while (*p == ' ') p++;
  if (*p++ != ':') return false;
  while (*p == ' ') p++;
  if (*p != '"') return false;
  p++;
  out = "";
  while (*p && *p != '"') {
    if (*p == '\\' && p[1]) {
      p++;
      out += *p == 'n' ? '\n' : *p == 'r' ? '\r' : *p == 't' ? '\t' : *p;
      p++;
    } else {
      out += *p++;
    }
  }
  return *p == '"';
}

bool decodeSecret(const String &b64url, uint8_t out[32]) {
  String s = b64url;
  s.replace('-', '+');
  s.replace('_', '/');
  while (s.length() % 4) s += '=';
  size_t n = 0;
  uint8_t buf[48];
  if (mbedtls_base64_decode(buf, sizeof(buf), &n, (const uint8_t *)s.c_str(), s.length()) != 0) return false;
  if (n != 32) return false;
  memcpy(out, buf, 32);
  return true;
}

bool parseApi(const String &url, Api &a) {
  int scheme = url.indexOf("://");
  if (scheme < 0) return false;
  String proto = url.substring(0, scheme);
  if (proto != "https" && proto != "http") return false;
  a.https = proto == "https";
  String rest = url.substring(scheme + 3);
  int slash = rest.indexOf('/');
  String hostPort = slash < 0 ? rest : rest.substring(0, slash);
  a.prefix = slash < 0 ? "" : rest.substring(slash);
  while (a.prefix.endsWith("/")) a.prefix.remove(a.prefix.length() - 1);
  int colon = hostPort.indexOf(':');
  a.host = colon < 0 ? hostPort : hostPort.substring(0, colon);
  a.port = colon < 0 ? (a.https ? 443 : 80) : hostPort.substring(colon + 1).toInt();
  a.base = url;
  while (a.base.endsWith("/")) a.base.remove(a.base.length() - 1);
  return a.host.length() > 0 && a.port > 0;
}

void hex(const uint8_t *in, size_t n, char *out) {
  static const char *H = "0123456789abcdef";
  for (size_t i = 0; i < n; i++) { out[2 * i] = H[in[i] >> 4]; out[2 * i + 1] = H[in[i] & 15]; }
  out[2 * n] = 0;
}

String sha256Hex(const String &data) {
  uint8_t d[32];
  mbedtls_md(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const uint8_t *)data.c_str(), data.length(), d);
  char h[65];
  hex(d, 32, h);
  return String(h);
}

String hmacHex(const String &data) {
  uint8_t d[32];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), secret, 32,
                  (const uint8_t *)data.c_str(), data.length(), d);
  char h[65];
  hex(d, 32, h);
  return String(h);
}

String newNonce() {
  static const char *A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  String n;
  for (int i = 0; i < 24; i++) n += A[esp_random() & 63];
  return n;
}

// ---------- settings ----------
void load() {
  prefs.begin("cloud", true);
  String url = prefs.getString("api", "");
  serialNo = prefs.getString("serial", "");
  String sec = prefs.getString("secret", "");
  caPem = prefs.getString("ca", "");
  prefs.end();
  configured = url.length() && serialNo.length() && parseApi(url, api) && decodeSecret(sec, secret) &&
               (!api.https || caPem.length());
  if (configured) Serial.printf("CLOUD configured: %s as %s\n", api.base.c_str(), serialNo.c_str());
  else Serial.println("CLOUD not configured (python -m gateway.provision_car)");
}

/** One provisioning line from the USB port. Replies with a CLOUD ... line. */
void provision(const char *js, bool carStopped) {
  String what;
  if (!getField(js, "cloud", what)) return (void)Serial.println("CLOUD error: missing \"cloud\"");
  if (!carStopped) return (void)Serial.println("CLOUD error: stop the car first");

  if (what == "none") {
    prefs.begin("cloud", false);
    prefs.clear();
    prefs.end();
    reloadRequested = true;
    return (void)Serial.println("CLOUD ok: erased");
  }
  if (what != "set") return (void)Serial.println("CLOUD error: unknown action");

  String url, serial, sec, ca;
  getField(js, "api", url);
  getField(js, "serial", serial);
  getField(js, "secret", sec);
  getField(js, "ca", ca);
  Api check;
  uint8_t test[32];
  if (!parseApi(url, check)) return (void)Serial.println("CLOUD error: api must be http(s)://host[:port]/path");
  if (serial.length() < 1 || serial.length() > 64) return (void)Serial.println("CLOUD error: bad serial");
  if (!decodeSecret(sec, test)) return (void)Serial.println("CLOUD error: secret must be base64url of 32 bytes");
  memset(test, 0, sizeof(test));
  if (check.https && ca.indexOf("BEGIN CERTIFICATE") < 0)
    return (void)Serial.println("CLOUD error: https needs the ca certificates");
  if (ca.length() > 3900) return (void)Serial.println("CLOUD error: ca too long (max ~2 certificates)");

  prefs.begin("cloud", false);
  prefs.putString("api", url);
  prefs.putString("serial", serial);
  prefs.putString("secret", sec);
  prefs.putString("ca", ca);
  prefs.end();
  reloadRequested = true;   // applied by the network task between two requests
  Serial.println("CLOUD ok: saved");
}

// ---------- called from the main loop ----------
void updateCar(const CarState &s) {
  portENTER_CRITICAL(&mux);
  bool changed = shared.online != s.online || strcmp(shared.state, s.state) != 0;
  shared = s;
  if (changed) urgent = true;
  portEXIT_CRITICAL(&mux);
}

void reportNotice(uint8_t code) {
  portENTER_CRITICAL(&mux);
  sharedNotice = code;
  urgent = true;
  portEXIT_CRITICAL(&mux);
}

/** Command collected from the backend, or 0. */
char takeCommand() {
  portENTER_CRITICAL(&mux);
  char c = incomingCmd;
  incomingCmd = 0;
  portEXIT_CRITICAL(&mux);
  return c;
}

// ---------- network task ----------
WiFiClientSecure tls;
WiFiClient plain;
bool timeStarted = false;
bool caApplied = false;
bool lastOk = true;

String buildBody(const CarState &s, uint8_t notice) {
  String b = "{\"state\":\"";
  b += s.online ? s.state : "OFFLINE";
  b += "\",\"speed\":" + String(s.speed) + ",\"steer\":" + String(s.steer) +
       ",\"front\":" + String(s.front) + ",\"right\":" + String(s.right) +
       ",\"rear\":" + String(s.rear) + ",\"link\":" + (s.link ? "true" : "false") +
       ",\"faults\":" + String(s.faults) + ",\"firmware\":\"" + firmware + "\"";
  if (notice) b += ",\"notice\":" + String(notice);
  if (ackId.length()) b += ",\"ack\":\"" + ackId + "\"";
  b += "}";
  return b;
}

/** @returns HTTP status, or a negative value when the request could not be sent. */
int postStatus(const String &body, String &response) {
  String path = api.prefix + "/device/car/status";
  String ts = String((long)time(nullptr));
  String nonce = newNonce();
  String canonical = "POST\n" + path + "\n" + ts + "\n" + nonce + "\n" + sha256Hex(body);

  HTTPClient http;
  http.setReuse(true);
  http.setTimeout(5000);
  bool ok = api.https ? http.begin(tls, api.host, api.port, path, true)
                      : http.begin(plain, api.host, api.port, path, false);
  if (!ok) return -1;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-serial", serialNo);
  http.addHeader("x-device-timestamp", ts);
  http.addHeader("x-device-nonce", nonce);
  http.addHeader("x-device-signature", hmacHex(canonical));
  int code = http.POST(body);
  if (code > 0) response = http.getString();
  http.end();
  return code;
}

void handleAnswer(const String &response) {
  // {"data":{"command":null}} or {"data":{"command":{"id":"...","kind":"EMERGENCY"}}}
  String id, kind;
  if (!getField(response.c_str(), "id", id) || !getField(response.c_str(), "kind", kind)) return;
  ackId = id;
  if (id == lastCmdId) return;          // already forwarded, the ack was lost
  lastCmdId = id;
  char c = kind == "EMERGENCY" ? '1' : kind == "RESET" ? 'R' : 0;
  if (!c) return;
  portENTER_CRITICAL(&mux);
  incomingCmd = c;
  portEXIT_CRITICAL(&mux);
  Serial.printf("CLOUD command %s (%s)\n", kind.c_str(), id.c_str());
}

void task(void *) {
  unsigned long nextReport = 0;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(20));
    if (reloadRequested) {
      reloadRequested = false;
      load();
      caApplied = false;
      lastCmdId = ackId = "";
      tls.stop();
    }
    if (!configured || WiFi.status() != WL_CONNECTED) continue;

    if (!timeStarted) {
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      timeStarted = true;
    }
    if (api.https && !caApplied) {
      tls.setCACert(caPem.c_str());   // the server is verified: its answers can stop the car
      caApplied = true;
    }
    if (time(nullptr) < VALID_TIME) continue;

    unsigned long now = millis();
    if (!urgent && now < nextReport) continue;

    portENTER_CRITICAL(&mux);
    CarState s = shared;
    uint8_t notice = sharedNotice;
    urgent = false;
    portEXIT_CRITICAL(&mux);

    String response;
    int code = postStatus(buildBody(s, notice), response);
    bool ok = code == 200;
    if (ok) {
      ackId = "";
      portENTER_CRITICAL(&mux);
      if (sharedNotice == notice) sharedNotice = 0;   // reported
      portEXIT_CRITICAL(&mux);
      handleAnswer(response);
    }
    if (ok != lastOk) {
      if (ok) Serial.println("CLOUD connected");
      else if (code == 401) Serial.println("CLOUD refused (401): check the serial, the car key (provision again after a secret rotation) and that the unit is active");
      else Serial.printf("CLOUD error %d, retrying\n", code);
      lastOk = ok;
    }
    nextReport = millis() + (ok ? REPORT_EVERY_MS : RETRY_AFTER_ERROR_MS);
  }
}

void setup() {
  // TLS needs a large stack; core 0 runs WiFi, the main loop stays on core 1
  xTaskCreatePinnedToCore(task, "cloud", 12288, nullptr, 1, nullptr, 0);
}

}  // namespace cloud
