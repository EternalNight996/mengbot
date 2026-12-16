import { useId, useMemo } from "react";
import { ChevronDown, Settings2 } from "lucide-react";
import { CacheKeepWarmSettings } from "../CacheKeepWarmSettings";
import { EngineAdvanced, EngineRow, HiddenEngines } from "../EnginesSettings";
import { AccountsCard, accountGroupOf, type AccountGroup } from "../EngineAccounts";
import { RefreshEngines } from "../EngineLibrary";
import { ModelSwitches } from "../ModelSwitches";
import { CustomOpenAiCompatServers, LmStudioServer } from "../OpenAiCompatServers";
import { KeyCatalogRow } from "../keys/KeysPage";
import { KEY_CATALOG } from "../keys/key-catalog";
import { MengBotAccountCard } from "../keys/MengBotAccountCard";
import { AddedEndpointCard, ApiVendorDirectory, RestrictedPlanVendors } from "./OwnApiVendorDirectory";
import { addedServers } from "@/lib/openai-compat-endpoints";
import { useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import {
  API_VENDORS, DIRECT_LOGIN_SEATS, RESTRICTED_PRESETS, instancesInLayer, isSeatSignedIn, normalizeVendorUrl,
  seatInstances, type DirectLoginSeat,
} from "@/lib/own-provider-directory";

const CUSTOM_KEY_ENTRY = KEY_CATALOG.find((entry) => entry.id === "openaiCompat");
const TOOL_KEY_ENTRY = KEY_CATALOG.find((entry) => entry.id === "opencodeProviders");

/** Renders one seat of the direct-login layer. Multiple accounts of Claude or ChatGPT stay on their shared card. */
function SeatRows({ rows }: { rows: InstanceInfo[] }) {
  const groups = new Map<AccountGroup, InstanceInfo[]>();
  for (const instance of rows) {
    const group = accountGroupOf(instance);
    if (group) groups.set(group, [...groups.get(group) ?? [], instance]);
  }
  const groupOf = (instance: InstanceInfo) => {
    const group = accountGroupOf(instance);
    return group && groups.get(group)?.[0] === instance ? group : null;
  };
  return (
    <>
      {rows.filter((instance) => !accountGroupOf(instance) || groupOf(instance)).map((instance) => {
        const group = groupOf(instance);
        if (group) {
          return (
            <AccountsCard key={`${group}-${instance.instanceId}`} group={group} accounts={groups.get(group)!}
              advanced={<><ModelSwitches instance={instance} /><EngineAdvanced instance={instance} /></>} />
          );
        }
        return <EngineRow key={instance.instanceId} instance={instance} />;
      })}
    </>
  );
}

function SeatCard({ seat, rows, signedIn }: { seat: DirectLoginSeat; rows: InstanceInfo[]; signedIn: boolean }) {
  if (rows.length === 0) {
    return (
      <div data-subscription-seat={seat.id} data-subscription-seat-state="notFound" className="rounded-2xl border border-dashed border-hairline/60 bg-card/50 p-4">
        <div className="text-[15px] font-semibold tracking-[-0.015em] text-ink">{seat.name}</div>
        <div className="mt-1 text-[12px] text-ink-secondary">{t("own.subscription.notFound")}</div>
        <p className="mt-3 text-[12px] leading-[18px] text-ink-tertiary">{t("own.subscription.notFoundHint")}</p>
      </div>
    );
  }
  return (
    <div data-subscription-seat={seat.id} data-subscription-seat-state={signedIn ? "signedIn" : "signedOut"} className="contents">
      <SeatRows rows={rows} />
    </div>
  );
}

/** Layer ②: subscriptions that sign in with the account itself, using the existing login flows unchanged. */
function SubscriptionAccountsLayer() {
  const { state } = useStore();
  const headingId = useId();
  const seats = useMemo(() => DIRECT_LOGIN_SEATS.map((seat) => {
    const rows = seatInstances(state.instances, seat);
    return { seat, rows, signedIn: isSeatSignedIn(seat, rows) };
  }), [state.instances]);
  const signedIn = seats.filter((entry) => entry.signedIn).length;
  return (
    <section id="own-subscription-accounts" data-own-layer="subscription" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-end justify-between gap-3 px-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-[14px] font-semibold tracking-tight text-ink">{t("own.subscription.title")}</h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.subscription.hint")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span data-own-subscription-count className="text-[12px] tabular-nums text-ink-secondary">{t("own.subscription.count", { signedIn: String(signedIn), total: String(DIRECT_LOGIN_SEATS.length) })}</span>
          <RefreshEngines />
        </div>
      </div>
      <div data-subscription-seats className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] items-start gap-3 px-4">
        {seats.map(({ seat, rows, signedIn: online }) => <SeatCard key={seat.id} seat={seat} rows={rows} signedIn={online} />)}
      </div>
    </section>
  );
}

/** Layer ④: everything power users configure by hand. Folded away so it never competes with the two main paths. */
function AdvancedAccessLayer() {
  const { state } = useStore();
  const headingId = useId();
  const local = useMemo(() => instancesInLayer(state.instances, "local"), [state.instances]);
  const managedUrls = useMemo(() => new Set([
    ...API_VENDORS.flatMap((vendor) => vendor.preset ? [normalizeVendorUrl(vendor.preset.url)] : []),
    ...RESTRICTED_PRESETS.map((preset) => normalizeVendorUrl(preset.url)),
  ].filter(Boolean)), []);
  // Preset vendors live in the API directory; what remains here is what the person added by hand (and LM Studio).
  const customServers = useMemo(
    () => addedServers(state.instances).filter((server) => !managedUrls.has(normalizeVendorUrl(server.url))),
    [state.instances, managedUrls],
  );
  return (
    <details id="own-advanced-access" data-own-layer="advanced" aria-labelledby={headingId} className="group mx-4 rounded-xl border border-hairline/40 bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <Settings2 size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
        <span className="min-w-0 flex-1">
          <span id={headingId} className="block text-[14px] font-medium text-ink">{t("own.advanced.title")}</span>
          <span className="mt-0.5 block text-[12px] leading-[18px] text-ink-secondary">{t("own.advanced.hint")}</span>
        </span>
        <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-ink-tertiary transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-6 border-t border-hairline/40 pb-4 pt-4">
        {local.length > 0 && (
          <section data-advanced-local className="flex flex-col gap-2.5">
            <div className="px-4">
              <div className="text-[13px] font-medium text-ink">{t("own.advanced.localTitle")}</div>
              <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.advanced.localHint")}</p>
            </div>
            <div data-advanced-engines className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] items-start gap-3 px-4">
              {local.map((instance) => <EngineRow key={instance.instanceId} instance={instance} />)}
            </div>
          </section>
        )}
        <section data-advanced-custom className="flex flex-col gap-3">
          <div className="px-4">
            <div className="text-[13px] font-medium text-ink">{t("own.advanced.customTitle")}</div>
            <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.advanced.customHint")}</p>
          </div>
          {customServers.length > 0 && (
            <div data-advanced-added-endpoints className="mx-4 flex flex-col gap-2">
              {customServers.map((server) => <AddedEndpointCard key={server.instanceId} instance={server} />)}
            </div>
          )}
          <div data-advanced-custom-form className="mx-4 rounded-xl border border-hairline/40 bg-inset/30 p-3">
            <CustomOpenAiCompatServers servers={customServers} list={false} />
          </div>
          <div data-advanced-lmstudio className="mx-4 rounded-xl border border-hairline/40 bg-inset/30 p-3">
            <div className="text-[13px] font-medium text-ink">{t("lmStudio.title")}</div>
            <div className="mt-1"><LmStudioServer heading={false} /></div>
          </div>
          {CUSTOM_KEY_ENTRY && (
            <div data-advanced-builtin-custom className="mx-4 rounded-xl border border-hairline/40 bg-inset/20 py-1">
              <div className="px-4 pt-2 text-[12px] font-medium leading-4 text-ink-secondary">{t("own.advanced.builtinCustom")}</div>
              <KeyCatalogRow entry={CUSTOM_KEY_ENTRY} />
            </div>
          )}
        </section>
        {TOOL_KEY_ENTRY && (
          <section data-advanced-tool-keys className="flex flex-col gap-2">
            <div className="px-4">
              <div className="text-[13px] font-medium text-ink">{t("own.advanced.toolKeysTitle")}</div>
              <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.advanced.toolKeysHint")}</p>
            </div>
            <div data-advanced-tool-key-rows className="mx-4 rounded-xl border border-hairline/40 bg-inset/20 py-1">
              <KeyCatalogRow entry={TOOL_KEY_ENTRY} />
            </div>
          </section>
        )}
        <RestrictedPlanVendors />
        <HiddenEngines />
      </div>
    </details>
  );
}

/** The self-configured model page, layered by how the credential is obtained: official account, subscription sign-in,
 *  API-key vendors, then manual/local connections. Every layer owns its own status and count. */
export function OwnModelProviders() {
  const headingId = useId();
  return (
    <div data-own-model-providers className="flex min-w-0 flex-col gap-6 pb-2">
      <section id="own-official-account" data-own-layer="official" aria-labelledby={headingId} className="flex flex-col gap-1.5">
        <div className="px-4">
          <h2 id={headingId} className="text-[14px] font-semibold tracking-tight text-ink">{t("own.official.title")}</h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.official.hint")}</p>
        </div>
        <MengBotAccountCard />
      </section>
      <SubscriptionAccountsLayer />
      <ApiVendorDirectory />
      <AdvancedAccessLayer />
      <CacheKeepWarmSettings />
    </div>
  );
}
