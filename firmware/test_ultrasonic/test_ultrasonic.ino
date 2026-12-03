/*
 * Ultrasonic test - SENSOR board.
 * Reads the 3 HC-SR04 one after the other and prints the distances
 * 5 times per second (115200 baud).
 *
 *   Front : TRIG 5  / ECHO 18
 *   Right : TRIG 19 / ECHO 21
 *   Rear  : TRIG 22 / ECHO 23
 *
 * What the printout means:
 *   "23.4 cm"   sensor works, object at that distance
 *   "far"       sensor works, nothing closer than ~2 m
 *   "NO SENSOR" no echo pulse at all: wiring, power (5V) or wrong pins
 *   "STUCK"     ECHO stays HIGH: missing divider / bad sensor / ECHO on wrong pin
 * Put your hand in front of each sensor to check it is the right one.
 */

const int N = 3;
const char *NAME[N] = {"FRONT", "RIGHT", "REAR"};
const int TRIG[N] = {5, 19, 22};
const int ECHO[N] = {18, 21, 23};

const uint32_t START_TIMEOUT_US = 3000;   // echo must start within 3 ms
const uint32_t MAX_ECHO_US = 11700;       // ~2 m

enum Result { GOOD, FAR, NO_SENSOR, STUCK };

Result readCm(int i, float &cm) {
  if (digitalRead(ECHO[i]) == HIGH) return STUCK;

  digitalWrite(TRIG[i], LOW);
  delayMicroseconds(3);
  digitalWrite(TRIG[i], HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG[i], LOW);

  uint32_t t0 = micros();
  while (digitalRead(ECHO[i]) == LOW)
    if (micros() - t0 > START_TIMEOUT_US) return NO_SENSOR;

  uint32_t start = micros();
  while (digitalRead(ECHO[i]) == HIGH)
    if (micros() - start > MAX_ECHO_US) return FAR;

  cm = (micros() - start) / 58.0f;
  return GOOD;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  for (int i = 0; i < N; i++) {
    pinMode(TRIG[i], OUTPUT);
    digitalWrite(TRIG[i], LOW);
    pinMode(ECHO[i], INPUT);
  }
  Serial.println("\nUltrasonic test: FRONT / RIGHT / REAR");
}

void loop() {
  char line[120];
  int n = 0;
  for (int i = 0; i < N; i++) {
    float cm = 0;
    Result r = readCm(i, cm);
    switch (r) {
      case GOOD:       n += snprintf(line + n, sizeof(line) - n, "%s %6.1f cm   ", NAME[i], cm); break;
      case FAR:       n += snprintf(line + n, sizeof(line) - n, "%s    far      ", NAME[i]); break;
      case NO_SENSOR: n += snprintf(line + n, sizeof(line) - n, "%s NO SENSOR   ", NAME[i]); break;
      case STUCK:     n += snprintf(line + n, sizeof(line) - n, "%s  STUCK      ", NAME[i]); break;
    }
    delay(30);   // let the echo of one sensor die before firing the next
  }
  Serial.println(line);
  delay(110);
}
