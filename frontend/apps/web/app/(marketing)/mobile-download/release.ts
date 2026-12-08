/**
 * The Android release offered on /mobile-download. The APK itself is a
 * GitHub Release asset; its SHA-256 is published here, on another host, so a
 * tampered download cannot also change the value people compare it with.
 *
 * Update on every release: build, then `sha256sum app-release.apk`.
 */
export const ANDROID_RELEASE = {
  version: "1.3.0",
  versionCode: 4,
  publishedOn: "2026-12-08",
  fileName: "mediane-1.3.0.apk",
  url: "https://github.com/mehdi-lakhzouri/mediane/releases/download/mobile-v1.3.0/mediane-1.3.0.apk",
  sizeBytes: 86_578_007,
  sha256: "857f0d86f9c015e664666fc03187a140a9fc9466b688af479231789300c24649",
  /** SHA-256 of the signing certificate: the same for every future update. */
  signerSha256:
    "f5acc72070d18859823e6f3e871da77fbdb6c844b1838beb9c6a3fefa5a9aa00",
  minAndroid: "7.0",
} as const;
