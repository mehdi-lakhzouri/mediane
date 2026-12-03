/**
 * The Android release offered on /mobile-download. The APK itself is a
 * GitHub Release asset; its SHA-256 is published here, on another host, so a
 * tampered download cannot also change the value people compare it with.
 *
 * Update on every release: build, then `sha256sum app-release.apk`.
 */
export const ANDROID_RELEASE = {
  version: "1.1.0",
  versionCode: 2,
  publishedOn: "2026-12-03",
  fileName: "mediane-1.1.0.apk",
  url: "https://github.com/mehdi-lakhzouri/mediane/releases/download/mobile-v1.1.0/mediane-1.1.0.apk",
  sizeBytes: 85_850_017,
  sha256: "4b84c1b34f6f8041a45a4a517bb500ff67afdc6c01fbda0dddfd2fa0a52b96b2",
  /** SHA-256 of the signing certificate: the same for every future update. */
  signerSha256:
    "f5acc72070d18859823e6f3e871da77fbdb6c844b1838beb9c6a3fefa5a9aa00",
  minAndroid: "7.0",
} as const;
