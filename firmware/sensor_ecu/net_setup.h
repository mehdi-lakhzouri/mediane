/*
 * Bluetooth setup for the mobile app (gateway only).
 *
 * The app connects over BLE, pairs with the PIN printed on the robot, then:
 *   - reads INFO        {"name","fw","mac","gsm_module","serial"}
 *                       serial: the Mediane unit serial given by provision_car
 *                       ("" until provisioned). The app compares it with the
 *                       unit assigned to the driver before sending a network.
 *   - writes NET_CONFIG {"mode":"wifi","ssid":"...","password":"..."}
 *                       {"mode":"gsm","apn":"...","user":"...","password":"...","pin":"..."}
 *                       {"mode":"none"}  (forget the network)
 *   - gets NET_STATUS   {"mode","state","detail"}  state = not_configured | connecting |
 *                       connected | failed | unsupported | refused | error
 *   - gets CAR_STATUS   live car state, every 250 ms
 * Every characteristic needs an encrypted, PIN-authenticated link.
 * The network can only be changed while the car is stopped.
 */
#pragma once

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLE2902.h>
#include <BLESecurity.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_wifi.h>

namespace net {

const char *SERVICE_UUID    = "c6a10001-3f2b-4e8a-9d51-7b2e0c4a9f10";
const char *INFO_UUID       = "c6a10002-3f2b-4e8a-9d51-7b2e0c4a9f10";
const char *CONFIG_UUID     = "c6a10003-3f2b-4e8a-9d51-7b2e0c4a9f10";
const char *NET_STATUS_UUID = "c6a10004-3f2b-4e8a-9d51-7b2e0c4a9f10";
const char *CAR_STATUS_UUID = "c6a10005-3f2b-4e8a-9d51-7b2e0c4a9f10";

const char *FIRMWARE = "1.1.0";
const bool HAS_GSM_MODULE = false;
const unsigned long WIFI_TIMEOUT_MS = 20000;

const esp_gatt_perm_t PERM_READ = ESP_GATT_PERM_READ_ENC_MITM;
const esp_gatt_perm_t PERM_WRITE = ESP_GATT_PERM_WRITE_ENC_MITM;

BLEServer *server = nullptr;
BLECharacteristic *chInfo, *chConfig, *chNetStatus, *chCar;
volatile bool clientConnected = false;

portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
char pendingBuf[512];
volatile size_t pendingLen = 0;

Preferences prefs;
String infoName, infoMac;
String mode, wifiSsid, wifiPass, gsmApn, gsmUser, gsmPass, gsmPin;
String state = "not_configured", detail = "";
unsigned long connectStart = 0;
uint8_t espnowChannel = 1;

// ---------- small JSON helpers (flat objects with string values only) ----------
String esc(const String &s) {
  String o;
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '"' || c == '\\') { o += '\\'; o += c; }
    else if ((uint8_t)c < 0x20) o += ' ';
    else o += c;
  }
  return o;
}

bool getStr(const char *js, const char *key, String &out) {
  String pat = String("\"") + key + "\"";
  const char *p = strstr(js, pat.c_str());
  if (!p) return false;
  p += pat.length();
  while (*p == ' ') p++;
  if (*p != ':') return false;
  p++;
  while (*p == ' ') p++;
  if (*p != '"') return false;
  p++;
  out = "";
  while (*p && *p != '"') {
    if (*p == '\\' && p[1]) p++;
    out += *p++;
  }
  return *p == '"';
}

// ---------- status ----------
void setStatus(const String &s, const String &d) {
  state = s;
  detail = d;
  String js = "{\"mode\":\"" + esc(mode.length() ? mode : "none") + "\",\"state\":\"" + s +
              "\",\"detail\":\"" + esc(d) + "\"}";
  chNetStatus->setValue(js.c_str());
  if (clientConnected) chNetStatus->notify();
  Serial.println("Network: " + s + (d.length() ? " - " + d : ""));
}

void publishCar(const String &json) {
  chCar->setValue(json.c_str());
  if (clientConnected) chCar->notify();
}

// ---------- INFO ----------
// Rebuilt at boot and after every provisioning line (USB), so the app always
// reads the serial the car signs with.
void refreshInfo() {
  Preferences cloudPrefs;
  String serial = "";
  if (cloudPrefs.begin("cloud", true)) {
    serial = cloudPrefs.getString("serial", "");
    cloudPrefs.end();
  }
  String info = String("{\"name\":\"") + infoName + "\",\"fw\":\"" + FIRMWARE + "\",\"mac\":\"" + infoMac +
                "\",\"gsm_module\":" + (HAS_GSM_MODULE ? "true" : "false") + ",\"serial\":\"" + esc(serial) + "\"}";
  chInfo->setValue(info.c_str());
}

// ---------- WiFi ----------
void stopWifi() {
  WiFi.disconnect(false, true);
  esp_wifi_set_channel(espnowChannel, WIFI_SECOND_CHAN_NONE);  // back to the ESP-NOW channel
}

void startWifi() {
  WiFi.disconnect(false, true);
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  connectStart = millis();
  setStatus("connecting", "Connecting to " + wifiSsid);
}

void loadAndStart() {
  prefs.begin("net", true);
  mode = prefs.getString("mode", "");
  wifiSsid = prefs.getString("ssid", "");
  wifiPass = prefs.getString("wpass", "");
  gsmApn = prefs.getString("apn", "");
  gsmUser = prefs.getString("guser", "");
  gsmPass = prefs.getString("gpass", "");
  gsmPin = prefs.getString("gpin", "");
  prefs.end();

  if (mode == "wifi" && wifiSsid.length()) startWifi();
  else if (mode == "gsm") setStatus("unsupported", "GSM saved (APN " + gsmApn + "), no GSM module installed");
  else setStatus("not_configured", "");
}

void applyConfig(const char *js, bool carStopped) {
  String m;
  if (!getStr(js, "mode", m)) return setStatus("error", "Missing mode");
  if (!carStopped) return setStatus("refused", "Stop the car before changing the network");

  if (m == "wifi") {
    String ssid, pass;
    getStr(js, "ssid", ssid);
    getStr(js, "password", pass);
    if (ssid.length() < 1 || ssid.length() > 32) return setStatus("error", "WiFi name must be 1 to 32 characters");
    if (pass.length() > 63 || (pass.length() > 0 && pass.length() < 8))
      return setStatus("error", "WiFi password must be empty or 8 to 63 characters");
    mode = m; wifiSsid = ssid; wifiPass = pass;
    prefs.begin("net", false);
    prefs.putString("mode", mode);
    prefs.putString("ssid", wifiSsid);
    prefs.putString("wpass", wifiPass);
    prefs.end();
    startWifi();
  } else if (m == "gsm") {
    String apn, user, pass, pin;
    getStr(js, "apn", apn);
    getStr(js, "user", user);
    getStr(js, "password", pass);
    getStr(js, "pin", pin);
    if (apn.length() < 1 || apn.length() > 63) return setStatus("error", "APN must be 1 to 63 characters");
    if (pin.length() && (pin.length() < 4 || pin.length() > 8)) return setStatus("error", "SIM PIN must be 4 to 8 digits");
    mode = m; gsmApn = apn; gsmUser = user; gsmPass = pass; gsmPin = pin;
    prefs.begin("net", false);
    prefs.putString("mode", mode);
    prefs.putString("apn", gsmApn);
    prefs.putString("guser", gsmUser);
    prefs.putString("gpass", gsmPass);
    prefs.putString("gpin", gsmPin);
    prefs.end();
    stopWifi();
    if (HAS_GSM_MODULE) setStatus("connecting", "Connecting with APN " + gsmApn);
    else setStatus("unsupported", "GSM saved (APN " + gsmApn + "), no GSM module installed");
  } else if (m == "none") {
    mode = "";
    prefs.begin("net", false);
    prefs.clear();
    prefs.end();
    stopWifi();
    setStatus("not_configured", "Network settings erased");
  } else {
    setStatus("error", "Unknown mode " + m);
  }
}

// ---------- BLE ----------
class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { clientConnected = true; }
  void onDisconnect(BLEServer *) override {
    clientConnected = false;
    BLEDevice::startAdvertising();
  }
};

class ConfigCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    auto v = c->getValue();
    size_t n = v.length();
    if (n == 0 || n >= sizeof(pendingBuf)) return;
    portENTER_CRITICAL(&mux);
    memcpy(pendingBuf, v.c_str(), n);
    pendingBuf[n] = 0;
    pendingLen = n;
    portEXIT_CRITICAL(&mux);
  }
};

BLECharacteristic *addChar(BLEService *svc, const char *uuid, uint32_t props, esp_gatt_perm_t perm) {
  BLECharacteristic *c = svc->createCharacteristic(uuid, props);
  c->setAccessPermissions(perm);
  if (props & BLECharacteristic::PROPERTY_NOTIFY) {
    BLE2902 *cccd = new BLE2902();
    cccd->setAccessPermissions(PERM_READ | PERM_WRITE);
    c->addDescriptor(cccd);
  }
  return c;
}

void setup(uint8_t channel, uint32_t pairingPin) {
  espnowChannel = channel;

  uint8_t mac[6];
  esp_wifi_get_mac(WIFI_IF_STA, mac);
  char name[24], macStr[18];
  snprintf(name, sizeof(name), "CabinGuard-%02X%02X", mac[4], mac[5]);
  snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

  BLEDevice::init(name);
  BLEDevice::setEncryptionLevel(ESP_BLE_SEC_ENCRYPT_MITM);
  BLESecurity *sec = new BLESecurity();
  sec->setStaticPIN(pairingPin);

  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  BLEService *svc = server->createService(SERVICE_UUID);

  chInfo = addChar(svc, INFO_UUID, BLECharacteristic::PROPERTY_READ, PERM_READ);
  chConfig = addChar(svc, CONFIG_UUID, BLECharacteristic::PROPERTY_WRITE, PERM_WRITE);
  chNetStatus = addChar(svc, NET_STATUS_UUID,
                        BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY, PERM_READ);
  chCar = addChar(svc, CAR_STATUS_UUID,
                  BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY, PERM_READ);
  chConfig->setCallbacks(new ConfigCallbacks());

  infoName = name;
  infoMac = macStr;
  refreshInfo();
  chCar->setValue("{\"online\":false}");

  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  Serial.printf("Bluetooth setup ready as %s\n", name);

  loadAndStart();
}

void loop(bool carStopped) {
  char js[sizeof(pendingBuf)];
  bool have = false;
  portENTER_CRITICAL(&mux);
  if (pendingLen) {
    memcpy(js, pendingBuf, pendingLen + 1);
    pendingLen = 0;
    have = true;
  }
  portEXIT_CRITICAL(&mux);
  if (have) applyConfig(js, carStopped);

  if (mode != "wifi") return;
  wl_status_t w = WiFi.status();
  if (state == "connecting") {
    if (w == WL_CONNECTED) {
      setStatus("connected", wifiSsid + " · " + WiFi.localIP().toString() + " · channel " + String(WiFi.channel()));
    } else if (w == WL_NO_SSID_AVAIL && millis() - connectStart > 8000) {
      stopWifi();
      setStatus("failed", "Network " + wifiSsid + " not found");
    } else if (millis() - connectStart > WIFI_TIMEOUT_MS) {
      stopWifi();
      setStatus("failed", "Could not connect: check the password");
    }
  } else if (state == "connected" && w != WL_CONNECTED) {
    connectStart = millis();
    setStatus("connecting", "Connection lost, reconnecting to " + wifiSsid);
  }
}

}  // namespace net
