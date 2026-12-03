/*
 * Right side test - SENSOR board.
 * Only the right ultrasonic is used:
 *   object on the right  -> go straight, very slow
 *   right side free      -> turn right (left wheel turns, right wheel stopped)
 *                           for TURN_MS, then stop and stay stopped (parked)
 *   sensor not answering -> stop
 * The decision is sent 10 times per second to the MOTOR board over ESP-NOW
 * as left / right wheel speeds. The motor board stops by itself if the
 * frames stop arriving.
 *
 * Serial Monitor (115200): s = stop, g = start again (also after parking).
 * Right sensor: TRIG 19 / ECHO 21 (ECHO through a divider, sensor on 5V).
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const int TRIG_R = 19, ECHO_R = 21;

const float OBSTACLE_CM = 30.0;   // closer than this = right side busy
const int SLOW_SPEED = 30;        // 0..255, raise it if the wheels do not turn
const int TURN_SPEED = 30;
const unsigned long TURN_MS = 4000;  // how long the car turns before it stops
const int CONFIRM = 2;            // same reading twice before changing action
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

enum Action { STOP, SLOW_STRAIGHT, TURN_RIGHT, PARKED };
const char *ACTION_NAME[] = {"STOP", "SLOW STRAIGHT", "TURN RIGHT", "PARKED"};
unsigned long turnStartMs = 0;

enum Reading { SIDE_BUSY, SIDE_FREE, NO_SENSOR };

bool running = true;
Action action = STOP;
Reading lastReading = NO_SENSOR;
int sameCount = 0;
uint8_t seq = 0;

// distance in cm, or <0 when there is no echo at all
Reading readRight(float &cm) {
  cm = -1;
  if (digitalRead(ECHO_R) == HIGH) return NO_SENSOR;
  digitalWrite(TRIG_R, LOW);
  delayMicroseconds(3);
  digitalWrite(TRIG_R, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_R, LOW);

  uint32_t t0 = micros();
  while (digitalRead(ECHO_R) == LOW)
    if (micros() - t0 > 3000) return NO_SENSOR;

  uint32_t start = micros();
  while (digitalRead(ECHO_R) == HIGH)
    if (micros() - start > 11700) return SIDE_FREE;   // nothing within ~2 m

  cm = (micros() - start) / 58.0f;
  return cm < OBSTACLE_CM ? SIDE_BUSY : SIDE_FREE;
}

void send(int left, int right) {
  DriveMsg m = {0x7D, ++seq, (int16_t)left, (int16_t)right};
  esp_now_send(BROADCAST, (uint8_t *)&m, sizeof(m));
}

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(TRIG_R, OUTPUT);
  digitalWrite(TRIG_R, LOW);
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

  Serial.println("\nRight side test. s = stop, g = go. Starting in 3 s...");
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 's') { running = false; Serial.println(">> stopped by user"); }
    if (c == 'g') {
      running = true;
      if (action == PARKED) action = STOP;
      Serial.println(">> go");
    }
  }

  static unsigned long lastSend = 0;
  if (millis() - lastSend < SEND_MS) return;
  lastSend = millis();

  float cm;
  Reading r = readRight(cm);
  sameCount = (r == lastReading) ? sameCount + 1 : 1;
  lastReading = r;

  Action want = action;
  if (action == PARKED) {
    want = PARKED;                                 // stays there until 'g'
  } else if (action == TURN_RIGHT) {
    if (millis() - turnStartMs >= TURN_MS) want = PARKED;   // turn done -> stop
  } else if (r == NO_SENSOR) {
    want = STOP;                                   // never move blind
  } else if (sameCount >= CONFIRM) {
    want = (r == SIDE_BUSY) ? SLOW_STRAIGHT : TURN_RIGHT;
  }
  if ((!running || millis() < START_DELAY_MS) && want != PARKED) want = STOP;

  if (want != action) {
    Serial.printf(">> %s -> %s\n", ACTION_NAME[action], ACTION_NAME[want]);
    if (want == TURN_RIGHT) turnStartMs = millis();
    action = want;
  }

  switch (action) {
    case STOP:
    case PARKED:        send(0, 0); break;
    case SLOW_STRAIGHT: send(SLOW_SPEED, SLOW_SPEED); break;
    case TURN_RIGHT:    send(TURN_SPEED, 0); break;
  }

  if (r == NO_SENSOR) Serial.printf("right: NO SENSOR   action: %s\n", ACTION_NAME[action]);
  else if (cm < 0)    Serial.printf("right: far         action: %s\n", ACTION_NAME[action]);
  else                Serial.printf("right: %5.1f cm    action: %s\n", cm, ACTION_NAME[action]);
}
