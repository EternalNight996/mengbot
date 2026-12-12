import { useEffect, useMemo, useState } from "react";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import { Card } from "./SettingsPrimitives";
import { Select } from "./Select";

/** One vendor, one key, every capability it has: pick a vendor here and this fills the address and model each part of
 * the app calls. Only the capabilities this version can fill are written; the rest are listed with the reason, so a key
 * never looks like it turned speech or transcription on.
 *
 * One capability at a time may come from another vendor: pictures from an aggregator and live calls straight from MOSS
 * is a real setup, and it should not need two screens or a second pass through the same wizard. */
interface CapabilityRow {
  capability: string;
  status: "wired" | "not-wired";
  reason?: string;
  baseUrl: string;
  model: string;
  note?: string;
  /** What one charge buys, when the vendor prices per unit (our gateway: dreamcoin per picture). */
  price?: { unit: string; points: number; cny?: number; chargedOn?: string; source?: string };
  /** The same capability at more than one price point, cheapest first; `model` above is the default one. */
  tiers?: ReadonlyArray<{ id: string; label: string; model: string; points: number; cny?: number }>;
}

interface VendorRow {
  id: string;
  name: string;
  keyUrl: string;
  docsUrl: string;
  capabilities: CapabilityRow[];
}

/** Capability ids are the vendor table's; the words for them are ours, so the lookup stays typed. */
const CAPABILITY_LABEL: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  chat: "settings.vendor.capability.chat",
  image: "settings.vendor.capability.image",
  video: "settings.vendor.capability.video",
  tts: "settings.vendor.capability.tts",
  asr: "settings.vendor.capability.asr",
  realtime: "settings.vendor.capability.realtime",
  decision: "settings.vendor.capability.decision",
};

/** Our own gateway is the one vendor that asks for nothing but a subscription or a balance, so it opens first. */
const OWN_GATEWAY = "mengbot";

const FIELD = "h-8 w-full min-w-0 rounded-lg border border-hairline/60 bg-inset px-3 text-[13px] leading-8 text-ink placeholder:text-ink-tertiary focus:outline-none focus:ring-1 focus:ring-accent";

export function VendorBundleSettings({ capabilities }: { capabilities?: readonly string[] } = {}) {
  const { dispatch } = useStore();
  const [vendors, setVendors] = useState<VendorRow[]>([]);
  const [vendor, setVendor] = useState("");
  const [key, setKey] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  // Price tiers the person picked: { image: "quality" }. Empty means every capability keeps the vendor's default model.
  const [tiers, setTiers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const wanted = capabilities ? new Set(capabilities) : null;
    void Promise.resolve(api<{ vendors: VendorRow[] }>("/api/vendor-bundles"))
      .then((body) => {
        if (!live || !body) return;
        const all = body.vendors ?? [];
        const kept = wanted ? all.filter((row) => row.capabilities.some((entry) => wanted.has(entry.capability))) : all;
        setVendors(kept);
        setVendor((current) => current || kept.find((row) => row.id === OWN_GATEWAY)?.id || kept[0]?.id || "");
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [capabilities]);

  const wanted = capabilities ? new Set(capabilities) : null;
  const chosen = vendors.find((entry) => entry.id === vendor);
  const shown = chosen?.capabilities.filter((entry) => !wanted || wanted.has(entry.capability)) ?? [];
  const wired = shown.filter((entry) => entry.status === "wired");
  const unwired = shown.filter((entry) => entry.status === "not-wired");

  /** Every vendor that can fill a capability, so the override list only offers choices that actually work. */
  const candidatesFor = useMemo(() => (capability: string) => vendors
    .filter((row) => row.capabilities.some((entry) => entry.capability === capability && entry.status === "wired"))
    .map((row) => ({ id: row.id, name: row.name })), [vendors]);

  const apply = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    const typed = key.trim();
    setKey("");
    try {
      // The plan is the server's: it decides which capabilities this version can fill and which vault slots hold the keys.
      const planned = await api<{ patch: Record<string, unknown>; slots: Array<{ slot: string; capability: string; vendor?: string; tier?: string }> }>(
        "/api/vendor-bundles/plan",
        { method: "POST", body: JSON.stringify({ vendor: chosen.id, overrides, ...(Object.keys(tiers).length ? { tiers } : {}) }) },
      );
      const config = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify(planned.patch) });
      dispatch({ type: "configStatus", config });
      if (typed && window.ogb?.setCredential) {
        let latest = config;
        for (const slot of planned.slots) latest = await window.ogb.setCredential(slot.slot as never, typed);
        dispatch({ type: "configStatus", config: latest });
      }
      const nameOf = (id?: string) => vendors.find((row) => row.id === id)?.name ?? id ?? "";
      const tierOf = (capability: string, id?: string) => {
        const entry = chosen.capabilities.find((row) => row.capability === capability);
        return id ? entry?.tiers?.find((tier) => tier.id === id)?.label ?? id : "";
      };
      setSaved(planned.slots
        .map((slot) => {
          const part = slot.vendor && slot.vendor !== chosen.id ? `${slot.capability} ← ${nameOf(slot.vendor)}` : slot.capability;
          const tier = tierOf(slot.capability, slot.tier);
          return tier ? `${part}（${tier}）` : part;
        })
        .join(", "));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.vendor.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t("settings.vendor.title")} subtitle={t("settings.vendor.intro")}>
      <div data-vendor-bundle className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("settings.vendor.vendor")}
          <Select
            data-vendor-select
            variant="field" size="md" className="w-full"
            value={vendor}
            onChange={(event) => { setSaved(null); setError(null); setVendor(event.target.value); setOverrides({}); setTiers({}); }}
          >
            {vendors.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("settings.vendor.key")}
          <input
            data-vendor-key
            type="password"
            value={key}
            placeholder={t("settings.vendor.keyPlaceholder")}
            onChange={(event) => { setSaved(null); setError(null); setKey(event.target.value); }}
            autoComplete="off"
            spellCheck={false}
            className={FIELD}
          />
        </label>
        {chosen ? (
          <div className="flex flex-col gap-2 rounded-lg bg-inset p-3">
            {shown.map((entry) => {
              const candidates = candidatesFor(entry.capability);
              const override = overrides[entry.capability] ?? "";
              const fromName = override ? vendors.find((row) => row.id === override)?.name ?? override : "";
              return (
                <div key={entry.capability} data-vendor-capability={entry.capability} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-3 text-[12px] leading-5">
                    <span className="font-medium text-ink">{t(CAPABILITY_LABEL[entry.capability] ?? "settings.vendor.capability.chat")}</span>
                    <span className={entry.status === "wired" ? "text-ink-secondary" : "text-ink-tertiary"}>
                      {entry.status === "wired" ? entry.model : entry.reason}
                    </span>
                  </div>
                  {entry.status === "wired" && entry.price ? (
                    <span data-vendor-price={entry.capability} className="text-[11px] leading-4 text-ink-tertiary">
                      {t("aggregate.balance", { points: entry.price.points, cny: entry.price.cny == null ? "" : `¥${entry.price.cny}` })}
                    </span>
                  ) : null}
                  {entry.status === "wired" && entry.tiers && entry.tiers.length > 1 ? (
                    <label className="flex items-center gap-2 text-[11px] leading-4 text-ink-tertiary">
                      <Select
                        data-vendor-tier={entry.capability}
                        variant="quiet" size="sm"
                        value={tiers[entry.capability] ?? entry.tiers.find((tier) => tier.model === entry.model)?.id ?? entry.tiers[0]!.id}
                        onChange={(event) => {
                          setSaved(null);
                          setError(null);
                          const next = event.target.value;
                          setTiers((current) => ({ ...current, [entry.capability]: next }));
                        }}
                      >
                        {entry.tiers.map((tier) => (
                          <option key={tier.id} value={tier.id}>
                            {tier.label} · {t("aggregate.balance", { points: tier.points, cny: tier.cny == null ? "" : `¥${tier.cny}` })}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ) : null}
                  {candidates.length > 1 ? (
                    <label className="flex items-center gap-2 text-[11px] leading-4 text-ink-tertiary">
                      <span>{t("settings.vendor.override")}</span>
                      <Select
                        data-vendor-override={entry.capability}
                        variant="quiet" size="sm"
                        value={override}
                        onChange={(event) => {
                          setSaved(null);
                          setError(null);
                          const next = event.target.value;
                          setOverrides((current) => {
                            const copy = { ...current };
                            if (!next || next === chosen.id) delete copy[entry.capability];
                            else copy[entry.capability] = next;
                            return copy;
                          });
                        }}
                      >
                        <option value="">{t("settings.vendor.overrideFollow", { name: chosen.name })}</option>
                        {candidates.filter((candidate) => candidate.id !== chosen.id).map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                        ))}
                      </Select>
                      {fromName ? <span data-vendor-override-from>{fromName}</span> : null}
                    </label>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-vendor-apply
            disabled={busy || !chosen || wired.length === 0}
            onClick={() => void apply()}
            className="h-8 rounded-lg bg-accent px-3 text-[13px] font-medium text-white disabled:cursor-wait disabled:opacity-50"
          >
            {busy ? t("settings.vendor.applying") : t("settings.vendor.apply", { count: wired.length })}
          </button>
          {chosen ? (
            <a href={chosen.keyUrl} target="_blank" rel="noreferrer" className="text-[12px] text-accent underline-offset-2 hover:underline">
              {t("settings.vendor.getKey")}
            </a>
          ) : null}
        </div>
        <p className="text-[12px] leading-relaxed text-ink-secondary">
          {t("settings.vendor.notWired", { count: unwired.length })}
        </p>
        {saved ? <p data-vendor-saved className="text-[12px] leading-4 text-ink-secondary">{t("settings.vendor.saved", { list: saved })}</p> : null}
        {error ? <p role="alert" className="text-[12px] leading-4 text-danger">{error}</p> : null}
      </div>
    </Card>
  );
}
