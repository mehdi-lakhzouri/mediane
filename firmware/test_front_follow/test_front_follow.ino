/*
 * Front sensor test - SENSOR board.
 * Only the front ultrasonic is used, the car follows what is in front:
 *   nothing closer than FAR_CM  -> cruise speed
 *   object between STOP_CM and FAR_CM -> slower the closer it gets
 *   object closer than STOP_CM  -> stop, start again when it moves away
 *   sensor not answering        -> stop
 * Wheel speeds are sent 10 times per second to the MOTOR board over ESP-NOW.
 *
 * Serial Monitor (115200): s = stop, g = go.
 * Front sensor: TRIG 5 / ECHO 18 (ECHO through a divider, sensor on 5V).
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const int TRIG_F = 5, ECHO_F = 18;

const float FAR_CM = 80.0;        // farther than this = road free
const float STOP_CM = 10.0;       // closer than this = stop
const float RESTART_CM = 15.0;    // must move back past this before going again
const int CRUISE_SPEED = 110;     // 0..255
const int MIN_SPEED = 30;         // speed just before the stop distance
const unsigned long SEND_MS = 100;
const unsigned long START_DELAY_MS = 3000;
const int MAX_MISSES = 3;         // missed echoes in a row before stopping

const uint8_t CHANNEL = 1;
uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

struct __attribute__((packed)) DriveMsg {
  uint8_t magic;   // 0x7D
  uint8_t seq;
  int16_t left;    // -255..255
  int16_t right;
};

enum Reading { GOT_ECHO, NOTHING, NO_SENSOR };

bool running = true;
bool stoppedByObject = false;
float smoothCm = -1;     // filtered distance, <0 = nothing in range
int misses = 0;
uint8_t seq = 0;

Reading readFront(float &cm) {
  cm = -1;
  if (digitalRead(ECHO_F) == HIGH) return NO_SENSOR;
  digitalWrite(TRIG_F, LOW);
  delayMicroseconds(3);
  digitalWrite(TRIG_F, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_F, LOW);

  uint32_t t0 = micros();
  while (digitalRead(ECHO_F) == LOW)
    if (micros() - t0 > 3000) return NO_SENSOR;

  uint32_t start = micros();
  while (digitalRead(ECHO_F) == HIGH)
    if (micros() - start > 11700) return NOTHING;   // nothing within ~2 m

  cm = (micros() - start) / 58.0f;
  return GOT_ECHO;
}

void send(int speed) {
  DriveMsg m = {0x7D, ++seq, (int16_t)speed, (int16_t)speed};
  esp_now_send(BROADCAST, (uint8_t *)&m, sizeof(m));
}

// speed for a given distance: cruise when far, slower when close, 0 when too close
int speedFor(float cm) {
  if (cm < 0 || cm >= FAR_CM) return CRUISE_SPEED;
  if (cm <= STOP_CM) return 0;
  float k = (cm - STOP_CM) / (FAR_CM - STOP_CM);   // 0 near .. 1 far
  return MIN_SPEED + (int)(k * (CRUISE_SPEED - MIN_SPEED));
}

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(TRIG_F, OUTPUT);
  digitalWrite(TRIG_F, LOW);
  pinMode(ECHO_F, INPUT);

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

  Serial.println("\nFront follow test. s = stop, g = go. Starting in 3 s...");
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 's') { running = false; Serial.println(">> stopped by user"); }
    if (c == 'g') { running = true;  Serial.println(">> go"); }
  }

  static unsigned long lastSend = 0;
  if (millis() - lastSend < SEND_MS) return;
  lastSend = millis();

  float cm;
  Reading r = readFront(cm);
  if (r == NO_SENSOR) {
    misses++;
  } else {
    misses = 0;
    if (r == NOTHING) smoothCm = -1;
    else if (smoothCm < 0 || cm < smoothCm) smoothCm = cm;   // react at once when it gets closer
    else smoothCm = 0.6f * smoothCm + 0.4f * cm;              // speed up gently when it moves away
  }

  int speed = speedFor(smoothCm);

  // once stopped for an object, wait until it is a bit farther before moving again
  if (speed == 0) stoppedByObject = true;
  else if (stoppedByObject && smoothCm >= 0 && smoothCm < RESTART_CM) speed = 0;
  else stoppedByObject = false;

  const char *why = "";
  if (misses >= MAX_MISSES)             { speed = 0; why = "  (front sensor not answering)"; }
  else if (!running)                    { speed = 0; why = "  (stopped by user)"; }
  else if (millis() < START_DELAY_MS)   { speed = 0; why = "  (starting)"; }
  else if (stoppedByObject)             { why = "  (object too close)"; }

  send(speed);

  if (r == NO_SENSOR)  Serial.printf("front: NO SENSOR   speed %3d%s\n", speed, why);
  else if (cm < 0)     Serial.printf("front: far         speed %3d%s\n", speed, why);
  else                 Serial.printf("front: %5.1f cm    speed %3d%s\n", cm, speed, why);
}
