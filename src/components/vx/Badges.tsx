import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import { FRESHNESS_LABEL, type Freshness } from "@/lib/intel/types";
import { PROVENANCE_LABEL, type Provenance } from "@/lib/market/types";
import { cn } from "@/lib/utils";

const tag = cva("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider", {
  variants: {
    tone: {
      bull: "bg-bull/12 text-bull",
      bear: "bg-bear/12 text-bear",
      warn: "bg-warning/12 text-warning",
      info: "bg-info/12 text-info",
      muted: "bg-muted text-muted-foreground",
    },
  },
  defaultVariants: { tone: "muted" },
});

export function Tag({ tone, children, className, dot }: VariantProps<typeof tag> & { children: ReactNode; className?: string | undefined; dot?: boolean | undefined }) {
  return (
    <span className={cn(tag({ tone }), className)}>
      {dot && <span className="size-1.5 animate-pulse-dot rounded-full bg-current" />}
      {children}
    </span>
  );
}

const PROV_TONE: Record<Provenance, "warn" | "info" | "bull" | "muted"> = {
  simulated: "warn",
  sample: "warn",
  historical: "info",
  live: "bull",
};

export function ProvenanceBadge({ provenance }: { provenance: Provenance }) {
  return (
    <Tag tone={PROV_TONE[provenance]} dot={provenance === "live"}>
      {PROVENANCE_LABEL[provenance]}
    </Tag>
  );
}

export const toneText = {
  bull: "text-bull",
  bear: "text-bear",
  warn: "text-warning",
  muted: "text-muted-foreground",
} as const;

const FRESH_TONE: Record<Freshness, "bull" | "warn" | "bear" | "muted"> = {
  fresh: "bull",
  delayed: "warn",
  stale: "bear",
  unavailable: "muted",
};

/** Retrieval freshness — separate from provenance: live data can still be stale. */
export function FreshnessBadge({ freshness, className }: { freshness: Freshness; className?: string | undefined }) {
  return (
    <Tag tone={FRESH_TONE[freshness]} className={className}>
      {FRESHNESS_LABEL[freshness]}
    </Tag>
  );
}
