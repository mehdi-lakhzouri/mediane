/**
 * The Android release offered on /mobile-download. The APK itself is a
 * GitHub Release asset; its SHA-256 is published here, on another host, so a
 * tampered download cannot also change the value people compare it with.
 *
 * Update on every release: build, then `sha256sum app-release.apk`.
 */
export const ANDROID_RELEASE = {
  version: "1.2.0",
  versionCode: 3,
  publishedOn: "2026-12-03",
  fileName: "mediane-1.2.0.apk",
  url: "https://github.com/mehdi-lakhzouri/mediane/releases/download/mobile-v1.2.0/mediane-1.2.0.apk",
  sizeBytes: 85_948_685,
  sha256: "6784b0e397222237bce7e34abcb673a25738f75b40dee172a2a52c5125f12e39",
  /** SHA-256 of the signing certificate: the same for every future update. */
  signerSha256:
    "f5acc72070d18859823e6f3e871da77fbdb6c844b1838beb9c6a3fefa5a9aa00",
  minAndroid: "7.0",
} as const;
