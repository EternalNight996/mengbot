// 聚合额度卡片：设置页「AI 模型」里的入口。
// 数据由服务端代查（钥匙不出服务端），这里只画：订阅覆盖了什么、梦币还剩多少、哪些能力还没开放。
import { useCallback, useEffect, useState } from "react";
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
  const [usage, setUsage] = useState<AggregateUsage | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  const load = useCallback(() => {
    setUnreachable(false);
    // Promise.resolve: a stubbed api in tests may answer synchronously, and the screen must not crash on it.
    void Promise.resolve(api<AggregateUsage>("/api/aggregate/usage"))
      .then((next) => { if (next) setUsage(next); })
      .catch(() => setUnreachable(true));
  }, []);

  useEffect(() => { load(); }, [load]);

  const failure: AggregateFailure | null = unreachable ? "unreachable" : usage?.failure ?? null;
  const notice = failureText(failure);
  const usable = usage ? usableCapabilities(usage) : [];
  const missing = usage?.unavailable ?? [];
  const left = usage?.period ? remainingCny(usage.period) : null;
  // 这一行只报次数：网关的成本口径没有能力维度，`cost_cny` 恒为 null，显示成 0 就是编数字。
  const usageLine = usage ? usageCountLine(usage, (capability) => t((CAPABILITY_LABEL_KEY[capability] ?? "settings.vendor.capability.chat") as never)) : "";

  const title = usage?.source === "account" ? t("aggregate.titleAccount")
    : usage?.source === "manual" ? t("aggregate.titleManual") : t("aggregate.title");
  return (
    <section aria-label={t("aggregate.title")} className="flex flex-col gap-1.5 border-b border-hairline/40 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-ink">{title}</span>
        {(usage?.gateway || usage?.model) ? (
          <span className="text-[12px] text-ink-tertiary">{[usage?.gateway, usage?.model].filter(Boolean).join(" · ")}</span>
        ) : null}
      </div>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("aggregate.purpose")}</p>

      {notice ? <p role="alert" className="text-[12px] leading-4 text-ink-tertiary">{notice}</p> : null}

      {!notice && usage ? (
        <>
          <p className="text-[12px] leading-4 text-ink-secondary">
            {usage.plan ? t("aggregate.plan", { plan: usage.plan }) : t("aggregate.planNone")}
          </p>
          {usage.dreamcoin !== null ? (
            <p className="text-[12px] leading-4 text-ink-secondary" data-aggregate-balance>
              {t("aggregate.balance", {
                points: String(usage.dreamcoin),
                cny: (() => {
                  const value = typeof usage.cny === "number" ? usage.cny
                    : typeof usage.dreamcoin === "number" ? usage.dreamcoin * 0.01 : NaN;
                  return Number.isFinite(value) ? "¥" + value.toFixed(2) : "—";
                })(),
              })}
            </p>
          ) : (
            <p className="text-[12px] leading-4 text-ink-secondary" data-aggregate-balance>{t("aggregate.balanceUnknown")}</p>
          )}
          {usage.period ? (
            <p className="text-[12px] leading-4 text-ink-secondary" data-aggregate-usage>
              {[
                t("aggregate.used", { spent: "¥" + Number(usage.period.usedCny ?? 0).toFixed(2) }),
                left === null ? t("aggregate.unlimited") : t("aggregate.left", { left: "¥" + left.toFixed(2) }),
                ...(usage.period.resetAt ? [t("aggregate.resetAt", { date: usage.period.resetAt.slice(0, 10) })] : []),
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
          onClick={load}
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
