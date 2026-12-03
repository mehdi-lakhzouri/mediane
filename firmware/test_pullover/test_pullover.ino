/*
 * Pull-over test - SENSOR board, front + right ultrasonic.
 * The right sensor decides, the front sensor keeps the car safe:
 *   right side free  -> turn right for TURN_MS, then PARKED (stays stopped)
 *   right side busy  -> keep going forward slowly, following the front:
 *                       slower when something is ahead, stop under STOP_CM
 *   front blocked during the turn -> pause the turn until it clears
 *   a sensor not answering        -> stop
 * Wheel speeds are sent 10 times per second to the MOTOR board over ESP-NOW.
 *
 * Serial Monitor (115200): s = stop, g = start again (also after parking).
 *   Front : TRIG 5  / ECHO 18
 *   Right : TRIG 19 / ECHO 21
 * (ECHO through a divider, sensors on 5V)
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const int TRIG_F = 5, ECHO_F = 18;
const int TRIG_R = 19, ECHO_R = 21;

// right side
const float SIDE_BUSY_CM = 30.0;     // closer than this = right side busy
const int TURN_SPEED = 30;           // left wheel while turning, right wheel stopped
const unsigned long TURN_MS = 4000;  // time spent turning right
const unsigned long AFTER_TURN_MS = 2000;  // then straight forward this long, then park
const int CONFIRM = 2;               // same right reading twice before deciding

// front
const float FAR_CM = 80.0;           // farther than this = full forward speed
const float STOP_CM = 10.0;          // closer than this = stop
const float RESTART_CM = 15.0;       // must move back past this before going again
const int FORWARD_SPEED = 30;        // forward speed with nothing ahead
const int MIN_SPEED = 30;            // speed just before STOP_CM

const int MAX_MISSES = 3;            // missed echoes in a row = sensor failed
const unsigned long SEND_MS = 100;
const unsigned long START_DELAY_MS = 3000;

const uint8_t CHANNEL = 1;
uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

struct __attribute__((packed)) DriveMsg {
  uint8_t magic;   // 0x7D
  uint8_t seq;
  int16_t left;    // -255..255
  int16_t right;
};

enum Mode { WAITING, FORWARD, TURNING, AFTER_TURN, PARKED };
const char *MODE_NAME[] = {"WAITING", "FORWARD", "TURN RIGHT", "STRAIGHT", "PARKED"};

enum Reading { GOT_ECHO, NOTHING, NO_SENSOR };

struct Sonar {
  int trig, echo;
  float cm = -1;     // filtered distance, <0 = nothing in range
  int misses = 0;
  bool ok() const { return misses < MAX_MISSES; }
};
Sonar front = {TRIG_F, ECHO_F};
Sonar right = {TRIG_R, ECHO_R};

Mode mode = WAITING;
bool running = true;
bool frontHold = false;          // stopped for an object ahead
unsigned long turnedMs = 0;      // time actually spent turning
int rightFree = 0, rightBusy = 0;
uint8_t seq = 0;

Reading ping(int trig, int echo, float &cm) {
  cm = -1;
  if (digitalRead(echo) == HIGH) return NO_SENSOR;
  digitalWrite(trig, LOW);
  delayMicroseconds(3);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);

  uint32_t t0 = micros();
  while (digitalRead(echo) == LOW)
    if (micros() - t0 > 3000) return NO_SENSOR;

  uint32_t start = micros();
  while (digitalRead(echo) == HIGH)
    if (micros() - start > 11700) return NOTHING;   // nothing within ~2 m

  cm = (micros() - start) / 58.0f;
  return GOT_ECHO;
}

void update(Sonar &s) {
  float cm;
  Reading r = ping(s.trig, s.echo, cm);
  if (r == NO_SENSOR) { s.misses++; return; }
  s.misses = 0;
  if (r == NOTHING) s.cm = -1;
  else if (s.cm < 0 || cm < s.cm) s.cm = cm;     // react at once when it gets closer
  else s.cm = 0.6f * s.cm + 0.4f * cm;           // relax gently when it moves away
}

// forward speed allowed by the front sensor
int frontSpeed() {
  float cm = front.cm;
  int speed;
  if (cm < 0 || cm >= FAR_CM) speed = FORWARD_SPEED;
  else if (cm <= STOP_CM) speed = 0;
  else speed = MIN_SPEED + (int)((cm - STOP_CM) / (FAR_CM - STOP_CM) * (FORWARD_SPEED - MIN_SPEED));

  if (speed == 0) frontHold = true;
  else if (frontHold && cm >= 0 && cm < RESTART_CM) speed = 0;
  else frontHold = false;
  return speed;
}

void send(int left, int rightWheel) {
  DriveMsg m = {0x7D, ++seq, (int16_t)left, (int16_t)rightWheel};
  esp_now_send(BROADCAST, (uint8_t *)&m, sizeof(m));
}

void setMode(Mode m) {
  if (m == mode) return;
  Serial.printf(">> %s -> %s\n", MODE_NAME[mode], MODE_NAME[m]);
  if (m == TURNING || m == AFTER_TURN) turnedMs = 0;
  mode = m;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  for (int p : {TRIG_F, TRIG_R}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  pinMode(ECHO_F, INPUT);
  pinMode(ECHO_R, INPUT);

  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(CHANNEL, WIFI_SECOND_CHAN_NONE);
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init FAILED");
    return;
  }
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, BROADCAST, 6);
  peer.channel = CHANNEL;
  peer.ifidx = WIFI_IF_STA;
  esp_now_add_peer(&peer);

  Serial.println("\nPull-over test (front + right). s = stop, g = go. Starting in 3 s...");
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 's') { running = false; Serial.println(">> stopped by user"); }
    if (c == 'g') {
      running = true;
      if (mode == PARKED) setMode(WAITING);
      Serial.println(">> go");
    }
  }

  static unsigned long lastTick = 0;
  if (millis() - lastTick < SEND_MS) return;
  unsigned long dt = millis() - lastTick;
  lastTick = millis();

  update(front);
  delay(40);               // let the front echo die before firing the right one
  update(right);

  if (right.ok()) {
    bool busy = right.cm >= 0 && right.cm < SIDE_BUSY_CM;
    rightBusy = busy ? rightBusy + 1 : 0;
    rightFree = busy ? 0 : rightFree + 1;
  } else {
    rightBusy = rightFree = 0;
  }

  int speed = frontSpeed();
  int left = 0, rightWheel = 0;
  const char *why = "";

  if (!front.ok() || !right.ok()) {
    why = !front.ok() ? "front sensor not answering" : "right sensor not answering";
    if (mode != PARKED) setMode(WAITING);
  } else if (!running) {
    why = "stopped by user";
  } else if (millis() < START_DELAY_MS) {
    why = "starting";
  } else {
    // right side first: free -> turn, busy -> keep forward
    if (mode == WAITING || mode == FORWARD) {
      if (rightFree >= CONFIRM) setMode(TURNING);
      else if (rightBusy >= CONFIRM) setMode(FORWARD);
    }

    if (mode == FORWARD) {
      left = rightWheel = speed;
      if (speed == 0) why = "object ahead";
    } else if (mode == TURNING) {
      if (speed == 0) {
        why = "object ahead, turn paused";
      } else {
        left = TURN_SPEED;
        turnedMs += dt;
        if (turnedMs >= TURN_MS) setMode(AFTER_TURN);
      }
    } else if (mode == AFTER_TURN) {     // straight forward along the side, then park
      if (speed == 0) {
        why = "object ahead, paused";
      } else {
        left = rightWheel = speed;
        turnedMs += dt;
        if (turnedMs >= AFTER_TURN_MS) { setMode(PARKED); left = rightWheel = 0; }
      }
    }
  }

  send(left, rightWheel);

  char f[12], r[12];
  if (!front.ok()) strcpy(f, "NO SENSOR"); else if (front.cm < 0) strcpy(f, "far"); else snprintf(f, sizeof(f), "%.1f cm", front.cm);
  if (!right.ok()) strcpy(r, "NO SENSOR"); else if (right.cm < 0) strcpy(r, "far"); else snprintf(r, sizeof(r), "%.1f cm", right.cm);
  Serial.printf("front %-9s right %-9s %-10s L=%3d R=%3d %s\n", f, r, MODE_NAME[mode], left, rightWheel, why);
}
