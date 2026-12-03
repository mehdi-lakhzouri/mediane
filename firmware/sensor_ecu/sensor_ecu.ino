/*
 * Sensor + Gateway ECU
 *  - reads the 3 ultrasonic sensors
 *  - receives the cabin unit commands (0 / 1 / R) on the USB serial port (dashboard)
 *  - sends distances + command to the Drive ECU over ESP-NOW (encrypted) every 50 ms
 *  - receives the car state back from the Drive ECU and prints it on USB for the dashboard
 *  - on WiFi: reports the car state to the backend and collects the dashboard's commands
 *    (EMERGENCY / RESET) from it, so the car also works on batteries with no cable
 *    (see cloud_link.h; set up once over USB with python -m gateway.provision_car)
 *
 * The Drive ECU (motors, steering) is never connected to the laptop or the internet:
 * this board is the only way in, and it can only pass the 3 commands (0 / 1 / R).
 *
 * Wiring (HC-SR04):
 *   Front : TRIG 5  / ECHO 18
 *   Right : TRIG 19 / ECHO 21
 *   Rear  : TRIG 22 / ECHO 23
 * ECHO is 5V -> use a divider on each ECHO pin (1k from sensor, 2k to GND).
 * Sensors VCC = 5V (VIN pin), common GND with the ESP32.
 *
 * Mobile app setup over Bluetooth: see net_setup.h.
 * Arduino IDE: Tools > Partition Scheme > "Huge APP (3MB No OTA)" (Bluetooth + WiFi need the space).
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "net_setup.h"
#include "cloud_link.h"

// PIN the app asks for when pairing: change it and write it on a label on the robot
const uint32_t PAIRING_PIN = 482916;

enum { FRONT = 0, RIGHT = 1, REAR = 2, NUM_SENSORS = 3 };

const int TRIG_PIN[NUM_SENSORS] = {5, 19, 22};
const int ECHO_PIN[NUM_SENSORS] = {18, 21, 23};

// MAC address of the Drive ECU (it prints it on the serial monitor at boot)
uint8_t DRIVE_MAC[6] = {0x00, 0x00, 0x00, 0x00, 0x00, 0x00};

// must be the same on both boards (exactly 16 characters each)
const uint8_t ESPNOW_CHANNEL = 1;
const char PMK[] = "embs-pmk-key-001";
const char LMK[] = "embs-lmk-key-001";

const unsigned long PERIOD_MS = 50;
const unsigned long STATUS_PRINT_MS = 250;
const unsigned long DRIVE_TIMEOUT_MS = 500;  // no state from the Drive ECU -> OFFLINE
const uint16_t FAR_MM = 2000;                // anything further is reported as 2000
const uint32_t ECHO_START_TIMEOUT_US = 3000;
const uint32_t ECHO_MAX_US = 11700;          // ~2 m round trip
const uint8_t FAULT_LIMIT = 10;              // missed echoes in a row before a sensor is faulty
const uint8_t RESET_REPEAT = 3;              // R is sent in 3 frames in case one is lost

// ---------- frames (same definitions on both boards) ----------
const uint8_t SENSOR_MAGIC = 0xA5;
const uint8_t DRIVE_MAGIC = 0x5A;

struct __attribute__((packed)) SensorFrame {   // gateway -> drive
  uint8_t magic;
  uint8_t counter;              // alive counter, +1 every frame
  uint16_t dist[NUM_SENSORS];   // mm
  uint8_t faults;               // bit i set = sensor i faulty
  uint8_t cmd;                  // 0 = none, '0', '1' or 'R'
  uint8_t crc;                  // CRC-8 of all previous bytes
};

struct __attribute__((packed)) DriveStatus {   // drive -> gateway
  uint8_t magic;
  uint8_t counter;
  uint8_t state;                // index in STATE_NAME
  uint8_t speed;                // %
  uint8_t steer;                // servo angle
  uint8_t sensorLink;           // 1 = the drive receives our frames
  uint8_t faults;               // sensor faults seen by the drive
  uint8_t event;                // last event code (EVENT_TEXT)
  uint8_t eventSeq;             // +1 at every new event
  uint8_t crc;
};

const char *STATE_NAME[] = {"IDLE", "NORMAL", "WARN", "CHECK", "MOVE",
                            "STRAIGHTEN", "STOP_IN_LANE", "PARKED"};
const uint8_t NUM_STATES = sizeof(STATE_NAME) / sizeof(STATE_NAME[0]);
const char *EVENT_TEXT[] = {"", "Obstacle ahead -> stop in lane",
                            "Sensor fault or link lost -> stop in lane",
                            "Keep-alive lost -> pull over",
                            "Roadside blocked for 10 s -> stop in lane",
                            "Reset refused: car not parked",
                            "Start refused: sensors not ready"};
const uint8_t NUM_EVENTS = sizeof(EVENT_TEXT) / sizeof(EVENT_TEXT[0]);

enum EchoResult { ECHO_OK, ECHO_BUSY, ECHO_NONE };

uint16_t history[NUM_SENSORS][3];
uint8_t histIdx[NUM_SENSORS] = {0};
uint16_t filtered[NUM_SENSORS];
uint8_t missCount[NUM_SENSORS] = {0};
uint8_t frameCounter = 0;
unsigned long lastSend = 0;
unsigned long lastPrint = 0;
uint32_t sendErrors = 0;

char pendingCmd = 0;
uint8_t resetLeft = 0;
uint8_t emergencyLeft = 0;     // emergency from the backend: sent in 3 frames too

// one provisioning line from USB: {"cloud":"set",...}
char cfgLine[4096];
size_t cfgLen = 0;
bool cfgActive = false;

bool carStopped();

portMUX_TYPE rxMux = portMUX_INITIALIZER_UNLOCKED;
DriveStatus rxStatus;
volatile unsigned long rxStatusMs = 0;
volatile bool rxHaveStatus = false;
volatile uint32_t badFrames = 0;

int lastPrintedState = -1;
uint8_t lastEventSeq = 0;
bool eventSeqInit = false;

// =====================================================================

uint8_t crc8(const uint8_t *data, size_t len) {
  uint8_t crc = 0x00;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (int b = 0; b < 8; b++)
      crc = (crc & 0x80) ? (crc << 1) ^ 0x07 : (crc << 1);
  }
  return crc;
}

// ---------- ultrasonic ----------
EchoResult measure(int i, uint16_t &mm) {
  int echo = ECHO_PIN[i];

  // some HC-SR04 clones keep ECHO high for a long time when nothing is in range
  if (digitalRead(echo) == HIGH) return ECHO_BUSY;

  digitalWrite(TRIG_PIN[i], LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN[i], HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN[i], LOW);

  uint32_t t0 = micros();
  while (digitalRead(echo) == LOW) {
    if (micros() - t0 > ECHO_START_TIMEOUT_US) return ECHO_NONE;
  }

  uint32_t start = micros();
  while (digitalRead(echo) == HIGH) {
    if (micros() - start > ECHO_MAX_US) {
      mm = FAR_MM;
      return ECHO_OK;
    }
  }

  uint32_t mmCalc = (micros() - start) * 343UL / 2000UL;  // speed of sound 343 m/s
  mm = mmCalc > FAR_MM ? FAR_MM : mmCalc;
  return ECHO_OK;
}

uint16_t median3(uint16_t a, uint16_t b, uint16_t c) {
  if (a > b) { uint16_t t = a; a = b; b = t; }
  if (b > c) { uint16_t t = b; b = c; c = t; }
  if (a > b) { uint16_t t = a; a = b; b = t; }
  return b;
}

void updateSensor(int i) {
  uint16_t mm;
  EchoResult r = measure(i, mm);

  if (r == ECHO_NONE) {
    if (missCount[i] < 255) missCount[i]++;
    return;
  }
  if (r == ECHO_BUSY) return;   // keep the last value

  missCount[i] = 0;
  history[i][histIdx[i]] = mm;
  histIdx[i] = (histIdx[i] + 1) % 3;
  filtered[i] = median3(history[i][0], history[i][1], history[i][2]);
}

uint8_t sensorFaults() {
  uint8_t f = 0;
  for (int i = 0; i < NUM_SENSORS; i++)
    if (missCount[i] >= FAULT_LIMIT) f |= (1 << i);
  return f;
}

// ---------- commands from the dashboard (USB) ----------
void readCommands() {
  while (Serial.available()) {
    char c = Serial.read();
    // a JSON line is the backend setup, never a command for the car
    if (cfgActive) {
      if (c == '\n' || c == '\r') {
        cfgLine[cfgLen] = 0;
        cfgActive = false;
        cloud::provision(cfgLine, carStopped());
        net::refreshInfo();  // the app reads the new serial over Bluetooth
      } else if (cfgLen < sizeof(cfgLine) - 1) {
        cfgLine[cfgLen++] = c;
      } else {
        cfgActive = false;
        Serial.println("CLOUD error: line too long");
      }
      continue;
    }
    if (c == '{') {
      cfgActive = true;
      cfgLen = 0;
      cfgLine[cfgLen++] = c;
      continue;
    }
    if (c == '0' || c == '1') pendingCmd = c;
    else if (c == 'R' || c == 'r') resetLeft = RESET_REPEAT;
    // anything else is ignored: only the 3 commands can reach the car
  }
}

// ---------- ESP-NOW ----------
void handleFrame(const uint8_t *mac, const uint8_t *data, int len) {
  if (memcmp(mac, DRIVE_MAC, 6) != 0) return;
  if (len != sizeof(DriveStatus)) return;

  DriveStatus s;
  memcpy(&s, data, sizeof(s));
  if (s.magic != DRIVE_MAGIC || crc8(data, len - 1) != s.crc || s.state >= NUM_STATES) {
    badFrames++;
    return;
  }
  portENTER_CRITICAL(&rxMux);
  rxStatus = s;
  rxStatusMs = millis();
  rxHaveStatus = true;
  portEXIT_CRITICAL(&rxMux);
}

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  handleFrame(info->src_addr, data, len);
}
#else
void onRecv(const uint8_t *mac, const uint8_t *data, int len) {
  handleFrame(mac, data, len);
}
#endif

void setupEspNow() {
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);

  uint8_t mac[6];
  esp_wifi_get_mac(WIFI_IF_STA, mac);
  Serial.printf("Sensor/Gateway ECU MAC: %02X:%02X:%02X:%02X:%02X:%02X\n",
                mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init failed, restarting");
    delay(1000);
    ESP.restart();
  }
  esp_now_set_pmk((const uint8_t *)PMK);

  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, DRIVE_MAC, 6);
  peer.channel = 0;  // current channel: follows the router once WiFi is connected
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = true;
  memcpy(peer.lmk, LMK, 16);
  if (esp_now_add_peer(&peer) != ESP_OK) {
    Serial.println("Could not add Drive ECU as peer - check DRIVE_MAC");
  }
  esp_now_register_recv_cb(onRecv);
}

void sendFrame() {
  SensorFrame f;
  f.magic = SENSOR_MAGIC;
  f.counter = frameCounter++;
  for (int i = 0; i < NUM_SENSORS; i++) f.dist[i] = filtered[i];
  f.faults = sensorFaults();

  f.cmd = 0;
  if (emergencyLeft) {
    f.cmd = '1';
    emergencyLeft--;
  } else if (resetLeft) {
    f.cmd = 'R';
    resetLeft--;
  } else if (pendingCmd) {
    f.cmd = pendingCmd;
    pendingCmd = 0;
  }
  f.crc = crc8((const uint8_t *)&f, sizeof(f) - 1);

  if (esp_now_send(DRIVE_MAC, (const uint8_t *)&f, sizeof(f)) != ESP_OK) sendErrors++;
}

// ---------- status for the dashboard (USB) ----------
void reportDrive() {
  portENTER_CRITICAL(&rxMux);
  DriveStatus s = rxStatus;
  bool have = rxHaveStatus;
  unsigned long age = millis() - rxStatusMs;
  portEXIT_CRITICAL(&rxMux);

  if (!have || age > DRIVE_TIMEOUT_MS) {
    if (lastPrintedState != -2) {
      Serial.println("Drive ECU not answering");
      lastPrintedState = -2;
    }
    return;
  }

  // state changes and events, as log lines
  if (s.state != lastPrintedState) {
    if (lastPrintedState >= 0)
      Serial.printf("[%lu] %s -> %s\n", millis(), STATE_NAME[lastPrintedState], STATE_NAME[s.state]);
    lastPrintedState = s.state;
  }
  if (!eventSeqInit) {
    lastEventSeq = s.eventSeq;
    eventSeqInit = true;
  } else if (s.eventSeq != lastEventSeq) {
    lastEventSeq = s.eventSeq;
    if (s.event > 0 && s.event < NUM_EVENTS) {
      Serial.println(EVENT_TEXT[s.event]);
      cloud::reportNotice(s.event);
    }
  }
}

void printStatus() {
  portENTER_CRITICAL(&rxMux);
  DriveStatus s = rxStatus;
  bool online = rxHaveStatus && millis() - rxStatusMs <= DRIVE_TIMEOUT_MS;
  portEXIT_CRITICAL(&rxMux);
  cloud::CarState cs;
  cs.online = online;
  if (online) {
    cs.state = STATE_NAME[s.state];
    cs.speed = s.speed;
    cs.steer = s.steer;
    cs.link = s.sensorLink;
  }
  cs.front = filtered[FRONT];
  cs.right = filtered[RIGHT];
  cs.rear = filtered[REAR];
  cs.faults = sensorFaults() | (online ? s.faults : 0);
  cloud::updateCar(cs);

  if (!online) {
    net::publishCar("{\"online\":false}");
    return;   // the dashboard shows "no answer" when status lines stop
  }

  String js = String("{\"online\":true,\"state\":\"") + STATE_NAME[s.state] + "\",\"spd\":" + s.speed +
              ",\"steer\":" + s.steer + ",\"f\":" + filtered[FRONT] + ",\"r\":" + filtered[RIGHT] +
              ",\"b\":" + filtered[REAR] + ",\"link\":" + (s.sensorLink ? "true" : "false") +
              ",\"faults\":" + (sensorFaults() | s.faults) + "}";
  net::publishCar(js);

  // read by the dashboard (server/robot_link.py): keep the KEY=value format
  Serial.printf("STATE=%s SPD=%u STEER=%u F=%u R=%u B=%u LINK=%s FAULTS=%u BAD=%lu\n",
                STATE_NAME[s.state], s.speed, s.steer,
                filtered[FRONT], filtered[RIGHT], filtered[REAR],
                s.sensorLink ? "ok" : "LOST", sensorFaults() | s.faults,
                (unsigned long)badFrames);
}

// =====================================================================

void setup() {
  Serial.setRxBufferSize(4096);   // room for the one-line backend setup
  Serial.begin(115200);
  delay(200);

  for (int i = 0; i < NUM_SENSORS; i++) {
    pinMode(TRIG_PIN[i], OUTPUT);
    digitalWrite(TRIG_PIN[i], LOW);
    pinMode(ECHO_PIN[i], INPUT);
    for (int k = 0; k < 3; k++) history[i][k] = FAR_MM;
    filtered[i] = FAR_MM;
  }
  memset(&rxStatus, 0, sizeof(rxStatus));

  setupEspNow();
  net::setup(ESPNOW_CHANNEL, PAIRING_PIN);
  cloud::setup();
  Serial.println("Sensor/Gateway ECU ready");
}

bool carStopped() {
  portENTER_CRITICAL(&rxMux);
  bool online = rxHaveStatus && millis() - rxStatusMs <= DRIVE_TIMEOUT_MS;
  uint8_t st = rxStatus.state;
  portEXIT_CRITICAL(&rxMux);
  return !online || st == 0 /* IDLE */ || st == 7 /* PARKED */;
}

void loop() {
  readCommands();
  char fromCloud = cloud::takeCommand();
  if (fromCloud == '1') emergencyLeft = RESET_REPEAT;
  else if (fromCloud == 'R') resetLeft = RESET_REPEAT;
  reportDrive();
  net::loop(carStopped());

  unsigned long now = millis();
  if (now - lastSend >= PERIOD_MS) {
    lastSend = now;
    for (int i = 0; i < NUM_SENSORS; i++) {
      updateSensor(i);
      delay(2);  // let the echo die out before the next sensor
    }
    readCommands();  // pick up a command that arrived while measuring
    sendFrame();
  }

  if (now - lastPrint >= STATUS_PRINT_MS) {
    lastPrint = now;
    printStatus();
  }
}
