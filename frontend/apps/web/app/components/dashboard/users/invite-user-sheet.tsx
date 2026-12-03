"use client";

import { useState, type FormEvent } from "react";
import {
  Cpu,
  LoaderCircle,
  Mail,
  ShieldCheck,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import { Button } from "@repo/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/components/ui/dialog";
import { Input } from "@repo/ui/components/ui/input";
import { Label } from "@repo/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/ui/select";
import {
  assignDevice,
  registerDevice,
} from "../../../../lib/api/admin-devices";
import { createUser, type AdminUser } from "../../../../lib/api/admin-users";
import { ApiError } from "../../../../lib/api/client";
import type { Role } from "../../../../lib/api/auth";
import { useErrorText } from "../../../../lib/i18n/api-errors";
import { useMessages } from "../../../../lib/i18n/locale-provider";
import { defineMessages } from "../../../../lib/i18n/messages";
import {
  SecretDialog,
  SerialField,
  type IssuedSecret,
} from "../../../dashboard/health/device-admin";
import { useToast } from "../toast-provider";
import { fullName } from "./format";

const messages = defineMessages({
  en: {
    title: "Invite a user",
    description:
      "They receive an email with a single-use link and a temporary password, and must choose their own password on first sign-in.",
    email: "Email address",
    emailPlaceholder: "driver@company.com",
    firstName: "First name",
    firstNamePlaceholder: "e.g. Amara",
    lastName: "Last name",
    lastNamePlaceholder: "e.g. Okafor",
    role: "Role",
    driver: "Driver",
    admin: "Administrator",
    adminHint: "Administrators can manage every account, including this one.",
    temporaryNote:
      "The temporary password is generated here and shown only in that email. Nobody, including you, can read it afterwards.",
    cancel: "Cancel",
    submit: "Send invitation",
    submitting: "Sending",
    failed: "Could not create the account. Please try again.",
    notSent: "Invitation could not be sent.",
    stepAccount: "Step 1 of 2 · Account",
    stepUnit: "Step 2 of 2 · Cabin unit",
    submitDriver: "Send and continue",
    unitTitle: (name: string) => `${name}'s cabin unit`,
    unitDescription: (email: string) =>
      `The invitation is on its way to ${email}. Register their unit now: it is assigned to them, and they connect the car once signed in.`,
    unitLabel: "Unit name",
    unitLabelDefault: (name: string) => `${name}'s car`,
    later: "Later",
    unitSubmit: "Create and assign",
    unitSubmitting: "Creating",
    unitFailed: "The unit could not be registered.",
    assignFailed: (serial: string) =>
      `Unit ${serial} was registered but not assigned. Assign it from Health & devices.`,
    unitDone: (serial: string, name: string) =>
      `Unit ${serial} assigned to ${name}`,
  },
  fr: {
    title: "Inviter un utilisateur",
    description:
      "La personne reçoit un e-mail contenant un lien à usage unique et un mot de passe temporaire, et doit choisir son propre mot de passe à la première connexion.",
    email: "Adresse e-mail",
    emailPlaceholder: "conducteur@entreprise.com",
    firstName: "Prénom",
    firstNamePlaceholder: "ex. Amara",
    lastName: "Nom",
    lastNamePlaceholder: "ex. Okafor",
    role: "Rôle",
    driver: "Conducteur",
    admin: "Administrateur",
    adminHint:
      "Les administrateurs peuvent gérer tous les comptes, y compris celui-ci.",
    temporaryNote:
      "Le mot de passe temporaire est généré ici et n’apparaît que dans cet e-mail. Personne, pas même vous, ne pourra le lire ensuite.",
    cancel: "Annuler",
    submit: "Envoyer l’invitation",
    submitting: "Envoi",
    failed: "Impossible de créer le compte. Veuillez réessayer.",
    notSent: "L’invitation n’a pas pu être envoyée.",
    stepAccount: "Étape 1 sur 2 · Compte",
    stepUnit: "Étape 2 sur 2 · Boîtier",
    submitDriver: "Envoyer et continuer",
    unitTitle: (name: string) => `Boîtier de ${name}`,
    unitDescription: (email: string) =>
      `L’invitation part vers ${email}. Enregistrez son boîtier maintenant : il lui est attribué, et la personne relie la voiture une fois connectée.`,
    unitLabel: "Nom du boîtier",
    unitLabelDefault: (name: string) => `Voiture de ${name}`,
    later: "Plus tard",
    unitSubmit: "Créer et attribuer",
    unitSubmitting: "Création",
    unitFailed: "Le boîtier n’a pas pu être enregistré.",
    assignFailed: (serial: string) =>
      `Le boîtier ${serial} est enregistré mais pas attribué. Attribuez-le depuis Santé & boîtiers.`,
    unitDone: (serial: string, name: string) =>
      `Boîtier ${serial} attribué à ${name}`,
  },
});

interface InviteUserSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (user: AdminUser) => void;
}

export function InviteUserSheet({
  open,
  onOpenChange,
  onCreated,
}: InviteUserSheetProps) {
  const t = useMessages(messages);
  const errorText = useErrorText();
  const toast = useToast();
  const [role, setRole] = useState<Role>("DRIVER");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Step 2: the driver just invited, waiting for their unit.
  const [driver, setDriver] = useState<AdminUser | null>(null);
  const [generating, setGenerating] = useState(false);
  const [issued, setIssued] = useState<IssuedSecret | null>(null);

  function close(next: boolean) {
    if (submitting) return;
    if (!next) {
      setError(null);
      setDriver(null);
      setGenerating(false);
    }
    onOpenChange(next);
  }

  /** Registers the driver's unit and assigns it; the secret is shown once. */
  async function handleUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!driver || submitting || generating) return;
    const data = new FormData(event.currentTarget);
    const name = fullName(driver);
    setSubmitting(true);
    setError(null);
    let created: { serialNumber: string; secret: string } | null = null;
    try {
      const result = await registerDevice({
        serialNumber: String(data.get("serialNumber") ?? ""),
        label: String(data.get("label") ?? "").trim(),
      });
      created = {
        serialNumber: result.device.serialNumber,
        secret: result.secret,
      };
      await assignDevice(result.device.id, driver.id);
      toast.success(t.unitDone(created.serialNumber, name));
      setIssued({ ...created, driverName: name });
    } catch (err) {
      if (!created) {
        setError(errorText.message(err, t.unitFailed));
        return;
      }
      // Registered but not assigned: the secret must still be shown, once.
      toast.error(
        t.assignFailed(created.serialNumber),
        errorText.message(err, t.unitFailed),
      );
      setIssued(created);
    } finally {
      setSubmitting(false);
    }
    setDriver(null);
    onOpenChange(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const form = event.currentTarget;
    const data = new FormData(form);

    setSubmitting(true);
    setError(null);
    try {
      const created = await createUser({
        email: String(data.get("email") ?? "").trim(),
        firstName: String(data.get("firstName") ?? "").trim(),
        lastName: String(data.get("lastName") ?? "").trim(),
        role,
      });
      form.reset();
      setRole("DRIVER");
      onCreated(created);
      if (created.role === "DRIVER") setDriver(created);
      else onOpenChange(false);
    } catch (err) {
      const message =
        err instanceof ApiError ? errorText.message(err) : t.failed;
      setError(message);
      toast.error(t.notSent, message);
    } finally {
      setSubmitting(false);
    }
  }

  const step =
    role === "DRIVER" || driver ? (
      <p className="mb-1 text-[12px] font-semibold tracking-[0.04em] text-[#2947e8] uppercase">
        {driver ? t.stepUnit : t.stepAccount}
      </p>
    ) : null;

  return (
    <>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent
          overlayClassName="bg-[#18213b]/40 backdrop-blur-[5px] backdrop-saturate-75"
          closeClassName="top-6 right-6 size-10 bg-[#f1f4f9] text-[#1d2b4f] hover:bg-[#e8edf5]"
          className="max-h-[calc(100dvh-2rem)] max-w-[586px] overflow-y-auto rounded-[16px] border-[#dce3ee] shadow-[0_24px_70px_rgba(16,24,40,.24)]"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          {driver ? (
            <form key="unit" method="post" onSubmit={handleUnit}>
              <DialogHeader className="flex-row items-start gap-5 px-7 pt-8 pb-5 text-left">
                <span className="grid size-16 shrink-0 place-items-center rounded-[14px] bg-[#eaf0ff] text-[#2947e8]">
                  <Cpu className="size-8" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 pt-1">
                  {step}
                  <DialogTitle className="text-[28px] leading-8 tracking-[-0.035em]">
                    {t.unitTitle(fullName(driver))}
                  </DialogTitle>
                  <DialogDescription className="mt-1.5 max-w-[426px] text-[14px] leading-[21px]">
                    {t.unitDescription(driver.email)}
                  </DialogDescription>
                </div>
              </DialogHeader>
              <div className="flex flex-col gap-5 px-7 pt-1 pb-[34px]">
                <SerialField
                  id="invite-unit-serial"
                  disabled={submitting}
                  onBusyChange={setGenerating}
                  onError={setError}
                />
                <div className="flex flex-col gap-2">
                  <Label htmlFor="invite-unit-label">{t.unitLabel}</Label>
                  <Input
                    id="invite-unit-label"
                    name="label"
                    required
                    maxLength={100}
                    defaultValue={t.unitLabelDefault(fullName(driver))}
                    disabled={submitting}
                    className="h-11 rounded-[9px]"
                  />
                </div>
                {error && (
                  <p
                    role="alert"
                    className="rounded-lg border border-danger/25 bg-danger-surface px-3 py-2 text-[13px] text-danger-strong"
                  >
                    {error}
                  </p>
                )}
              </div>
              <DialogFooter className="border-t border-border px-7 py-5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => close(false)}
                  disabled={submitting}
                  className="h-11 rounded-[9px] px-6 text-[15px]"
                >
                  {t.later}
                </Button>
                <Button
                  type="submit"
                  disabled={submitting || generating}
                  className="h-11 rounded-[9px] px-6 text-[15px] shadow-[0_5px_14px_rgba(48,71,217,.2)]"
                >
                  {submitting && <LoaderCircle className="animate-spin" />}
                  {submitting ? t.unitSubmitting : t.unitSubmit}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <form key="account" method="post" onSubmit={handleSubmit}>
              <DialogHeader className="flex-row items-start gap-5 px-7 pt-8 pb-5 text-left">
                <span className="grid size-16 shrink-0 place-items-center rounded-[14px] bg-[#eaf0ff] text-[#2947e8]">
                  <UserRoundPlus className="size-8" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 pt-1">
                  {step}
                  <DialogTitle className="text-[28px] leading-8 tracking-[-0.035em]">
                    {t.title}
                  </DialogTitle>
                  <DialogDescription className="mt-1.5 max-w-[426px] text-[14px] leading-[21px]">
                    {t.description}
                  </DialogDescription>
                </div>
              </DialogHeader>

              <div className="flex flex-col gap-5 px-7 pt-1 pb-[34px]">
                <div className="cg-form-reveal cg-form-delay-1 flex flex-col gap-2">
                  <Label htmlFor="invite-email">{t.email}</Label>
                  <div className="relative">
                    <Mail
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-4 z-10 size-[18px] -translate-y-1/2 text-[#7787a4]"
                      strokeWidth={1.8}
                    />
                    <Input
                      id="invite-email"
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      autoComplete="off"
                      placeholder={t.emailPlaceholder}
                      disabled={submitting}
                      className="h-12 rounded-[9px] pr-4 pl-11 text-[16px] focus-visible:ring-[3px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="cg-form-reveal cg-form-delay-2 flex flex-col gap-2">
                    <Label htmlFor="invite-first">{t.firstName}</Label>
                    <div className="relative">
                      <UserRound
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[17px] -translate-y-1/2 text-[#7787a4]"
                        strokeWidth={1.8}
                      />
                      <Input
                        id="invite-first"
                        name="firstName"
                        required
                        maxLength={100}
                        placeholder={t.firstNamePlaceholder}
                        disabled={submitting}
                        className="h-11 rounded-[9px] pr-3 pl-10"
                      />
                    </div>
                  </div>
                  <div className="cg-form-reveal cg-form-delay-3 flex flex-col gap-2">
                    <Label htmlFor="invite-last">{t.lastName}</Label>
                    <div className="relative">
                      <UserRound
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[17px] -translate-y-1/2 text-[#7787a4]"
                        strokeWidth={1.8}
                      />
                      <Input
                        id="invite-last"
                        name="lastName"
                        required
                        maxLength={100}
                        placeholder={t.lastNamePlaceholder}
                        disabled={submitting}
                        className="h-11 rounded-[9px] pr-3 pl-10"
                      />
                    </div>
                  </div>
                </div>

                <div className="cg-form-reveal cg-form-delay-4 flex flex-col gap-2">
                  <Label htmlFor="invite-role">{t.role}</Label>
                  <div className="relative">
                    <ShieldCheck
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[17px] -translate-y-1/2 text-[#7787a4]"
                      strokeWidth={1.8}
                    />
                    <Select
                      value={role}
                      onValueChange={(value) => setRole(value as Role)}
                      disabled={submitting}
                    >
                      <SelectTrigger
                        id="invite-role"
                        className="h-11 w-full rounded-[9px] pr-4 pl-10 text-[15px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="DRIVER">{t.driver}</SelectItem>
                        <SelectItem value="ADMIN">{t.admin}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-[12px] text-muted-foreground">
                    {t.adminHint}
                  </p>
                </div>

                <p className="cg-form-reveal cg-form-delay-5 flex items-start gap-4 rounded-[10px] border border-[#cfdaed] bg-[#f7f9fd] px-5 py-5 text-[14px] leading-[21px] text-[#526180]">
                  <Mail
                    className="mt-0.5 size-6 shrink-0 text-[#2947e8]"
                    strokeWidth={1.8}
                  />
                  {t.temporaryNote}
                </p>

                {error && (
                  <p
                    role="alert"
                    className="rounded-lg border border-danger/25 bg-danger-surface px-3 py-2 text-[13px] text-danger-strong"
                  >
                    {error}
                  </p>
                )}
              </div>

              <DialogFooter className="border-t border-border px-7 py-5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => close(false)}
                  disabled={submitting}
                  className="h-11 rounded-[9px] px-6 text-[15px]"
                >
                  {t.cancel}
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-11 rounded-[9px] px-6 text-[15px] shadow-[0_5px_14px_rgba(48,71,217,.2)]"
                >
                  {submitting && <LoaderCircle className="animate-spin" />}
                  {submitting
                    ? t.submitting
                    : role === "DRIVER"
                      ? t.submitDriver
                      : t.submit}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <SecretDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}
