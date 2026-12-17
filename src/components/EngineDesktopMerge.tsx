/**
 * The one card standing for the DeepSeek Harness subscription **and** the desktop app that runs it.
 *
 * Two records, one visual unit: the head is the subscription (its sign-in, its version), the body is the app’s own
 * panel, and the middle is the employee that runs in it. Hosting is not a switch any more: an employee *is* the link,
 * so this card only says which employee is bound and offers to make another one.
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import { Plus } from "lucide-react";

import { useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { engineReady, EngineCard } from "./EngineLibrary";
import { DshDesktopEngine } from "./EngineDesktopApp";
import { ProviderToggle } from "./ProviderToggle";
import { ClientEmployeeAvatar } from "./ClientEmployeeAvatar";
import { boundEmployees, clientDisplayName, type ClientEmployeeKind } from "../../shared/client-employee";
import { openEmployeeDialog } from "@/lib/employee-dialog";
import type { DeepSeekHarnessPair } from "@/lib/engine-merge";

/**
 * “已绑定员工: 小梦（桌面端）” and the button that makes another employee.
 *
 * The connection itself is never shown here: it lives on the employee’s own card, where its folder and the model note
 * are too. One client, one employee is the default; a second employee is another folder inside the same client.
 */
export function BoundEmployeeRow({ kind, children }: { kind: ClientEmployeeKind; children?: ReactNode }) {
  const bots = useStore().state.bots;
  const employees = useMemo(() => boundEmployees(bots, kind), [bots, kind]);
  const first = employees[0] ?? null;
  const client = clientDisplayName(kind);
  return (
    <div data-bound-employee={kind} className="mt-3 rounded-xl border border-accent/30 bg-accent/[0.05] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2.5">
          {first
            ? <ClientEmployeeAvatar kind={kind} size={32} label={first.name} />
            : <ClientEmployeeAvatar kind={kind} size={32} />}
          <span className="min-w-0">
            <span className="block text-[11px] text-ink-tertiary">{t("employee.engine.bound")}</span>
            <span className="mt-0.5 block truncate text-[13px] font-semibold text-ink">
              {employees.length > 0
                ? employees.map((employee) => t("employee.engine.boundValue", { name: employee.name })).join("、")
                : t("employee.engine.unbound")}
            </span>
          </span>
        </span>
        <button type="button" data-new-desktop-employee onClick={() => openEmployeeDialog({ kind })}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-accent-border px-2.5 py-1.5 text-[12px] font-medium text-accent hover:bg-accent/10">
          <Plus size={12} aria-hidden="true" />{t("employee.engine.new")}<span className="sr-only">{client}</span>
        </button>
      </div>
      {children}
      <p className="mt-1.5 text-[11px] leading-4 text-ink-tertiary">{t("employee.engine.hint")}</p>
    </div>
  );
}

/**
 * The merged card: one head, one employee row, and both instances’ own panels underneath, unchanged. The subscription’s
 * body arrives as children, so the settings page keeps owning what each engine’s body is while this file draws one card.
 */
export function MergedDeepSeekCard({ pair, instances, bare = false, children }: {
  pair: DeepSeekHarnessPair;
  instances: readonly InstanceInfo[];
  bare?: boolean;
  /** The subscription instance’s own panel: sign-in, setup, model switches, advanced. */
  children?: ReactNode;
}) {
  const { subscription, desktop } = pair;
  const ready = engineReady(subscription) || engineReady(desktop);
  const version = subscription.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0]
    ?? desktop.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const bots = useStore().state.bots;
  const employees = useMemo(() => boundEmployees(bots, "dshDesktop"), [bots]);
  return (
    <EngineCard instance={subscription} bare={bare} switchHint={t("engines.merged.switchHint")} summary={{
      title: subscription.displayName,
      subtitle: version ? t("engines.merged.subtitle", { version }) : t("engines.merged.subtitleNoVersion"),
      ready,
      status: ready ? t("onboarding.engines.ready") : t("onboarding.engines.needsSetup"),
      action: employees.length > 0
        ? employees.map((employee) => t("employee.engine.boundValue", { name: employee.name })).join("、")
        : t("employee.engine.unbound"),
    }}>
      <p data-desktop-merge-note className="text-[12px] leading-relaxed text-ink-secondary">
        <span className="font-medium text-ink">{t("engines.merged.sameThing")}</span> {t("engines.merged.sameThingHint")}
      </p>
      <BoundEmployeeRow kind="dshDesktop" />
      <div data-desktop-merge-subscription className="mt-3 border-t border-hairline/40 pt-3">
        {children}
      </div>
      <div data-desktop-merge-client className="mt-3 rounded-xl border border-hairline/40 bg-control/30 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-ink">{t("engines.merged.desktopTitle")}</span>
            <span className="mt-0.5 block text-[11px] leading-4 text-ink-tertiary">{t("engines.merged.desktopHint")}</span>
          </span>
          <ProviderToggle instance={desktop} title={desktop.displayName} />
        </div>
        <DshDesktopEngine instance={desktop} instances={instances} />
      </div>
    </EngineCard>
  );
}
