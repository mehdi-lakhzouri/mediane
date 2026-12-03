/*
 * ESP-NOW test - MOTOR board.
 * Receives f / b / l / r / s / p from the COMM board, drives the motors
 * and answers so the COMM board knows the command arrived.
 * Also accepts wheel speeds (DriveMsg) from the right side test.
 * Safety: the motors stop by themselves after 2 s without a new command
 * (0.5 s for wheel speed frames, which arrive 10 times per second).
 *
 * Motor driver pins:
 *   Motor 1 (right wheel): PWM 25, DIR1 32, DIR2 33
 *   Motor 2 (left wheel):  PWM 26, DIR1 27, DIR2 4
 * Lift the robot so the wheels spin in the air for the first test.
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const int M1_PWM = 25, M1_DIR1 = 32, M1_DIR2 = 33;
const int M2_PWM = 26, M2_DIR1 = 27, M2_DIR2 = 4;
const int TEST_SPEED = 180;           // 0..255
const unsigned long AUTO_STOP_MS = 2000;

const uint8_t CHANNEL = 1;
uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

struct __attribute__((packed)) Msg {
  uint8_t magic;
  char cmd;
  uint8_t seq;
  uint32_t t;
};

struct __attribute__((packed)) DriveMsg {
  uint8_t magic;   // 0x7D
  uint8_t seq;
  int16_t left;
  int16_t right;
};
const unsigned long DRIVE_TIMEOUT_MS = 500;

volatile bool gotCmd = false;
Msg rx;
volatile bool gotDrive = false;
DriveMsg rxDrive;
unsigned long stopAfterMs = AUTO_STOP_MS;
unsigned long lastCmdMs = 0;
bool moving = false;

void handle(const uint8_t *mac, const uint8_t *data, int len) {
  if (len == sizeof(DriveMsg) && data[0] == 0x7D) {
    memcpy(&rxDrive, data, sizeof(rxDrive));
    gotDrive = true;
    return;
  }
  if (len != sizeof(Msg)) return;
  Msg m;
  memcpy(&m, data, sizeof(m));
  if (m.magic != 0x7E || m.cmd == 'A') return;
  rx = m;
  gotCmd = true;
}

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) { handle(info->src_addr, data, len); }
#else
void onRecv(const uint8_t *mac, const uint8_t *data, int len) { handle(mac, data, len); }
#endif

void pwmSetup(int pin, int ch) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(pin, 1000, 8);
#else
  ledcSetup(ch, 1000, 8);
  ledcAttachPin(pin, ch);
#endif
}

void pwmWrite(int pin, int ch, int duty) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin, duty);
#else
  ledcWrite(ch, duty);
#endif
}

// speed -255..255, 0 = stop
void motor(int pwm, int ch, int d1, int d2, int speed) {
  digitalWrite(d1, speed > 0);
  digitalWrite(d2, speed < 0);
  pwmWrite(pwm, ch, abs(speed));
}

// motor 1 is the right wheel, motor 2 the left wheel
void drive(int left, int right) {
  motor(M1_PWM, 0, M1_DIR1, M1_DIR2, right);
  motor(M2_PWM, 1, M2_DIR1, M2_DIR2, left);
  moving = left || right;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  for (int p : {M1_DIR1, M1_DIR2, M2_DIR1, M2_DIR2}) pinMode(p, OUTPUT);
  pwmSetup(M1_PWM, 0);
  pwmSetup(M2_PWM, 1);
  drive(0, 0);

  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(CHANNEL, WIFI_SECOND_CHAN_NONE);

  uint8_t mac[6];
  esp_wifi_get_mac(WIFI_IF_STA, mac);
  Serial.printf("\nMOTOR board MAC: %02X:%02X:%02X:%02X:%02X:%02X\n", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init FAILED");
    return;
  }
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, BROADCAST, 6);
  peer.channel = CHANNEL;
  peer.ifidx = WIFI_IF_STA;
  esp_now_add_peer(&peer);
  esp_now_register_recv_cb(onRecv);
  Serial.println("Waiting for commands from the COMM board...");
}

void loop() {
  if (gotCmd) {
    gotCmd = false;
    Msg m = rx;
    lastCmdMs = millis();
    stopAfterMs = AUTO_STOP_MS;
    switch (m.cmd) {
      case 'f': drive(TEST_SPEED, TEST_SPEED); break;
      case 'b': drive(-TEST_SPEED, -TEST_SPEED); break;
      case 'l': drive(TEST_SPEED, 0); break;
      case 'r': drive(0, TEST_SPEED); break;
      case 's': drive(0, 0); break;
      case 'p': break;
    }
    Serial.printf("received '%c' #%u\n", m.cmd, m.seq);

    Msg a = {0x7E, 'A', m.seq, m.t};   // echo the time back for the round trip
    esp_now_send(BROADCAST, (uint8_t *)&a, sizeof(a));
  }

  if (gotDrive) {
    gotDrive = false;
    DriveMsg d = rxDrive;
    lastCmdMs = millis();
    stopAfterMs = DRIVE_TIMEOUT_MS;
    int l = constrain(d.left, -255, 255), r = constrain(d.right, -255, 255);
    static int lastL = 9999, lastR = 9999;
    if (l != lastL || r != lastR) Serial.printf("wheels L=%d R=%d\n", l, r);
    lastL = l; lastR = r;
    drive(l, r);
  }

  if (moving && millis() - lastCmdMs > stopAfterMs) {
    drive(0, 0);
    Serial.println("no command -> stop");
  }
}
