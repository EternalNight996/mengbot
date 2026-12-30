import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/cn";

/** Shared text-input look for the call settings surfaces. */
export const FIELD = "w-full rounded-lg border border-hairline/60 bg-inset px-3 py-2 text-[13px] text-ink outline-none transition-colors placeholder:text-ink-tertiary focus:border-accent-border disabled:cursor-not-allowed disabled:opacity-45";

/** One rounded settings card with an optional title and a quiet hint on its right. */
export function SettingsCard({ title, hint, children, className, ...rest }: {
  title?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
} & Omit<HTMLAttributes<HTMLElement>, "title" | "className" | "children">) {
  return (
    <section {...rest} className={cn("rounded-2xl border border-hairline/50 bg-card/60 p-4 sm:p-5", className)}>
      {(title || hint) && (
        <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {title && <h3 className="text-[13.5px] font-semibold text-ink">{title}</h3>}
          {hint && <span className="text-[11.5px] leading-4 text-ink-tertiary">{hint}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A blue inline note used for "same setting as …" explanations. */
export function InfoNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-xl border border-accent-border/60 bg-accent/[0.07] px-3.5 py-2.5 text-[12px] leading-5 text-ink-secondary", className)}>
      {children}
    </div>
  );
}

/** Small rounded chip used for type / voice / status badges. */
export function Chip({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent"; className?: string }) {
  return (
    <span className={cn(
      "inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-0.5 text-[11px] leading-4",
      tone === "accent" ? "border-accent-border bg-accent/10 text-accent" : "border-hairline/60 bg-control px-2.5 text-ink-secondary",
      className,
    )}>
      {children}
    </span>
  );
}