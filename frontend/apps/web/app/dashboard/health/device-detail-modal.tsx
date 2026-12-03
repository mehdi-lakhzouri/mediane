"use client";

import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Brain,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Cpu,
  HeartPulse,
  Inbox,
  Link2,
  Server,
  Settings2,
  ShieldCheck,
  Trash2,
  UserRound,
  Wifi,
} from "lucide-react";
import { Button } from "@repo/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@repo/ui/components/ui/dialog";
import { cn } from "@repo/ui/lib/utils";
import type { AdminDevice } from "../../../lib/api/admin-devices";
import { useFormatters, useMessages } from "../../../lib/i18n/locale-provider";
import { fullName, initials } from "../../components/dashboard/users/format";
import { DeviceActions, SetupBadge, SetupSteps } from "./device-admin";
import { deviceAdminMessages } from "./device-admin.messages";
import { healthMessages } from "./health-screen.messages";
import {
  DETECTORS,
  type DetectorState,
  type deviceHealth,
} from "./health-status";
import { StatusBadge } from "./status-badge";

const DETECTOR_ICONS = {
  cardiac: HeartPulse,
  seizure: Activity,
  stroke: Brain,
} as const;

const DETECTOR_TONE: Record<DetectorState, string> = {
  READY: "border-success/25 bg-success-surface/60 text-success-strong",
  WARMING_UP: "border-warning/25 bg-warning-surface/60 text-warning-strong",
  DEGRADED: "border-warning/25 bg-warning-surface/60 text-warning-strong",
  ERROR: "border-danger/25 bg-danger-surface/60 text-danger-strong",
  UNAVAILABLE: "border-[#dce4f0] bg-[#f6f8fc] text-[#7a89a8]",
};

/** One titled card of the modal. */
function Panel({
  icon: Icon,
  title,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[14px] border border-[#dce4f0] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.03)]",
        className,
      )}
    >
      <h3 className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.08em] text-[#5b6b8f] uppercase">
        <Icon className="size-4 text-[#2947e8]" strokeWidth={2} />
        {title}
      </h3>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Label above value, for the compact two-column layout. */
function Fact({
  icon: Icon,
  label,
  children,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-3">
      <Icon
        className="mt-0.5 size-[18px] shrink-0 text-[#8a98b8]"
        strokeWidth={1.9}
      />
      <div className="min-w-0">
        <p className="text-[12px] text-[#6b7a9c]">{label}</p>
        <div className="mt-0.5 text-[14px] font-medium break-words text-[#172554]">
          {children}
        </div>
        {hint && (
          <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

function CopyText({ text, label }: { text: string; label: string }) {
  const admin = useMessages(deviceAdminMessages);
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      aria-label={`${admin.secret.copy} ${label}`}
      className="grid size-7 place-items-center rounded-md text-[#7a89a8] transition hover:bg-[#eef3ff] hover:text-[#2947e8] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {copied ? (
        <Check className="size-3.5 text-success" />
      ) : (
        <Copy className="size-3.5" />
      )}
    </button>
  );
}

/**
 * Everything about one cabin unit, centred: identity and live state in the
 * header, assignment and setup on the left, monitoring and configuration on
 * the right, and the administrator's actions in a footer that stays visible.
 */
export function DeviceDetailModal({
  device: current,
  health,
  online,
  stale,
  safeDate,
  unitOf,
  onClose,
  onChanged,
  onSecret,
  onDelete,
}: {
  device: AdminDevice | null;
  health: ReturnType<typeof deviceHealth> | null;
  online: boolean;
  stale: boolean;
  safeDate: (date: string | null | undefined) => string;
  unitOf: ReadonlyMap<string, string>;
  onClose: () => void;
  onChanged: (device: AdminDevice) => void;
  onSecret: (issued: { serialNumber: string; secret: string }) => void;
  onDelete: (device: AdminDevice) => void;
}) {
  const t = useMessages(healthMessages);
  const admin = useMessages(deviceAdminMessages);
  const format = useFormatters();
  // Keeps the last unit on screen while the dialog animates out.
  const [shown, setShown] = useState({ device: current, health });
  if (
    current &&
    health &&
    (current !== shown.device || health !== shown.health)
  ) {
    setShown({ device: current, health });
  }
  const device = current ?? shown.device;
  const state = health ?? shown.health;

  const revoked = device?.status === "REVOKED";
  const live = !stale && !revoked && online;

  return (
    <Dialog
      open={!!current}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        overlayClassName="bg-[#101828]/35 backdrop-blur-[8px] backdrop-saturate-75"
        closeClassName="top-5 right-5 z-20 text-[#39507f] hover:bg-[#eef3ff]"
        className="flex max-h-[calc(100dvh-2rem)] max-w-[980px] flex-col rounded-[20px] border-[#dce3ee] bg-[#f6f8fc] shadow-[0_30px_90px_rgba(16,24,40,.28)]"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {device && state && (
          <>
            <header className="relative shrink-0 overflow-hidden border-b border-[#e3e9f3] bg-white px-7 pt-7 pb-6 pr-16">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-[radial-gradient(circle,rgba(41,71,232,.10),transparent_65%)]"
              />
              <div className="relative flex items-start gap-5">
                <span
                  className={cn(
                    "grid size-16 shrink-0 place-items-center rounded-[18px]",
                    revoked
                      ? "bg-danger-surface text-danger"
                      : "bg-[linear-gradient(140deg,#e7edff,#d6e0ff)] text-[#2441d5]",
                  )}
                >
                  <Cpu className="size-8" strokeWidth={1.7} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold tracking-[0.08em] text-[#5b6b8f] uppercase">
                    {t.details}
                  </p>
                  <DialogTitle className="mt-1 text-[26px] leading-8 tracking-[-0.035em] [overflow-wrap:anywhere]">
                    {device.label}
                  </DialogTitle>
                  <div className="mt-1 flex items-center gap-1 font-mono text-[13px] text-[#536489]">
                    <span className="[overflow-wrap:anywhere]">
                      {device.serialNumber}
                    </span>
                    <CopyText text={device.serialNumber} label={t.device} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!revoked && <SetupBadge setup={device.setup} />}
                    <StatusBadge state={state.state} />
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                        live
                          ? "bg-success-surface text-success-strong"
                          : "bg-[#eef1f6] text-[#5b6b8f]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 rounded-full",
                          live ? "animate-pulse bg-success" : "bg-[#9aa6bf]",
                        )}
                      />
                      {stale
                        ? t.unknown
                        : revoked
                          ? t.revokedLabel
                          : online
                            ? t.onlineLabel
                            : t.offlineLabel}
                      {device.lastSeenAt &&
                        Number.isFinite(Date.parse(device.lastSeenAt)) && (
                          <span className="text-current/70">
                            · {format.ago(device.lastSeenAt)}
                          </span>
                        )}
                    </span>
                  </div>
                  <DialogDescription className="sr-only">
                    {t.detailHint}
                  </DialogDescription>
                </div>
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
              {stale && (
                <p
                  role="status"
                  className="mb-4 rounded-lg bg-warning-surface p-3 text-xs text-warning-strong"
                >
                  {t.error}
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-[minmax(0,.92fr)_minmax(0,1.08fr)]">
                <div className="flex min-w-0 flex-col gap-4">
                  <Panel icon={UserRound} title={t.assignment}>
                    {device.pairedDriver ? (
                      <div className="flex items-center gap-3">
                        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#e9efff] text-[13px] font-bold text-[#2441d5]">
                          {initials(device.pairedDriver)}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">
                            {fullName(device.pairedDriver)}
                          </p>
                          <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">
                            {device.pairedDriver.email}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="flex items-center gap-2 text-[14px] text-muted-foreground">
                        <UserRound className="size-4" />
                        {device.pairedUserId ? t.unknown : t.unpaired}
                      </p>
                    )}
                    <div className="mt-4 border-t border-[#e8edf5] pt-4">
                      <Fact icon={Link2} label={t.pairedAt}>
                        {safeDate(device.pairedAt)}
                      </Fact>
                    </div>
                  </Panel>

                  {!revoked && (
                    <Panel icon={Wifi} title={admin.setup.section}>
                      <SetupSteps setup={device.setup} />
                      <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
                        {admin.setup.hints[device.setup]}
                      </p>
                      <div className="mt-4 border-t border-[#e8edf5] pt-4">
                        <Fact icon={Wifi} label={admin.setup.connectedAt}>
                          {safeDate(device.connectedAt)}
                        </Fact>
                      </div>
                    </Panel>
                  )}
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                  <Panel icon={ShieldCheck} title={t.connection}>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge state={state.state} />
                      <span className="text-[13px] text-muted-foreground">
                        {t.reasons[state.reason]}
                      </span>
                    </div>
                    <ul className="mt-4 grid grid-cols-3 gap-2.5">
                      {DETECTORS.map((key) => {
                        const Icon = DETECTOR_ICONS[key];
                        const detector = state.detectors[key];
                        return (
                          <li
                            key={key}
                            className={cn(
                              "flex min-w-0 flex-col items-start gap-2 rounded-[12px] border px-3 py-3",
                              DETECTOR_TONE[detector],
                            )}
                          >
                            <Icon className="size-5" strokeWidth={1.9} />
                            <span className="text-[13px] font-semibold text-[#172554]">
                              {t[key]}
                            </span>
                            <StatusBadge state={detector} />
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-4 grid gap-4 border-t border-[#e8edf5] pt-4 sm:grid-cols-2">
                      <Fact icon={Clock3} label={t.lastSeen}>
                        {safeDate(device.lastSeenAt)}
                      </Fact>
                      <Fact icon={Inbox} label={t.queue} hint={t.queueHelp}>
                        {state.queue === null
                          ? "—"
                          : format.number(state.queue)}
                      </Fact>
                    </div>
                  </Panel>

                  <Panel icon={Settings2} title={t.configuration}>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Fact icon={Cpu} label={t.firmware}>
                        {device.firmwareVersion || t.unknown}
                      </Fact>
                      <Fact icon={Server} label={t.runtime}>
                        {device.runtimeHealth?.runtimeVersion || t.unknown}
                      </Fact>
                      <Fact icon={CalendarDays} label={t.createdAt}>
                        {safeDate(device.createdAt)}
                      </Fact>
                      <Fact icon={Link2} label={t.association}>
                        <span className="flex items-center gap-1">
                          <span className="font-mono text-[11px] break-all">
                            {device.associationId || t.unknown}
                          </span>
                          {device.associationId && (
                            <CopyText
                              text={device.associationId}
                              label={t.association}
                            />
                          )}
                        </span>
                      </Fact>
                    </div>
                  </Panel>
                </div>
              </div>
            </div>

            <footer className="flex shrink-0 flex-col gap-3 border-t border-[#e3e9f3] bg-white px-7 py-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <DeviceActions
                  bare
                  device={device}
                  unitOf={unitOf}
                  onChanged={onChanged}
                  onSecret={onSecret}
                />
              </div>
              <div className="flex flex-col items-start gap-1 sm:items-end">
                <Button
                  variant="outline"
                  disabled={!!device.pairedUserId}
                  onClick={() => onDelete(device)}
                  className="rounded-[9px] border-danger/30 text-danger-strong hover:bg-danger-surface hover:text-danger-strong"
                >
                  <Trash2 />
                  {admin.actions.delete}
                </Button>
                {device.pairedUserId && (
                  <p className="text-[11px] text-muted-foreground">
                    {admin.actions.deleteBlocked}
                  </p>
                )}
              </div>
            </footer>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
