/*
 * Drive ECU - the only board that moves the car.
 * Receives distances and commands from the Sensor/Gateway ECU over ESP-NOW,
 * runs the safe pull-over, and sends its state back every 100 ms.
 * It is not connected to the laptop or the internet.
 *
 * Commands (from the dashboard, through the gateway):
 *   0 = normal (start driving), repeated every 100 ms as keep-alive
 *   1 = emergency (pull over to the right side). From IDLE (robot switched on and
 *       waiting) it also runs the full pull-over, see EMERGENCY_FROM_IDLE.
 *   R = reset (only accepted when the car is parked)
 * For bench tests without the gateway, set DEBUG_SERIAL_COMMANDS to true and
 * USE_KEEPALIVE to false, then type the commands in the Serial Monitor.
 *
 * Wiring:
 *   Motor 1  PWM 25, DIR1 32, DIR2 33
 *   Motor 2  PWM 26, DIR1 27, DIR2 4
 *            (L298N: remove the ENA/ENB jumpers, driver GND to ESP32 GND)
 *   Servo    signal 13, power from 5V (not from the ESP32 3.3V pin)
 *   LEDs     red 18, green 19 (each with a 220 ohm resistor to GND)
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

// ---------- pins ----------
const int ENA = 25, IN1 = 32, IN2 = 33;   // motor 1 (right wheel): PWM, DIR1, DIR2
const int ENB = 26, IN3 = 27, IN4 = 4;    // motor 2 (left wheel):  PWM, DIR1, DIR2
const int SERVO_PIN = 13;
const int LED_RED = 18, LED_GREEN = 19;

// PWM channels (only used with ESP32 core 2.x)
const int CH_LEFT = 0, CH_RIGHT = 1, CH_SERVO = 4;

// ---------- ESP-NOW ----------
// MAC address of the Sensor ECU (it prints it on the serial monitor at boot)
uint8_t SENSOR_MAC[6] = {0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
const uint8_t ESPNOW_CHANNEL = 1;
const char PMK[] = "embs-pmk-key-001";
const char LMK[] = "embs-lmk-key-001";

// ---------- tuning (adjust on the real car) ----------
const int STEER_CENTER = 90;
const int STEER_RIGHT = 60;    // swap with STEER_LEFT if the servo turns the wrong way
const int STEER_LEFT = 120;
const float STEER_RATE = 150;  // deg/s, smooth steering

const float SPEED_CRUISE = 60;  // %
const float SPEED_SLOW = 35;
const int MIN_PWM = 110;        // below this the motors don't turn

const uint16_t FRONT_SLOW_MM = 600;
const uint16_t FRONT_STOP_MM = 200;
const uint16_t RIGHT_CLEAR_MM = 250;   // roadside free if right distance is above this
const uint16_t CURB_REACHED_MM = 130;  // stop moving right, start straightening
const uint16_t CURB_MIN_MM = 50;       // too close to the curb, stop now
const uint16_t REAR_CLOSE_MM = 300;    // something close behind -> brake gently

const float RAMP_NORMAL = 60;   // %/s
const float RAMP_GENTLE = 25;
const float RAMP_HARD = 400;

const unsigned long WARN_MS = 1500;
const unsigned long CHECK_TIMEOUT_MS = 10000;  // roadside blocked this long -> stop in lane
const unsigned long MOVE_TIMEOUT_MS = 4000;
const float STRAIGHTEN_RATIO = 0.8;            // counter-steer time = ratio * time spent steering right
const unsigned long LINK_TIMEOUT_MS = 300;

const unsigned long STATUS_SEND_MS = 100;

// When the gateway joins a WiFi network it moves to the router's channel.
// If no frame arrives for a while, try the channels one by one until it is found.
const unsigned long CHANNEL_SEARCH_AFTER_MS = 1000;
const unsigned long CHANNEL_HOP_MS = 250;
uint8_t currentChannel = 1;
unsigned long lastHop = 0;

// Robot demo: the robot waits stopped (IDLE) after power on; an emergency from the
// dashboard (over USB or through the backend) makes it run the same pull-over:
// hazards, check the roadside, move to the curb, straighten, stop, park.
// false = the original behaviour (a stopped car that gets "1" just stays parked).
const bool EMERGENCY_FROM_IDLE = true;

// While driving, the cabin unit repeats "0" every 100 ms. If it goes silent, pull over.
const bool USE_KEEPALIVE = true;
const unsigned long KEEPALIVE_MS = 1000;
const bool DEBUG_SERIAL_COMMANDS = false;

// ---------- frames (same definitions on both boards) ----------
enum { FRONT = 0, RIGHT = 1, REAR = 2, NUM_SENSORS = 3 };
const uint8_t SENSOR_MAGIC = 0xA5;
const uint8_t DRIVE_MAGIC = 0x5A;

struct __attribute__((packed)) SensorFrame {   // gateway -> drive
  uint8_t magic;
  uint8_t counter;
  uint16_t dist[NUM_SENSORS];
  uint8_t faults;
  uint8_t cmd;                  // 0 = none, '0', '1' or 'R'
  uint8_t crc;
};

struct __attribute__((packed)) DriveStatus {   // drive -> gateway
  uint8_t magic;
  uint8_t counter;
  uint8_t state;
  uint8_t speed;
  uint8_t steer;
  uint8_t sensorLink;
  uint8_t faults;
  uint8_t event;
  uint8_t eventSeq;
  uint8_t crc;
};

// event codes, the gateway turns them into text for the dashboard
enum Event { EV_NONE, EV_OBSTACLE, EV_SENSOR_FAULT, EV_KEEPALIVE_LOST,
             EV_ROADSIDE_BLOCKED, EV_RESET_REFUSED, EV_START_REFUSED };
const char *EVENT_TEXT[] = {"", "Obstacle ahead -> stop in lane",
                            "Sensor fault or link lost -> stop in lane",
                            "Keep-alive lost -> pull over",
                            "Roadside blocked for 10 s -> stop in lane",
                            "Reset refused: car not parked",
                            "Start refused: sensors not ready"};

portMUX_TYPE frameMux = portMUX_INITIALIZER_UNLOCKED;
SensorFrame rxFrame;
volatile unsigned long rxFrameMs = 0;
volatile bool rxHaveFrame = false;
volatile uint32_t badFrames = 0;
volatile char rxPendingCmd = 0;
uint8_t rxLastCounter = 0;

uint8_t statusCounter = 0;
uint8_t lastEvent = EV_NONE, eventSeq = 0;
unsigned long lastStatusSend = 0;

// ---------- state ----------
enum State { IDLE, NORMAL, WARN, CHECK, MOVE, STRAIGHTEN, STOP_IN_LANE, PARKED };
const char *STATE_NAME[] = {"IDLE", "NORMAL", "WARN", "CHECK", "MOVE",
                            "STRAIGHTEN", "STOP_IN_LANE", "PARKED"};

State state = IDLE;
unsigned long stateStart = 0;
unsigned long moveDuration = 0;

float speedNow = 0, speedTarget = 0, ramp = RAMP_NORMAL;
float steerNow = STEER_CENTER, steerTarget = STEER_CENTER;
unsigned long lastCommandMs = 0;

SensorFrame sensors;
bool linkOk = false;

unsigned long lastLoopMs = 0;
unsigned long lastPrint = 0;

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

void handleFrame(const uint8_t *mac, const uint8_t *data, int len) {
  if (memcmp(mac, SENSOR_MAC, 6) != 0) return;
  if (len != sizeof(SensorFrame)) return;

  SensorFrame f;
  memcpy(&f, data, sizeof(f));
  if (f.magic != SENSOR_MAGIC || crc8(data, len - 1) != f.crc) {
    badFrames++;
    return;
  }

  unsigned long now = millis();
  portENTER_CRITICAL(&frameMux);
  uint8_t diff = f.counter - rxLastCounter;
  // accept only a counter that moved forward (rejects frozen / repeated frames),
  // resync if the link was lost (e.g. sensor board rebooted)
  bool accept = !rxHaveFrame || (diff >= 1 && diff <= 50) ||
                (now - rxFrameMs > LINK_TIMEOUT_MS);
  if (accept) {
    rxFrame = f;
    rxLastCounter = f.counter;
    rxFrameMs = now;
    rxHaveFrame = true;
    if (f.cmd == '0' || f.cmd == '1' || f.cmd == 'R') rxPendingCmd = f.cmd;
  }
  portEXIT_CRITICAL(&frameMux);
}

void sendStatus() {
  DriveStatus s;
  s.magic = DRIVE_MAGIC;
  s.counter = statusCounter++;
  s.state = (uint8_t)state;
  s.speed = (uint8_t)(speedNow + 0.5);
  s.steer = (uint8_t)(steerNow + 0.5);
  s.sensorLink = linkOk ? 1 : 0;
  s.faults = sensors.faults;
  s.event = lastEvent;
  s.eventSeq = eventSeq;
  s.crc = crc8((const uint8_t *)&s, sizeof(s) - 1);
  esp_now_send(SENSOR_MAC, (const uint8_t *)&s, sizeof(s));
}

void reportEvent(Event e) {
  Serial.println(EVENT_TEXT[e]);
  lastEvent = e;
  eventSeq++;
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
  currentChannel = ESPNOW_CHANNEL;
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);

  uint8_t mac[6];
  esp_wifi_get_mac(WIFI_IF_STA, mac);
  Serial.printf("Drive ECU MAC: %02X:%02X:%02X:%02X:%02X:%02X\n",
                mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init failed, restarting");
    delay(1000);
    ESP.restart();
  }
  esp_now_set_pmk((const uint8_t *)PMK);

  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, SENSOR_MAC, 6);
  peer.channel = 0;  // current channel (changes while searching for the gateway)
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = true;
  memcpy(peer.lmk, LMK, 16);
  if (esp_now_add_peer(&peer) != ESP_OK) {
    Serial.println("Could not add Sensor ECU as peer - check SENSOR_MAC");
  }
  esp_now_register_recv_cb(onRecv);
}

// ---------- PWM helpers (work on ESP32 core 2.x and 3.x) ----------
void pwmAttach(int pin, int ch, int freq, int bits) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(pin, freq, bits);
#else
  ledcSetup(ch, freq, bits);
  ledcAttachPin(pin, ch);
#endif
}

void pwmWrite(int pin, int ch, uint32_t duty) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin, duty);
#else
  ledcWrite(ch, duty);
#endif
}

// ---------- actuators ----------
void writeServo(float angle) {
  angle = constrain(angle, 0, 180);
  uint32_t us = 500 + (uint32_t)(angle * 2000.0 / 180.0);
  pwmWrite(SERVO_PIN, CH_SERVO, us * 65535UL / 20000UL);  // 50 Hz, 16 bit
}

void writeMotors(float speedPct) {
  if (speedPct <= 0.5) {
    // short brake: both inputs high
    digitalWrite(IN1, HIGH); digitalWrite(IN2, HIGH);
    digitalWrite(IN3, HIGH); digitalWrite(IN4, HIGH);
    pwmWrite(ENA, CH_LEFT, 255);
    pwmWrite(ENB, CH_RIGHT, 255);
    return;
  }
  int pwm = MIN_PWM + (int)((255 - MIN_PWM) * constrain(speedPct, 0, 100) / 100.0);
  digitalWrite(IN1, HIGH); digitalWrite(IN2, LOW);
  digitalWrite(IN3, HIGH); digitalWrite(IN4, LOW);
  pwmWrite(ENA, CH_LEFT, pwm);
  pwmWrite(ENB, CH_RIGHT, pwm);
}

float approach(float now, float target, float maxStep) {
  if (now < target) return min(now + maxStep, target);
  if (now > target) return max(now - maxStep, target);
  return now;
}

void updateActuators(float dt) {
  speedNow = approach(speedNow, speedTarget, ramp * dt);
  steerNow = approach(steerNow, steerTarget, STEER_RATE * dt);
  writeMotors(speedNow);
  writeServo(steerNow);
}

void updateLeds() {
  bool blink = (millis() / 250) % 2;
  switch (state) {
    case IDLE:
      digitalWrite(LED_GREEN, blink); digitalWrite(LED_RED, LOW); break;
    case NORMAL:
      digitalWrite(LED_GREEN, HIGH); digitalWrite(LED_RED, LOW); break;
    case PARKED:
      digitalWrite(LED_GREEN, LOW); digitalWrite(LED_RED, HIGH); break;
    default:  // pull-over in progress
      digitalWrite(LED_GREEN, LOW); digitalWrite(LED_RED, blink); break;
  }
}

// ---------- state machine ----------
void setState(State s) {
  if (s == state) return;
  Serial.printf("[%lu] %s -> %s\n", millis(), STATE_NAME[state], STATE_NAME[s]);
  state = s;
  stateStart = millis();
}

bool isStopped() { return speedNow <= 0.5; }

bool inPullOver() {
  return state == WARN || state == CHECK || state == MOVE || state == STRAIGHTEN;
}

bool sensorsHealthy() { return linkOk && sensors.faults == 0; }

void stopInLane(bool hard) {
  bool rearClose = linkOk && sensors.dist[REAR] < REAR_CLOSE_MM;
  ramp = hard ? RAMP_HARD : (rearClose ? RAMP_GENTLE : RAMP_NORMAL);
  setState(STOP_IN_LANE);
}

void handleCommand(char c) {
  if (c == '0' || c == '1') lastCommandMs = millis();
  switch (c) {
    case '0':
      if (state == IDLE) {
        if (!sensorsHealthy()) {
          reportEvent(EV_START_REFUSED);
          return;
        }
        setState(NORMAL);
      }
      // ignored while pulling over or parked: once started the stop always finishes
      break;

    case '1':
      if (state == NORMAL) {
        setState(WARN);
      } else if (state == IDLE) {
        if (!EMERGENCY_FROM_IDLE) {
          setState(PARKED);
        } else if (!sensorsHealthy()) {
          reportEvent(EV_START_REFUSED);   // never move blind: stay stopped
          setState(PARKED);
        } else {
          ramp = RAMP_GENTLE;
          setState(WARN);
        }
      }
      break;

    case 'R':
    case 'r':
      if (state == PARKED && isStopped()) setState(IDLE);
      else if (state != IDLE) reportEvent(EV_RESET_REFUSED);
      break;

    default:
      break;  // unknown commands are ignored
  }
}

void readSensors() {
  portENTER_CRITICAL(&frameMux);
  sensors = rxFrame;
  bool have = rxHaveFrame;
  unsigned long age = millis() - rxFrameMs;
  char cmd = rxPendingCmd;
  rxPendingCmd = 0;
  portEXIT_CRITICAL(&frameMux);
  linkOk = have && age <= LINK_TIMEOUT_MS;
  if (cmd) handleCommand(cmd);

  if (DEBUG_SERIAL_COMMANDS) {
    while (Serial.available()) handleCommand((char)Serial.read());
  }
}

void runStateMachine() {
  unsigned long t = millis() - stateStart;
  uint16_t front = sensors.dist[FRONT];
  uint16_t right = sensors.dist[RIGHT];

  // safety checks that apply while moving
  if (state == NORMAL || inPullOver()) {
    if (!sensorsHealthy()) {
      reportEvent(EV_SENSOR_FAULT);
      stopInLane(false);
    } else if (front < FRONT_STOP_MM && inPullOver()) {
      reportEvent(EV_OBSTACLE);
      stopInLane(true);
    }
  }

  switch (state) {
    case IDLE:
      speedTarget = 0;
      steerTarget = STEER_CENTER;
      break;

    case NORMAL:
      steerTarget = STEER_CENTER;
      if (USE_KEEPALIVE && millis() - lastCommandMs > KEEPALIVE_MS) {
        reportEvent(EV_KEEPALIVE_LOST);
        setState(WARN);
        break;
      }
      if (front < FRONT_STOP_MM) {
        speedTarget = 0;          // emergency brake, drive again when it clears
        ramp = RAMP_HARD;
      } else {
        speedTarget = front < FRONT_SLOW_MM ? SPEED_SLOW : SPEED_CRUISE;
        ramp = RAMP_NORMAL;
      }
      break;

    case WARN:  // hazards on, slow down gently
      steerTarget = STEER_CENTER;
      speedTarget = SPEED_SLOW;
      ramp = RAMP_GENTLE;
      if (t >= WARN_MS) setState(CHECK);
      break;

    case CHECK:  // is the roadside free?
      steerTarget = STEER_CENTER;
      speedTarget = SPEED_SLOW;
      if (right > RIGHT_CLEAR_MM) {
        setState(MOVE);
      } else if (t >= CHECK_TIMEOUT_MS) {
        reportEvent(EV_ROADSIDE_BLOCKED);
        stopInLane(false);
      }
      break;

    case MOVE:  // steer towards the curb
      steerTarget = STEER_RIGHT;
      speedTarget = SPEED_SLOW;
      if (right <= CURB_REACHED_MM || t >= MOVE_TIMEOUT_MS) {
        moveDuration = t;
        setState(STRAIGHTEN);
      }
      break;

    case STRAIGHTEN:  // counter-steer to end parallel to the curb
      steerTarget = STEER_LEFT;
      speedTarget = SPEED_SLOW;
      if (right < CURB_MIN_MM || t >= (unsigned long)(moveDuration * STRAIGHTEN_RATIO)) {
        steerTarget = STEER_CENTER;
        stopInLane(right < CURB_MIN_MM);
      }
      break;

    case STOP_IN_LANE:
      speedTarget = 0;
      if (isStopped()) setState(PARKED);
      break;

    case PARKED:  // braked, red LED on, never restarts by itself
      speedTarget = 0;
      steerTarget = STEER_CENTER;
      break;
  }
}

void printStatus() {
  // debug only: the dashboard gets this through the gateway
  Serial.printf("STATE=%s SPD=%.0f STEER=%.0f F=%u R=%u B=%u LINK=%s FAULTS=%u BAD=%lu\n",
                STATE_NAME[state], speedNow, steerNow,
                sensors.dist[FRONT], sensors.dist[RIGHT], sensors.dist[REAR],
                linkOk ? "ok" : "LOST", sensors.faults, (unsigned long)badFrames);
}

// =====================================================================

void setup() {
  Serial.begin(115200);
  delay(200);

  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);
  pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
  pinMode(LED_RED, OUTPUT); pinMode(LED_GREEN, OUTPUT);

  pwmAttach(ENA, CH_LEFT, 1000, 8);
  pwmAttach(ENB, CH_RIGHT, 1000, 8);
  pwmAttach(SERVO_PIN, CH_SERVO, 50, 16);

  writeMotors(0);
  writeServo(STEER_CENTER);
  memset(&sensors, 0, sizeof(sensors));

  setupEspNow();
  Serial.println("Drive ECU ready, waiting for the gateway");
  lastLoopMs = millis();
}

void loop() {
  unsigned long now = millis();
  float dt = (now - lastLoopMs) / 1000.0;
  if (dt < 0.01) return;  // 100 Hz
  lastLoopMs = now;

  readSensors();
  runStateMachine();
  updateActuators(dt);
  updateLeds();

  if (millis() - rxFrameMs > CHANNEL_SEARCH_AFTER_MS && now - lastHop >= CHANNEL_HOP_MS) {
    lastHop = now;
    currentChannel = currentChannel % 13 + 1;
    esp_wifi_set_channel(currentChannel, WIFI_SECOND_CHAN_NONE);
  }
  if (now - lastStatusSend >= STATUS_SEND_MS) {
    lastStatusSend = now;
    sendStatus();
  }
  if (now - lastPrint >= 250) {
    lastPrint = now;
    printStatus();
  }
}
