"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  KeyRound,
  LoaderCircle,
  Search,
  Tag,
  UserRoundCheck,
  UserRoundX,
} from "lucide-react";
import { Badge } from "@repo/ui/components/ui/badge";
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
import { cn } from "@repo/ui/lib/utils";
import {
  assignDevice,
  registerDevice,
  revokeDevice,
  rotateDeviceSecret,
  suggestDeviceSerial,
  unassignDevice,
  type AdminDevice,
  type DeviceSetup,
  type DeviceWithSecret,
} from "../../../lib/api/admin-devices";
import { listUsers, type AdminUser } from "../../../lib/api/admin-users";
import { deviceApiUrl } from "../../../lib/api/client";
import { useErrorText } from "../../../lib/i18n/api-errors";
import { useMessages } from "../../../lib/i18n/locale-provider";
import {
  ConfirmDialog,
  type ConfirmRequest,
} from "../../components/dashboard/confirm-dialog";
import { useToast } from "../../components/dashboard/toast-provider";
import { fullName, initials } from "../../components/dashboard/users/format";
import { deviceAdminMessages } from "./device-admin.messages";

/** Accounts the API accepts as a unit's driver (see DevicesService.pair). */
const ASSIGNABLE = new Set([
  "INVITED",
  "PASSWORD_CHANGE_REQUIRED",
  "MFA_SETUP_REQUIRED",
  "PROFILE_SETUP_REQUIRED",
  "ACTIVE",
]);

const SETUP_ORDER: Record<DeviceSetup, number> = {
  UNASSIGNED: 0,
  NETWORK_PENDING: 1,
  CONNECTED: 3,
};

export function SetupBadge({ setup }: { setup: DeviceSetup }) {
  const t = useMessages(deviceAdminMessages).setup;
  return (
    <Badge
      variant={
        setup === "CONNECTED"
          ? "success"
          : setup === "NETWORK_PENDING"
            ? "warning"
            : "outline"
      }
      className="gap-1.5 text-[11px]"
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-current"
      />
      {t[setup]}
    </Badge>
  );
}

/** Assigned › connected by the driver › confirmed by the API. */
export function SetupSteps({ setup }: { setup: DeviceSetup }) {
  const t = useMessages(deviceAdminMessages).setup;
  const reached = SETUP_ORDER[setup];
  return (
    <ol className="mt-1 grid grid-cols-3 gap-2" aria-label={t.section}>
      {t.steps.map((label, index) => {
        const done = reached > index;
        const current = !done && reached === index;
        return (
          <li
            key={label}
            aria-current={current ? "step" : undefined}
            className={cn(
              "rounded-lg border px-3 py-2 text-[11.5px] leading-snug",
              done
                ? "border-success/25 bg-success-surface text-success-strong"
                : current
                  ? "border-warning/30 bg-warning-surface text-warning-strong"
                  : "border-border bg-card text-muted-foreground",
            )}
          >
            <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] opacity-75">
              {t.step} {index + 1}
            </span>
            <span className="mt-0.5 flex items-center gap-1 font-semibold">
              {done && <Check aria-hidden="true" className="size-3.5" />}
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const dialogClass =
  "max-h-[calc(100dvh-2rem)] max-w-[560px] overflow-y-auto rounded-[16px] border-[#dce3ee] shadow-[0_24px_70px_rgba(16,24,40,.24)]";
const overlayClass = "bg-[#18213b]/40 backdrop-blur-[5px] backdrop-saturate-75";

function DialogIntro({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Cpu;
  title: string;
  description: string;
}) {
  return (
    <DialogHeader className="flex-row items-start gap-5 px-7 pt-8 pb-5 text-left">
      <span className="grid size-14 shrink-0 place-items-center rounded-[14px] bg-[#eaf0ff] text-[#2947e8]">
        <Icon className="size-7" strokeWidth={1.8} />
      </span>
      <div className="min-w-0 pt-1">
        <DialogTitle className="text-[24px] leading-8 tracking-[-0.03em]">
          {title}
        </DialogTitle>
        <DialogDescription className="mt-1.5 text-[14px] leading-[21px]">
          {description}
        </DialogDescription>
      </div>
    </DialogHeader>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-lg border border-danger/25 bg-danger-surface px-3 py-2 text-[13px] text-danger-strong"
    >
      {message}
    </p>
  );
}

/**
 * Serial number input with its "Generate" button. Submitted as `serialNumber`
 * with the surrounding form; `onBusyChange` reports a generation in flight.
 */
export function SerialField({
  id,
  disabled,
  onBusyChange,
  onError,
}: {
  id: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const t = useMessages(deviceAdminMessages).register;
  const errorText = useErrorText();
  const [serialNumber, setSerialNumber] = useState("");
  const [serialInvalid, setSerialInvalid] = useState(false);
  const [serialAvailable, setSerialAvailable] = useState(false);
  const [generating, setGenerating] = useState(false);
  const generationRequest = useRef<ReturnType<
    typeof suggestDeviceSerial
  > | null>(null);

  // A dialog closed mid-generation must not apply the late answer.
  useEffect(() => () => void (generationRequest.current = null), []);

  async function generateSerial() {
    if (disabled || generationRequest.current) return;
    onError(null);
    setGenerating(true);
    onBusyChange(true);
    setSerialAvailable(false);
    const request = suggestDeviceSerial();
    generationRequest.current = request;
    try {
      const { serialNumber } = await request;
      if (generationRequest.current !== request) return;
      setSerialNumber(serialNumber);
      setSerialInvalid(false);
      setSerialAvailable(true);
    } catch (err) {
      if (generationRequest.current === request) {
        onError(errorText.message(err, t.serialGenerationFailed));
      }
    } finally {
      if (generationRequest.current === request) {
        generationRequest.current = null;
        setGenerating(false);
        onBusyChange(false);
      }
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{t.serial}</Label>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Tag
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[17px] -translate-y-1/2 text-[#7787a4]"
            strokeWidth={1.8}
          />
          <Input
            id={id}
            name="serialNumber"
            required
            pattern="[A-Z]{2}-[0-9]{3}"
            value={serialNumber}
            onChange={(event) => {
              const value = event.currentTarget.value
                .trim()
                .replace(/[a-z]/g, (letter) => letter.toUpperCase());
              setSerialNumber(
                value.replace(/^([A-Z]{2})\s*-?\s*([0-9]+)$/, "$1-$2"),
              );
              setSerialInvalid(false);
              setSerialAvailable(false);
            }}
            onBlur={(event) => {
              const input = event.currentTarget;
              if (input.value) setSerialInvalid(!input.validity.valid);
            }}
            onInvalid={() => setSerialInvalid(true)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t.serialPlaceholder}
            disabled={disabled}
            readOnly={generating}
            aria-invalid={serialInvalid || undefined}
            aria-describedby={`${id}-hint`}
            className="h-11 rounded-[9px] pl-10 font-mono"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={generateSerial}
          disabled={disabled || generating}
          className="h-11 shrink-0 rounded-[9px]"
        >
          {generating && (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          )}
          {t.generateSerial}
        </Button>
      </div>
      <p
        id={`${id}-hint`}
        aria-live="polite"
        className={cn(
          "text-[12px]",
          serialInvalid ? "text-danger-strong" : "text-muted-foreground",
        )}
      >
        {generating
          ? t.checkingSerial
          : serialInvalid
            ? t.serialInvalid
            : serialAvailable
              ? t.serialAvailable(serialNumber)
              : t.serialHint}
      </p>
    </div>
  );
}

export function RegisterDeviceDialog({
  open,
  onOpenChange,
  onRegistered,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRegistered: (result: DeviceWithSecret) => void;
}) {
  const t = useMessages(deviceAdminMessages).register;
  const errorText = useErrorText();
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close(next: boolean) {
    if (submitting) return;
    if (!next) {
      setError(null);
      setGenerating(false);
    }
    onOpenChange(next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || generating) return;
    const data = new FormData(event.currentTarget);
    setSubmitting(true);
    setError(null);
    try {
      const result = await registerDevice({
        serialNumber: String(data.get("serialNumber") ?? ""),
        label: String(data.get("label") ?? "").trim(),
      });
      onOpenChange(false);
      onRegistered(result);
    } catch (err) {
      setError(errorText.message(err, t.failed));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent overlayClassName={overlayClass} className={dialogClass}>
        <form method="post" onSubmit={handleSubmit}>
          <DialogIntro icon={Cpu} title={t.title} description={t.description} />
          <div className="flex flex-col gap-5 px-7 pt-1 pb-7">
            <SerialField
              id="device-serial"
              disabled={submitting}
              onBusyChange={setGenerating}
              onError={setError}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="device-label">{t.label}</Label>
              <Input
                id="device-label"
                name="label"
                required
                maxLength={100}
                placeholder={t.labelPlaceholder}
                disabled={submitting}
                className="h-11 rounded-[9px]"
              />
            </div>
            <FormError message={error} />
          </div>
          <DialogFooter className="border-t border-border px-7 py-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => close(false)}
              disabled={submitting}
              className="h-11 rounded-[9px] px-6"
            >
              {t.cancel}
            </Button>
            <Button
              type="submit"
              disabled={submitting || generating}
              className="h-11 rounded-[9px] px-6"
            >
              {submitting && <LoaderCircle className="animate-spin" />}
              {submitting ? t.submitting : t.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A secret just issued, and the driver the unit was assigned to, if any. */
export interface IssuedSecret {
  serialNumber: string;
  secret: string;
  driverName?: string;
}

/** Shows a freshly issued secret once, with what to do with it. */
export function SecretDialog({
  issued,
  onClose,
}: {
  issued: IssuedSecret | null;
  onClose: () => void;
}) {
  const t = useMessages(deviceAdminMessages).secret;
  const [copied, setCopied] = useState<"secret" | "command" | null>(null);

  useEffect(() => setCopied(null), [issued]);

  // Adds the unit to the AI dashboard's driver list (gateway/configure.py).
  const command = issued?.driverName
    ? `python -m gateway.configure --api ${deviceApiUrl()} --serial ${issued.serialNumber} --driver "${issued.driverName.replace(/"/g, "")}"`
    : null;

  async function copy(what: "secret" | "command") {
    const text = what === "secret" ? issued?.secret : command;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      // The value stays selectable on screen.
    }
  }

  return (
    <Dialog
      open={issued !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        overlayClassName={overlayClass}
        className={dialogClass}
        onOpenAutoFocus={(event) => event.preventDefault()}
        // Closing by accident would lose the only copy.
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogIntro
          icon={KeyRound}
          title={t.title}
          description={issued ? t.description(issued.serialNumber) : ""}
        />
        <div className="flex flex-col gap-5 px-7 pt-1 pb-7">
          <div className="flex items-stretch gap-2">
            <code
              translate="no"
              className="min-w-0 flex-1 rounded-[10px] border border-[#cfdaed] bg-[#f7f9fd] px-4 py-3 font-mono text-[13.5px] break-all select-all"
            >
              {issued?.secret}
            </code>
            <Button
              type="button"
              variant="outline"
              onClick={() => void copy("secret")}
              className="h-auto min-h-11 shrink-0 rounded-[10px] px-4"
              aria-live="polite"
            >
              {copied === "secret" ? <CheckCircle2 /> : <Copy />}
              {copied === "secret" ? t.copied : t.copy}
            </Button>
          </div>
          {command && (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold">{t.dashboardTitle}</p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {t.dashboardHint(issued?.driverName ?? "")}
              </p>
              <div className="flex items-stretch gap-2">
                <code
                  translate="no"
                  className="min-w-0 flex-1 rounded-[10px] border border-[#cfdaed] bg-[#f7f9fd] px-4 py-3 font-mono text-[12.5px] break-all select-all"
                >
                  {command}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void copy("command")}
                  className="h-auto min-h-11 shrink-0 rounded-[10px] px-4"
                  aria-live="polite"
                >
                  {copied === "command" ? <CheckCircle2 /> : <Copy />}
                  {copied === "command" ? t.copied : t.copy}
                </Button>
              </div>
            </div>
          )}
          <div>
            <p className="text-[13px] font-semibold">{t.stepsTitle}</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-muted-foreground">
              {(command ? t.stepsAssigned : t.steps).map((step) => (
                <li key={step} className="[overflow-wrap:anywhere]">
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <p className="text-[12px] text-muted-foreground">{t.lost}</p>
        </div>
        <DialogFooter className="border-t border-border px-7 py-5">
          <Button
            type="button"
            onClick={onClose}
            className="h-11 rounded-[9px] px-6"
          >
            {t.done}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AssignDeviceDialog({
  device,
  open,
  onOpenChange,
  onAssigned,
  unitOf,
}: {
  device: AdminDevice;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAssigned: (device: AdminDevice, driver: AdminUser) => void;
  /** Serial of the unit each driver already has, by user id. */
  unitOf: ReadonlyMap<string, string>;
}) {
  const t = useMessages(deviceAdminMessages).assign;
  const errorText = useErrorText();
  const [search, setSearch] = useState("");
  const [drivers, setDrivers] = useState<AdminUser[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const page = await listUsers({
          page: 1,
          pageSize: 20,
          role: "DRIVER",
          search: search.trim() || undefined,
          sortBy: "lastName",
          sortDir: "asc",
        });
        if (!cancelled) {
          setDrivers(page.items);
          setLoadFailed(false);
        }
      } catch {
        if (!cancelled) setLoadFailed(true);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, search]);

  function close(next: boolean) {
    if (submitting) return;
    if (!next) {
      setSearch("");
      setSelected(null);
      setError(null);
      setDrivers(null);
    }
    onOpenChange(next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const driver = drivers?.find((d) => d.id === selected);
    if (!driver || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await assignDevice(device.id, driver.id);
      onAssigned(updated, driver);
      setSubmitting(false);
      close(false);
    } catch (err) {
      setError(errorText.message(err, t.failed));
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        overlayClassName={overlayClass}
        className={dialogClass}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <form method="post" onSubmit={handleSubmit}>
          <DialogIntro
            icon={UserRoundCheck}
            title={t.title}
            description={t.description(device.serialNumber)}
          />
          <div className="flex flex-col gap-4 px-7 pt-1 pb-7">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[17px] -translate-y-1/2 text-[#7787a4]"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t.search}
                aria-label={t.search}
                disabled={submitting}
                className="h-11 rounded-[9px] pl-10"
              />
            </div>
            <div
              role="radiogroup"
              aria-label={t.title}
              className="max-h-[300px] min-h-24 overflow-y-auto rounded-[10px] border border-border"
            >
              {loadFailed ? (
                <p className="p-4 text-[13px] text-danger-strong">
                  {t.loadFailed}
                </p>
              ) : drivers === null ? (
                <p className="flex items-center gap-2 p-4 text-[13px] text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" />
                  {t.loading}
                </p>
              ) : drivers.length === 0 ? (
                <p className="p-4 text-[13px] text-muted-foreground">
                  {t.none}
                </p>
              ) : (
                drivers.map((driver) => {
                  const current = driver.id === device.pairedUserId;
                  const otherUnit = current ? undefined : unitOf.get(driver.id);
                  const ready = ASSIGNABLE.has(driver.accountState);
                  const disabled = current || !!otherUnit || !ready;
                  const checked = selected === driver.id;
                  return (
                    <button
                      key={driver.id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      disabled={disabled || submitting}
                      onClick={() => setSelected(driver.id)}
                      className={cn(
                        "flex w-full items-center gap-3 border-b border-border px-4 py-3 text-left last:border-b-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary disabled:cursor-not-allowed",
                        checked ? "bg-[#eef3ff]" : "hover:bg-muted/50",
                        disabled && "opacity-60",
                      )}
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-bold text-primary">
                        {initials(driver)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {fullName(driver)}
                        </span>
                        <span className="block truncate text-[12px] text-muted-foreground">
                          {current
                            ? t.current
                            : otherUnit
                              ? t.hasUnit(otherUnit)
                              : !ready
                                ? t.notReady
                                : driver.email}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "grid size-5 shrink-0 place-items-center rounded-full border",
                          checked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border",
                        )}
                      >
                        {checked && <Check className="size-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <FormError message={error} />
          </div>
          <DialogFooter className="border-t border-border px-7 py-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => close(false)}
              disabled={submitting}
              className="h-11 rounded-[9px] px-6"
            >
              {t.cancel}
            </Button>
            <Button
              type="submit"
              disabled={!selected || submitting}
              className="h-11 rounded-[9px] px-6"
            >
              {submitting && <LoaderCircle className="animate-spin" />}
              {submitting ? t.submitting : t.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Buttons at the bottom of a unit's sheet. */
export function DeviceActions({
  device,
  unitOf,
  onChanged,
  onSecret,
  bare = false,
}: {
  /** Buttons only, without the section title (modal footer). */
  bare?: boolean;
  device: AdminDevice;
  unitOf: ReadonlyMap<string, string>;
  onChanged: (device: AdminDevice) => void;
  onSecret: (issued: { serialNumber: string; secret: string }) => void;
}) {
  const t = useMessages(deviceAdminMessages);
  const errorText = useErrorText();
  const toast = useToast();
  const [assignOpen, setAssignOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  if (device.status === "REVOKED") {
    return (
      <p
        className={cn(
          "text-[13px] text-muted-foreground",
          !bare && "mt-6 rounded-lg border border-border bg-muted/40 p-3",
        )}
      >
        {t.actions.revokedNote}
      </p>
    );
  }

  const driverName = device.pairedDriver
    ? fullName(device.pairedDriver)
    : device.serialNumber;

  async function attempt(work: () => Promise<void>) {
    try {
      await work();
    } catch (err) {
      toast.error(t.actions.failed, errorText.message(err));
    }
  }

  return (
    <section
      className={bare ? undefined : "mt-6"}
      aria-labelledby={bare ? undefined : "device-actions-title"}
      aria-label={bare ? t.actions.section : undefined}
    >
      {!bare && (
        <h3
          id="device-actions-title"
          className="text-[12px] font-semibold tracking-[0.1em] text-muted-foreground uppercase"
        >
          {t.actions.section}
        </h3>
      )}
      <div className={cn("flex flex-wrap gap-2", !bare && "mt-3")}>
        <Button onClick={() => setAssignOpen(true)} className="rounded-[9px]">
          <UserRoundCheck />
          {device.pairedUserId ? t.assign.change : t.assign.action}
        </Button>
        {device.pairedUserId && (
          <Button
            variant="outline"
            className="rounded-[9px]"
            onClick={() =>
              setConfirm({
                title: t.actions.unassignTitle,
                description: t.actions.unassignDescription(driverName),
                actionLabel: t.actions.unassign,
                run: () =>
                  attempt(async () => {
                    onChanged(await unassignDevice(device.id));
                    toast.success(t.actions.unassigned);
                  }),
              })
            }
          >
            <UserRoundX />
            {t.actions.unassign}
          </Button>
        )}
        <Button
          variant="outline"
          className="rounded-[9px]"
          onClick={() =>
            setConfirm({
              title: t.actions.rotateTitle,
              description: t.actions.rotateDescription,
              actionLabel: t.actions.rotate,
              run: () =>
                attempt(async () => {
                  const result = await rotateDeviceSecret(device.id);
                  onChanged(result.device);
                  onSecret({
                    serialNumber: result.device.serialNumber,
                    secret: result.secret,
                  });
                }),
            })
          }
        >
          <KeyRound />
          {t.actions.rotate}
        </Button>
        <Button
          variant="outline"
          className="rounded-[9px] border-danger/30 text-danger-strong hover:bg-danger-surface hover:text-danger-strong"
          onClick={() =>
            setConfirm({
              title: t.actions.revokeTitle,
              description: t.actions.revokeDescription,
              actionLabel: t.actions.revoke,
              destructive: true,
              confirmText: device.serialNumber,
              run: () =>
                attempt(async () => {
                  onChanged(await revokeDevice(device.id));
                  toast.success(t.actions.revoked);
                }),
            })
          }
        >
          <Ban />
          {t.actions.revoke}
        </Button>
      </div>

      <AssignDeviceDialog
        device={device}
        open={assignOpen}
        onOpenChange={setAssignOpen}
        unitOf={unitOf}
        onAssigned={(updated, driver) => {
          onChanged(updated);
          toast.success(t.assign.done(fullName(driver)));
        }}
      />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}
