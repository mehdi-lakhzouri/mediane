"use client";

import { Badge } from "@repo/ui/components/ui/badge";
import { useMessages } from "../../../lib/i18n/locale-provider";
import { healthMessages } from "./health-screen.messages";
import type { DetectorState } from "./health-status";

/** Coverage or detector state as a small coloured badge. */
export function StatusBadge({ state }: { state: DetectorState }) {
  const t = useMessages(healthMessages);
  const labels = {
    READY: t.ready,
    WARMING_UP: t.warming,
    DEGRADED: t.degraded,
    ERROR: t.failed,
    UNAVAILABLE: t.unavailable,
  };
  return (
    <Badge
      variant={
        state === "READY"
          ? "success"
          : state === "ERROR"
            ? "danger"
            : state === "UNAVAILABLE"
              ? "outline"
              : "warning"
      }
      className="gap-1.5 text-[11px]"
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-current"
      />
      {labels[state]}
    </Badge>
  );
}
