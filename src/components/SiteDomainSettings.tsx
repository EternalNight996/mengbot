import { useState } from "react";

import { t } from "@/lib/i18n";
import {
  DEFAULT_SITE_DOMAIN,
  SITE_PRESETS,
  normalizeSiteDomain,
  probeSiteDomain,
  readSiteDomain,
  readSitePreset,
  readFailoverDomain,
  writeSiteDomain,
  clearFailover,
} from "@/lib/site-domain";

type Probe = "idle" | "probing" | "ok" | "fail";

/**
 * Settings → Experimental features: which domain the client talks to.
 *
 * The official domain ships as the default. The stand-by domain is one click
 * away for when the official one is unavailable, and a person can type their
 * own root domain. Every link the client opens follows this choice.
 */
export function SiteDomainSettings() {
  const [current, setCurrent] = useState(() => readSiteDomain());
  const [preset, setPreset] = useState(() => readSitePreset());
  const [custom, setCustom] = useState("");
  const [probe, setProbe] = useState<Probe>("idle");
  const [error, setError] = useState("");
  // A launch-time failover already happened (main.tsx probes off the critical path); say so, because addresses read
  // before the switch stay on the old domain until the page reloads.
  const [failover, setFailover] = useState(() => readFailoverDomain());

  const apply = (domain: string | null) => {
    clearFailover();
    writeSiteDomain(domain);
    setCurrent(readSiteDomain());
    setPreset(readSitePreset());
    setProbe("idle");
    setError("");
    setFailover(null);
  };

  const applyCustom = () => {
    const next = normalizeSiteDomain(custom);
    if (next === null) {
      setError(t("settings.experimental.domainInvalid"));
      return;
    }
    apply(next);
  };

  const check = async () => {
    setProbe("probing");
    setProbe((await probeSiteDomain(current)) ? "ok" : "fail");
  };

  const chip = (active: boolean) =>
    `rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
      active
        ? "border-accent bg-accent-soft text-accent"
        : "border-line text-ink-secondary hover:border-line-strong hover:text-ink"
    }`;

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="text-[14px] font-medium text-ink">{t("settings.experimental.domain")}</div>
      <div className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">
        {t("settings.experimental.domainDetail")}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {SITE_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={chip(preset === item.id)}
            onClick={() => apply(item.domain)}
          >
            {t(item.id === "official" ? "settings.experimental.domainOfficial" : "settings.experimental.domainBackup")}
          </button>
        ))}
        <span className="text-[12px] text-ink-tertiary">
          {t("settings.experimental.domainCurrent", { domain: current })}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") applyCustom();
          }}
          placeholder={t("settings.experimental.domainCustomPlaceholder")}
          aria-label={t("settings.experimental.domainCustom")}
          className="w-56 rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] text-ink placeholder:text-ink-tertiary"
        />
        <button type="button" className={chip(false)} onClick={applyCustom}>
          {t("settings.experimental.domainApply")}
        </button>
        <button type="button" className={chip(false)} onClick={() => apply(DEFAULT_SITE_DOMAIN)}>
          {t("settings.experimental.domainReset")}
        </button>
        <button type="button" className={chip(false)} disabled={probe === "probing"} onClick={() => void check()}>
          {t("settings.experimental.domainCheckNow")}
        </button>
        {probe === "probing" ? (
          <span className="text-[12px] text-ink-tertiary">{t("settings.experimental.domainProbing")}</span>
        ) : probe === "ok" ? (
          <span className="text-[12px] text-ok">{t("settings.experimental.domainProbeOk")}</span>
        ) : probe === "fail" ? (
          <span className="text-[12px] text-danger">{t("settings.experimental.domainProbeFail")}</span>
        ) : null}
      </div>
      {failover ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2 text-[12px] text-ink-secondary">
          <span>{t("settings.experimental.domainSwitched", { domain: failover })}</span>
          <button type="button" className={chip(false)} onClick={() => window.location.reload()}>
            {t("settings.experimental.domainReload")}
          </button>
        </div>
      ) : null}
      <div className="mt-2 text-[12px] leading-relaxed text-ink-tertiary">
        {t("settings.experimental.domainAutoDetail")}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[12px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
