/**
 * An employee’s face when a desktop client runs it: that client’s own mark, with a small “run by this app” badge in
 * the corner. A MengBot employee keeps the night-watch mascot — this file is only ever reached for a client employee.
 */
import { MonitorSmartphone } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { clientDisplayName, type ClientEmployeeKind } from "../../shared/client-employee";
import { CodexMark, DeepSeekMark } from "./ProviderIcons";

/** The client’s official icon, taken from the same set the AI settings draw its rows with. */
export function ClientEmployeeMark({ kind, size = 16, className }: { kind: ClientEmployeeKind; size?: number; className?: string }) {
  return kind === "codexDesktop"
    ? <CodexMark size={size} className={className} />
    : <DeepSeekMark size={size} className={className} />;
}

/**
 * The avatar itself: the client mark on its own plate, with the badge that says who executes. `size` is the whole
 * square, so it drops into any avatar slot (sidebar row, panel hero, picker) exactly where a mascot would.
 */
export function ClientEmployeeAvatar({ kind, size = 44, label, className }: {
  kind: ClientEmployeeKind;
  size?: number;
  /** The person-facing name, used as the title and as the accessible label. */
  label?: string;
  className?: string;
}) {
  const client = clientDisplayName(kind);
  const badge = Math.max(9, Math.round(size * 0.34));
  return (
    <span
      data-client-employee-avatar={kind}
      role="img"
      aria-label={label ? `${label} — ${t("employee.runsInShort", { name: client })}` : t("employee.runsInShort", { name: client })}
      title={t("employee.runsIn", { name: client })}
      className={cn("relative grid shrink-0 place-items-center overflow-hidden bg-raised ring-1 ring-hairline/60", className)}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}
    >
      <ClientEmployeeMark kind={kind} size={Math.round(size * 0.56)} />
      <span
        data-client-employee-badge=""
        aria-hidden="true"
        className="absolute bottom-0 right-0 grid place-items-center rounded-tl-[5px] bg-app/95 text-ink-tertiary"
        style={{ width: badge, height: badge }}
      >
        <MonitorSmartphone size={Math.max(6, Math.round(badge * 0.62))} />
      </span>
    </span>
  );
}

/** The sentence a card or row shows for a client employee: who runs it. */
export function ClientEmployeeByline({ kind, className }: { kind: ClientEmployeeKind; className?: string }) {
  return (
    <span data-employee-byline className={cn("text-[11px] leading-4 text-ink-tertiary", className)}>
      {t("employee.byline", { name: clientDisplayName(kind) })}
    </span>
  );
}
