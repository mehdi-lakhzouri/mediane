/*
 * ESP-NOW test - COMM board (the one with the ultrasonic sensors).
 * Type in the Serial Monitor (115200 baud):
 *   f = forward, b = backward, l = left only, r = right only, s = stop
 *   p = ping (measures the round trip time)
 * The motor board answers every command, so you see if it arrived.
 * No MAC address to set: the test uses broadcast.
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const uint8_t CHANNEL = 1;
uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

struct __attribute__((packed)) Msg {
  uint8_t magic;   // 0x7E
  char cmd;        // f b l r s p, or 'A' for an answer
  uint8_t seq;
  uint32_t t;      // sender time (micros) for the ping
};

volatile bool gotAnswer = false;
Msg answer;
uint8_t answerMac[6];
uint8_t seq = 0;
uint32_t sentAt = 0;

void handle(const uint8_t *mac, const uint8_t *data, int len) {
  if (len != sizeof(Msg)) return;
  Msg m;
  memcpy(&m, data, sizeof(m));
  if (m.magic != 0x7E || m.cmd != 'A') return;
  answer = m;
  memcpy(answerMac, mac, 6);
  gotAnswer = true;
}

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) { handle(info->src_addr, data, len); }
#else
void onRecv(const uint8_t *mac, const uint8_t *data, int len) { handle(mac, data, len); }
#endif

void setup() {
  Serial.begin(115200);
  delay(300);
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(CHANNEL, WIFI_SECOND_CHAN_NONE);

  uint8_t mac[6];
  esp_wifi_get_mac(WIFI_IF_STA, mac);
  Serial.printf("\nCOMM board MAC: %02X:%02X:%02X:%02X:%02X:%02X\n", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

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

  Serial.println("Type f / b / l / r / s to move the motors, p to ping");
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (strchr("fblrsp", c)) {
      Msg m = {0x7E, c, ++seq, micros()};
      sentAt = m.t;
      esp_err_t e = esp_now_send(BROADCAST, (uint8_t *)&m, sizeof(m));
      Serial.printf("sent '%c' #%u %s\n", c, seq, e == ESP_OK ? "" : "(send error)");
    }
  }

  if (gotAnswer) {
    gotAnswer = false;
    float ms = (micros() - answer.t) / 1000.0;
    Serial.printf("  answer from %02X:%02X:%02X:%02X:%02X:%02X for #%u, round trip %.1f ms\n",
                  answerMac[0], answerMac[1], answerMac[2], answerMac[3], answerMac[4], answerMac[5],
                  answer.seq, ms);
  }

  static uint32_t lastSent = 0;
  if (seq && !gotAnswer && micros() - sentAt > 500000 && sentAt != lastSent) {
    lastSent = sentAt;
    Serial.printf("  no answer for #%u (motor board off, or not flashed?)\n", seq);
  }
}
