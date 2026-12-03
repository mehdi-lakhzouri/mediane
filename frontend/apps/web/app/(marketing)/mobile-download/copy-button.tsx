"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Copies [value]; the label confirms for two seconds. */
export function CopyButton({
  value,
  label,
  copiedLabel,
}: {
  value: string;
  label: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
      className="inline-flex h-9 items-center gap-2 rounded-[9px] border border-[var(--lp-line-strong)] bg-white px-3 text-[13.5px] font-semibold text-[var(--lp-ink)] transition-colors hover:border-[var(--lp-blue-line)] hover:text-[var(--lp-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lp-blue)]"
    >
      {copied ? (
        <Check aria-hidden className="size-4 text-[var(--lp-green)]" />
      ) : (
        <Copy aria-hidden className="size-4" />
      )}
      <span aria-live="polite">{copied ? copiedLabel : label}</span>
    </button>
  );
}
