// 聚合额度卡片：设置页「AI 模型」里的入口。
// 数据由服务端代查（钥匙不出服务端），这里只画：订阅覆盖了什么、梦币还剩多少、哪些能力还没开放。
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/state/store";
import { GATEWAY_TOPUP_URL } from "../../../shared/gateway-failure";
import { t } from "@/lib/i18n";
import {
  CAPABILITY_LABEL_KEY,
  remainingCny,
  usageCountLine,
  usableCapabilities,
  type AggregateFailure,
  type AggregateUsage,
} from "@/lib/aggregate-quota";

/** 读不到时的一句话；每个失败值都有对应文案，不认识的一律给"连不上"。 */
function failureText(failure: AggregateFailure | null): string | null {
  if (!failure) return null;
  if (failure === "not_configured") return t("aggregate.notConfigured");
  if (failure === "not_our_gateway") return t("aggregate.otherGateway");
  if (failure === "unauthorized") return t("aggregate.invalidKey");
  if (failure === "unreachable") return t("aggregate.error.gateway");
  return t("aggregate.error.unknown");
}

const capsLine = (caps: string[]) => caps.join(" · ");

export function AggregateQuotaCard() {
  const bridge = typeof window !== "undefined" ? window.ogb?.mengbotAccount : undefined;
  const [usage, setUsage] = useState<AggregateUsage | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  // The live account status main publishes (connected / signed-out / reauth-required / waiting / error).
  // null means "no answer yet, or no desktop bridge": keep the server answer as before.
  const [accountStatus, setAccountStatus] = useState<string | null>(null);
  // One generation per account state: a response issued before sign-out can never paint the old balance back.
  const generation = useRef(0);
  const usageRef = useRef<AggregateUsage | null>(null);
  const seenStatus = useRef<string | undefined>(undefined);

  const load = useCallback(() => {
    const issued = generation.current;
    setUnreachable(false);
    // Promise.resolve: a stubbed api in tests may answer synchronously, and the screen must not crash on it.
    return Promise.resolve(api<AggregateUsage>("/api/aggregate/usage"))
      .then((next) => {
        if (issued !== generation.current) return;
        if (next) {
          usageRef.current = next;
          setUsage(next);
        }
      })
      .catch(() => { if (issued === generation.current) setUnreachable(true); });
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Follow the same desktop account bridge the AI page and the account card use. A manual gateway key
  // (usage.source === "manual") is its own credential and survives the MengBot account signing out.
  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    const apply = (next: { status?: string } | null | undefined) => {
      if (!alive || !next || typeof next !== "object" || typeof next.status !== "string") return;
      setAccountStatus(next.status);
    };
    let off: (() => void) | undefined;
    try { off = bridge.onState?.(apply); } catch { /* a bridge without a working subscription still gets one state() read */ }
    try { void Promise.resolve(bridge.state?.()).then(apply).catch(() => {}); } catch { /* no identity from a refusing bridge */ }
    return () => {
      alive = false;
      try { if (typeof off === "function") off(); } catch { /* already released */ }
    };
  }, [bridge]);

  // signed-out / reauth-required / waiting / error all mean the account cannot vouch for the numbers.
  // Clear at once (before the refetch answers), then ask again; connected opens a new generation and loads.
  useEffect(() => {
    if (accountStatus === null) return;
    const previous = seenStatus.current;
    seenStatus.current = accountStatus;
    if (previous === accountStatus) return;
    if (accountStatus !== "connected") {
      generation.current += 1;
      if (usageRef.current?.source !== "manual") {
        usageRef.current = null;
        setUsage(null);
        setUnreachable(false);
      }
      void load();
      return;
    }
    // First answer is "connected": the mount request already covers it. A later reconnection reloads.
    if (previous === undefined) return;
    generation.current += 1;
    void load();
  }, [accountStatus, load]);

  const accountDisconnected = accountStatus !== null && accountStatus !== "connected";
  // Synchronous gate for the render right after a status push, before the clearing effect has run:
  // only an account-sourced answer is stale then. A manual gateway key and the server's fresh
  // signed-out answer (source null, not_configured) are allowed through so their notice can show.
  const accountOwnedUsage = usage?.source === "account" || (usage?.source === undefined && usage?.configured === true);
  const shownUsage = accountDisconnected && accountOwnedUsage ? null : usage;
  const failure: AggregateFailure | null = unreachable ? "unreachable" : shownUsage?.failure ?? null;
  const notice = failureText(failure);
  const usable = shownUsage ? usableCapabilities(shownUsage) : [];
  const missing = shownUsage?.unavailable ?? [];
  const left = shownUsage?.period ? remainingCny(shownUsage.period) : null;
  // 这一行只报次数：网关的成本口径没有能力维度，`cost_cny` 恒为 null，显示成 0 就是编数字。
  const usageLine = shownUsage ? usageCountLine(shownUsage, (capability) => t((CAPABILITY_LABEL_KEY[capability] ?? "settings.vendor.capability.chat") as never)) : "";

  const title = shownUsage?.source === "account" ? t("aggregate.titleAccount")
    : shownUsage?.source === "manual" ? t("aggregate.titleManual") : t("aggregate.title");
  return (
    <section aria-label={t("aggregate.title")} className="flex flex-col gap-1.5 border-b border-hairline/40 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-ink">{title}</span>
        {(shownUsage?.gateway || shownUsage?.model) ? (
          <span className="text-[12px] text-ink-tertiary">{[shownUsage?.gateway, shownUsage?.model].filter(Boolean).join(" · ")}</span>
        ) : null}
      </div>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("aggregate.purpose")}</p>

      {notice ? <p role="alert" className="text-[12px] leading-4 text-ink-tertiary">{notice}</p> : null}

      {!notice && shownUsage ? (
        <>
          <p className="text-[12px] leading-4 text-ink-secondary">
            {shownUsage.plan ? t("aggregate.plan", { plan: shownUsage.plan }) : t("aggregate.planNone")}
          </p>
          {shownUsage.dreamcoin !== null ? (
            <p className="text-[12px] leading-4 text-ink-secondary" data-aggregate-balance>
              {t("aggregate.balance", {
                points: String(shownUsage.dreamcoin),
                cny: (() => {
                  const value = typeof shownUsage.cny === "number" ? shownUsage.cny
                    : typeof shownUsage.dreamcoin === "number" ? shownUsage.dreamcoin * 0.01 : NaN;
                  return Number.isFinite(value) ? "¥" + value.toFixed(2) : "—";
                })(),
              })}
            </p>
          ) : (
            <p className="text-[12px] leading-4 text-ink-secondary" data-aggregate-balance>{t("aggregate.balanceUnknown")}</p>
          )}
          {shownUsage.period ? (
            <p className="text-[12px] leading-4 text-ink-secondary" data-aggregate-usage>
              {[
                t("aggregate.used", { spent: "¥" + Number(shownUsage.period.usedCny ?? 0).toFixed(2) }),
                left === null ? t("aggregate.unlimited") : t("aggregate.left", { left: "¥" + left.toFixed(2) }),
                ...(shownUsage.period.resetAt ? [t("aggregate.resetAt", { date: shownUsage.period.resetAt.slice(0, 10) })] : []),
              ].join(" · ")}
            </p>
          ) : null}
          {usable.length ? (
            <p className="text-[12px] leading-4 text-ink-tertiary">{t("aggregate.covers", { list: capsLine(usable) })}</p>
          ) : null}
          {missing.length ? (
            <p className="text-[12px] leading-4 text-ink-tertiary">{t("aggregate.missing", { list: capsLine(missing) })}</p>
          ) : null}
          {usageLine ? (
            <p className="text-[12px] leading-4 text-ink-tertiary" data-aggregate-by-capability>
              {t("aggregate.usageByCapability", { list: usageLine })}
            </p>
          ) : null}
        </>
      ) : null}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg px-2 py-1 text-[12px] text-ink-secondary hover:text-ink"
        >
          {t("aggregate.refresh")}
        </button>
        <a
          href={GATEWAY_TOPUP_URL}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg px-2 py-1 text-[12px] text-accent underline-offset-2 hover:underline"
        >
          {t("aggregate.topup")}
        </a>
        <a
          href="https://pay.mengbot.com.cn/subscribe"
          target="_blank"
          rel="noreferrer"
          className="rounded-lg px-2 py-1 text-[12px] text-accent underline-offset-2 hover:underline"
        >
          {t("aggregate.subscribe")}
        </a>
      </div>
    </section>
  );
}
