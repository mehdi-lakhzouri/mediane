import { ArrowLeft, Download, ShieldCheck, Smartphone } from "lucide-react";
import Link from "next/link";
import { LanguageToggle } from "../../components/language-switch";
import { defineMessages } from "../../../lib/i18n/messages";
import {
  getLocale,
  getMessages,
  localizedMetadata,
} from "../../../lib/i18n/server";
import { Wordmark } from "../_components/icons";
import { CopyButton } from "./copy-button";
import { ANDROID_RELEASE as R } from "./release";

export const generateMetadata = localizedMetadata({
  en: {
    title: "Download Mediane for Android",
    description: `Install the Mediane driver app ${R.version} for Android and check the file before you open it.`,
  },
  fr: {
    title: "Télécharger Mediane pour Android",
    description: `Installez l’application conducteur Mediane ${R.version} pour Android et vérifiez le fichier avant de l’ouvrir.`,
  },
});

const messages = defineMessages({
  en: {
    back: "Mediane home",
    eyebrow: "Android app",
    title: "Install Mediane on your phone",
    lead: "The driver app answers the cabin unit’s alerts, shows your car live and keeps your family informed. Sign in with the account your administrator created for you.",
    download: "Download the APK",
    meta: (size: string, date: string) =>
      `Version ${R.version} · ${size} · ${date}`,
    requires: `Android ${R.minAndroid} or later. Not available on iPhone yet.`,
    stepsTitle: "Install in four steps",
    steps: [
      ["Download the file", "Use Chrome on the phone. Keep the page open."],
      [
        "Check its fingerprint",
        "Optional but recommended: the file must give exactly the value below.",
      ],
      [
        "Allow this install",
        "Android asks once: Settings › Install unknown apps › Chrome › Allow.",
      ],
      [
        "Open it and sign in",
        "Tap Install, open Mediane and sign in with your email and password.",
      ],
    ] as [string, string][],
    checkTitle: "Check the file",
    checkLead:
      "Anyone can rename a file. Its SHA-256 fingerprint cannot be faked: compare it group by group, first and last groups at least.",
    sha: "SHA-256 of the APK",
    copy: "Copy",
    copied: "Copied",
    onComputer: "On a computer, in the folder of the file:",
    signer: "Signing certificate (SHA-256)",
    signerNote:
      "Every Mediane update is signed with this certificate. Android refuses an update signed with another one.",
    updateTitle: "Updating",
    updateBody:
      "Install the new version over the old one: your account and settings stay. If Android says the package conflicts, you had a test build: uninstall it first.",
  },
  fr: {
    back: "Accueil Mediane",
    eyebrow: "Application Android",
    title: "Installez Mediane sur votre téléphone",
    lead: "L’application conducteur répond aux alertes du boîtier, montre votre voiture en direct et tient votre famille informée. Connectez-vous avec le compte créé par votre administrateur.",
    download: "Télécharger l’APK",
    meta: (size: string, date: string) =>
      `Version ${R.version} · ${size} · ${date}`,
    requires: `Android ${R.minAndroid} ou plus récent. Pas encore disponible sur iPhone.`,
    stepsTitle: "Installer en quatre étapes",
    steps: [
      [
        "Téléchargez le fichier",
        "Avec Chrome sur le téléphone. Gardez la page ouverte.",
      ],
      [
        "Vérifiez son empreinte",
        "Facultatif mais conseillé : le fichier doit donner exactement la valeur ci-dessous.",
      ],
      [
        "Autorisez l’installation",
        "Android le demande une fois : Paramètres › Installer des applis inconnues › Chrome › Autoriser.",
      ],
      [
        "Ouvrez-le et connectez-vous",
        "Touchez Installer, ouvrez Mediane et connectez-vous avec votre e-mail et votre mot de passe.",
      ],
    ] as [string, string][],
    checkTitle: "Vérifier le fichier",
    checkLead:
      "N’importe qui peut renommer un fichier. Son empreinte SHA-256, elle, ne se falsifie pas : comparez-la groupe par groupe, au moins le premier et le dernier.",
    sha: "SHA-256 de l’APK",
    copy: "Copier",
    copied: "Copié",
    onComputer: "Sur un ordinateur, dans le dossier du fichier :",
    signer: "Certificat de signature (SHA-256)",
    signerNote:
      "Chaque mise à jour de Mediane est signée avec ce certificat. Android refuse une mise à jour signée avec un autre.",
    updateTitle: "Mettre à jour",
    updateBody:
      "Installez la nouvelle version par-dessus l’ancienne : votre compte et vos réglages sont conservés. Si Android signale un conflit de paquet, vous aviez une version de test : désinstallez-la d’abord.",
  },
});

/** "6784 b0e3 …": groups of four, the way people compare fingerprints. */
function groups(hex: string): string[] {
  return hex.match(/.{4}/g) ?? [hex];
}

export default async function MobileDownloadPage() {
  const [t, locale] = await Promise.all([getMessages(messages), getLocale()]);
  const size = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 0,
  }).format(R.sizeBytes / 1_000_000);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
    new Date(`${R.publishedOn}T12:00:00Z`),
  );
  const hash = groups(R.sha256);

  return (
    <div className="min-h-svh bg-[var(--lp-page)] text-[var(--lp-ink)]">
      <header className="lp-container flex h-[70px] items-center justify-between">
        <Link
          href="/"
          aria-label={t.back}
          className="inline-flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--lp-blue)]"
        >
          <ArrowLeft aria-hidden className="size-4 text-[var(--lp-muted)]" />
          <Wordmark size={22} />
        </Link>
        <LanguageToggle />
      </header>

      <main id="main" className="lp-container pb-24 pt-10 sm:pt-16">
        <section className="grid grid-cols-1 gap-12 lg:grid-cols-[1.05fr_1fr] lg:items-start">
          <div className="min-w-0">
            <p className="lp-eyebrow inline-flex items-center gap-2">
              <Smartphone aria-hidden className="size-4" />
              {t.eyebrow}
            </p>
            <h1 className="mt-4 max-w-[16ch] text-[clamp(34px,5vw,56px)] font-extrabold leading-[1.04] tracking-[-0.03em]">
              {t.title}
            </h1>
            <p className="mt-5 max-w-[52ch] text-[17px] leading-relaxed text-[var(--lp-body)]">
              {t.lead}
            </p>

            <div className="mt-8 flex flex-col items-start gap-3">
              <a
                href={R.url}
                download={R.fileName}
                className="lp-btn-primary h-14 gap-3 rounded-[12px] px-7 text-[16.5px]"
              >
                <Download aria-hidden className="size-5" />
                {t.download}
              </a>
              <p className="text-[14.5px] font-medium text-[var(--lp-ink-soft)]">
                {t.meta(size, date)}
              </p>
              <p className="text-[14px] text-[var(--lp-muted)]">{t.requires}</p>
            </div>

            <h2 className="mt-14 text-[20px] font-bold tracking-[-0.01em]">
              {t.stepsTitle}
            </h2>
            <ol className="mt-5 space-y-5">
              {t.steps.map(([title, body], i) => (
                <li key={title} className="flex gap-4">
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--lp-blue-soft)] text-[14px] font-bold text-[var(--lp-blue)]"
                  >
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{title}</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-[var(--lp-body)]">
                      {body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <aside
            aria-labelledby="check-title"
            className="min-w-0 rounded-[24px] border border-[var(--lp-line)] bg-white p-6 shadow-[var(--lp-shadow-card)] sm:p-8"
          >
            <h2
              id="check-title"
              className="flex items-center gap-2 text-[20px] font-bold tracking-[-0.01em]"
            >
              <ShieldCheck
                aria-hidden
                className="size-5 text-[var(--lp-green)]"
              />
              {t.checkTitle}
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[var(--lp-body)]">
              {t.checkLead}
            </p>

            <div className="mt-6 flex items-center justify-between gap-3">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--lp-muted)]">
                {t.sha}
              </h3>
              <CopyButton
                value={R.sha256}
                label={t.copy}
                copiedLabel={t.copied}
              />
            </div>
            {/* The signature of the page: the fingerprint set out to compare. */}
            <p
              translate="no"
              aria-label={R.sha256}
              className="mt-3 grid grid-cols-4 gap-x-3 gap-y-2 rounded-[16px] bg-[var(--lp-blue-tint)] p-4 font-mono text-[clamp(15px,2.2vw,19px)] tracking-[0.04em] sm:grid-cols-4"
            >
              {hash.map((g, i) => (
                <span
                  key={i}
                  className={
                    i === 0 || i === hash.length - 1
                      ? "font-bold text-[var(--lp-blue)]"
                      : "text-[var(--lp-ink-soft)]"
                  }
                >
                  {g}
                </span>
              ))}
            </p>

            <p className="mt-5 text-[14px] text-[var(--lp-body)]">
              {t.onComputer}
            </p>
            <pre className="mt-2 overflow-x-auto rounded-[12px] bg-[var(--lp-footer)] p-4 text-[13px] leading-relaxed text-white">
              <code>
                {`# Windows\ncertutil -hashfile ${R.fileName} SHA256\n\n# macOS / Linux\nshasum -a 256 ${R.fileName}`}
              </code>
            </pre>

            <div className="mt-6 border-t border-[var(--lp-line)] pt-5">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--lp-muted)]">
                {t.signer}
              </h3>
              <p
                translate="no"
                className="mt-2 break-all font-mono text-[12.5px] leading-relaxed text-[var(--lp-ink-soft)]"
              >
                {groups(R.signerSha256).join(" ")}
              </p>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--lp-muted)]">
                {t.signerNote}
              </p>
            </div>

            <div className="mt-6 rounded-[14px] bg-[var(--lp-amber-bg)] p-4">
              <h3 className="text-[14.5px] font-semibold">{t.updateTitle}</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-[var(--lp-body)]">
                {t.updateBody}
              </p>
            </div>
          </aside>
        </section>
      </main>
    </div>
  );
}
