/*
 * TLS bench test - GATEWAY board (sensor_ecu hardware).
 * Checks that the ESP32 talks HTTPS only to a server it can verify, with the
 * same root certificate and the same WiFiClientSecure as the car firmware.
 * Prints PASS / FAIL per case at 115200 baud; nothing is ever sent to them.
 *
 * Set WIFI_SSID, WIFI_PASSWORD and API_HOST below, flash, open the monitor.
 *
 *   1. API_HOST /api/v1/health       must connect   (control: WiFi, clock, root OK)
 *   2. wrong.host.badssl.com         must fail      (valid Let's Encrypt chain, other name)
 *   3. self-signed.badssl.com        must fail      (no authority)
 *   4. untrusted-root.badssl.com     must fail      (unknown authority)
 *   5. API_HOST, clock set to 2031   must fail      (certificate expired)
 *   6. API_HOST, clock set to 2024   must fail      (certificate not yet valid)
 *
 * 5 and 6 depend on mbedTLS checking dates: a FAIL there means the board's
 * TLS stack ignores certificate dates, and the car relies on the clock only
 * for its signed requests. Report it before trusting the firmware.
 */
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <sys/time.h>
#include <time.h>

const char *WIFI_SSID = "your-wifi";
const char *WIFI_PASSWORD = "your-password";
const char *API_HOST = "api.197-5-133-38.sslip.io";

// ISRG Root X1: every Let's Encrypt chain the API serves reaches it.
const char *ROOTS =
"-----BEGIN CERTIFICATE-----
"
"MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
"
"TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
"
"cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
"
"WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
"
"ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
"
"MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
"
"h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+
"
"0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U
"
"A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
"
"T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH
"
"B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC
"
"B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv
"
"KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn
"
"OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn
"
"jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw
"
"qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI
"
"rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV
"
"HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
"
"hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
"
"ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ
"
"3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK
"
"NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5
"
"ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur
"
"TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC
"
"jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc
"
"oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq
"
"4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
"
"mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d
"
"emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
"
"-----END CERTIFICATE-----
";

int passed = 0, failed = 0;

/** HTTP status of GET https://host/path, or a negative TLS/connection error. */
int fetch(const char *host, const char *path) {
  WiFiClientSecure tls;
  tls.setCACert(ROOTS);
  HTTPClient http;
  http.setTimeout(8000);
  if (!http.begin(tls, host, 443, path, true)) return -100;
  int code = http.GET();
  http.end();
  if (code < 0) {
    char reason[120] = {0};
    tls.lastError(reason, sizeof(reason));
    Serial.printf("      (%s)\n", reason[0] ? reason : HTTPClient::errorToString(code).c_str());
  }
  return code;
}

void expect(const char *what, bool connect, int code) {
  bool ok = connect ? code > 0 : code < 0;
  Serial.printf("%s  %s (got %d)\n", ok ? "PASS" : "FAIL", what, code);
  ok ? passed++ : failed++;
}

void setClock(int year, int month, int day) {
  struct tm t = {};
  t.tm_year = year - 1900;
  t.tm_mon = month - 1;
  t.tm_mday = day;
  struct timeval tv = {mktime(&t), 0};
  settimeofday(&tv, nullptr);
}

bool waitForNtp() {
  configTime(0, 0, "pool.ntp.org", "time.google.com", "time.cloudflare.com");
  for (int i = 0; i < 40 && time(nullptr) < 1700000000; i++) delay(500);
  return time(nullptr) >= 1700000000;
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\nTLS bench test");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) delay(500);
  if (WiFi.status() != WL_CONNECTED) return (void)Serial.println("ABORT  no WiFi");
  if (!waitForNtp()) return (void)Serial.println("ABORT  no NTP answer");

  int control = fetch(API_HOST, "/api/v1/health");
  expect("valid API certificate", true, control);
  if (control <= 0) return (void)Serial.println("ABORT  the control must pass first");

  expect("wrong host name", false, fetch("wrong.host.badssl.com", "/"));
  expect("self-signed certificate", false, fetch("self-signed.badssl.com", "/"));
  expect("untrusted root", false, fetch("untrusted-root.badssl.com", "/"));

  setClock(2031, 1, 1);
  expect("expired certificate (clock in 2031)", false, fetch(API_HOST, "/api/v1/health"));
  setClock(2024, 1, 1);
  expect("not yet valid (clock in 2024)", false, fetch(API_HOST, "/api/v1/health"));
  waitForNtp();

  Serial.printf("\n%d passed, %d failed\n", passed, failed);
}

void loop() {}
