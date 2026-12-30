import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { useStore, type ConfigStatus } from "@/state/store";
import { cn } from "@/lib/cn";
import { scrollParent, scrollWithin } from "@/lib/scroll-within";
import { t } from "@/lib/i18n";
import { Select } from "../Select";
import { BoatOfferPanel } from "../BoatOffer";
import { LiveProviderSettings } from "../LiveProviderSettings";
import { VendorBundleSettings } from "../VendorBundleSettings";
import { BuiltInReplyWait, LmStudioServer } from "../OpenAiCompatServers";
import { AggregateQuotaCard } from "./AggregateQuotaCard";
import { MengBotAccountCard } from "./MengBotAccountCard";
import { KEY_CATALOG, KEY_GROUPS, KEY_SECTIONS, keyMatches, savedState, type KeyEntry, type KeyGroupId, type KeyId, type KeySectionId } from "./key-catalog";
import { finishKeyFocus, useKeyFocus, type KeyFocusRequest } from "./key-focus";
import { AnthropicEveryClaudeBot, OpenAiCompatUrl, OpenCodeProviderKeys, VpsConnection } from "./KeyPanels";
import { DecisionModelSettings } from "../DecisionModelSettings";
import { CloudAddressPanel } from "./DomesticPanels";
import { KEY_ROW, KeyRow, MaskedKey, RowHeading, type KeyStatus } from "./KeyRow";

const CARD = "rounded-xl bg-card in-data-[settings-look=simple]:rounded-[12px] in-data-[settings-look=simple]:border-[0.5px] in-data-[settings-look=simple]:border-(--settings-edge) in-data-[settings-look=simple]:bg-menu";
const HIGHLIGHT_MS = 1600;

// Picture connections live in Settings > AI (ImageModelSettings): the rows here point at that screen, so a vendor's
// address, model and key are configured once, where models are.
const PANELS: Partial<Record<KeyId, () => ReactNode>> = {
  // Judgement and extraction lives here, beside the keys it uses, instead of a second screen in Settings.
  deciderHelper: () => <DecisionModelSettings />,
  mengbotCloud: () => <CloudAddressPanel />,
  mengbotProtocol: () => <CloudAddressPanel protocol />,
  opencodeProviders: () => <OpenCodeProviderKeys />,
  lmStudio: () => <LmStudioServer heading={false} />,
  vps: () => <VpsConnection />,
};

const EXTRAS: Partial<Record<KeyId, () => ReactNode>> = {
  anthropic: () => <AnthropicEveryClaudeBot />,
  openaiCompat: () => <><OpenAiCompatUrl /><BuiltInReplyWait /></>,
  box: () => <BoatOfferPanel />,
  // The China-hosted row is where the provider is chosen: its own key, address and model live in this same panel.
  liveDomestic: () => <LiveProviderSettings />,
};

function connected(entry: KeyEntry, config: ConfigStatus | null | undefined): boolean {
  if (entry.kind === "uses") return false;
  const saved = savedState(entry, config);
  return saved.configured || saved.included === true;
}

function PanelRow({ entry }: { entry: KeyEntry }) {
  const { state } = useStore();
  const titleId = useId();
  const saved = savedState(entry, state.config);
  const status: KeyStatus = saved.configured ? { tone: "ok", text: t("keys.connected") } : null;
  return (
    <div data-key-row={entry.id} role="group" aria-labelledby={titleId} className={KEY_ROW}>
      <RowHeading entry={entry} status={status} titleId={titleId} />
      <div className="flex flex-col gap-2 pl-8">{PANELS[entry.id]?.()}</div>
    </div>
  );
}

function ElsewhereRow({ entry }: { entry: KeyEntry }) {
  const { state, dispatch } = useStore();
  const titleId = useId();
  const opens = entry.opens;
  const saved = savedState(entry, state.config);
  const status: KeyStatus = saved.configured ? { tone: "ok", text: t("keys.connected") } : null;
  return (
    <div data-key-row={entry.id} role="group" aria-labelledby={titleId} className={KEY_ROW}>
      <RowHeading entry={entry} status={status} titleId={titleId} />
      <div className="flex flex-col gap-2 pl-8">
        {saved.configured && <div className="flex"><MaskedKey saved={saved} label={t(entry.labelKey)} keyId={entry.id} /></div>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {entry.whereKey && <span className="min-w-0 flex-1 text-[12px] leading-4 text-ink-secondary">{t(entry.whereKey)}</span>}
          {opens && (
            <button type="button" data-key-open className="ui-button shrink-0" onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: opens })}>
              {t("keys.row.open")}
            </button>
          )}
          {entry.plugins && (
            <button type="button" data-key-open-plugins className="ui-button shrink-0" onClick={() => dispatch({ type: "togglePlugins", open: true, surface: entry.plugins })}>
              {t("keys.row.open")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function KeyCatalogRow({ entry }: { entry: KeyEntry }) {
  // A row that uses another service's key still owns its own settings: the China-hosted row picks the provider here.
  if (entry.kind === "uses" && entry.uses) return <KeyRow id={entry.uses} row={entry.id}>{EXTRAS[entry.id]?.()}</KeyRow>;
  if (entry.kind === "panel") return <PanelRow entry={entry} />;
  if (entry.kind === "elsewhere") return <ElsewhereRow entry={entry} />;
  return <KeyRow id={entry.id}>{EXTRAS[entry.id]?.()}</KeyRow>;
}

function KeySection({
  id, rows, open, onToggle, categories, category, onCategory, searching, extra,
}: {
  id: KeySectionId;
  rows: KeyEntry[];
  open: boolean;
  onToggle: () => void;
  /** A long section configured one kind at a time: the dropdown picks the kind. */
  categories?: readonly KeyGroupId[];
  category?: KeyGroupId;
  onCategory?: (group: KeyGroupId) => void;
  /** A search shows every kind at once, whatever the dropdown says. */
  searching?: boolean;
  /** A section's own panel above its rows (Voice: the vendor bundle). */
  extra?: ReactNode;
}) {
  const { state } = useStore();
  const section = KEY_SECTIONS.find((candidate) => candidate.id === id)!;
  const headId = useId();
  const bodyId = useId();
  const count = rows.filter((entry) => connected(entry, state.config)).length;
  const chosen = categories ? (category ?? categories[0]) : undefined;
  const counts = categories?.map((group) => rows.filter((entry) => entry.group === group && connected(entry, state.config)).length) ?? [];
  const shown = categories && chosen && !searching ? rows.filter((entry) => entry.group === chosen) : rows;
  // Rows that lead the section sit side by side on a wide window.
  const topRows = shown.filter((entry) => entry.top);
  // Then the rest, under their group's heading; a section without groups is one run.
  const groups: Array<{ id?: KeyGroupId; rows: KeyEntry[] }> = [];
  for (const entry of shown.filter((candidate) => !candidate.top)) {
    const last = groups[groups.length - 1];
    if (last && last.id === entry.group) last.rows.push(entry);
    else groups.push({ id: entry.group, rows: [entry] });
  }
  const groupTitle = (id: KeyGroupId) => t(KEY_GROUPS.find((group) => group.id === id)!.titleKey);
  return (
    <section data-keys-section={id} aria-labelledby={headId} className={CARD}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-3 rounded-[inherit] px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span id={headId} className="text-[14px] font-medium leading-5 text-ink">{t(section.titleKey)}</span>
          <span className="text-[13px] leading-[18px] text-ink-secondary">{t(section.purposeKey)}</span>
        </span>
        {count > 0 && <span className="shrink-0 text-[12px] leading-4 text-ink-secondary">{t("keys.section.connected", { count })}</span>}
        <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 text-ink-secondary transition-transform motion-reduce:transition-none", open && "rotate-90")} />
      </button>
      <div id={bodyId} hidden={!open} className="flex flex-col gap-0.5 border-t border-hairline/40 py-1.5 in-data-[settings-look=simple]:border-t-[0.5px] in-data-[settings-look=simple]:border-(--settings-edge)">
        {open && extra && <div className="px-1 pb-1">{extra}</div>}
        {categories && !searching && (
          <div data-keys-category-row className="flex items-center justify-between gap-3 px-4 pb-1 pt-1.5">
            <span className="text-[12px] leading-4 text-ink-secondary">{t("keys.category.label")}</span>
            <Select
              data-keys-category
              size="sm"
              value={chosen}
              onChange={(event) => onCategory?.(event.target.value as KeyGroupId)}
              aria-label={t("keys.category.label")}
            >
              {categories.map((group, index) => (
                <option key={group} value={group}>{counts[index] ? `${groupTitle(group)} · ${counts[index]}` : groupTitle(group)}</option>
              ))}
            </Select>
          </div>
        )}
        {topRows.length > 0 && (
          <div data-keys-top className="grid gap-0.5 px-1 sm:grid-cols-2">
            {topRows.map((entry) => <KeyCatalogRow key={entry.id} entry={entry} />)}
          </div>
        )}
        {groups.map((group) => (
          <div key={group.id ?? "rest"} data-keys-group={group.id} className="flex flex-col gap-0.5 px-1">
            {group.id && !categories && <div className="px-4 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-tertiary">{groupTitle(group.id)}</div>}
            {group.rows.map((entry) => <KeyCatalogRow key={entry.id} entry={entry} />)}
          </div>
        ))}
      </div>
    </section>
  );
}

/** AI provider accounts folded under one clickable row, so the provider list stays one list. A key search opens it. */
export function AiProviderAccountsDisclosure() {
  const focus = useKeyFocus();
  const [open, setOpen] = useState(false);
  const count = KEY_CATALOG.filter((entry) => entry.section === "ai").length;
  useEffect(() => {
    if (focus && KEY_CATALOG.find((entry) => entry.id === focus.row)?.section === "ai") setOpen(true);
  }, [focus]);
  return (
    <details data-ai-provider-accounts open={open} onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group border-t border-hairline/40">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13px] font-medium text-ink-secondary outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span>{t("keys.section.ai")}</span>
        <span className="flex items-center gap-2 text-[12px] font-normal text-ink-tertiary">
          {count}
          <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <AiProviderAccounts bare />
    </details>
  );
}

function landOn(page: HTMLElement | null, request: KeyFocusRequest, section: KeySectionId): boolean {
  const row = request.row ? page?.querySelector<HTMLElement>(`[data-key-row="${request.row}"]`) : page?.querySelector<HTMLElement>(`[data-keys-section="${section}"]`);
  if (!row || row.closest("[hidden]")) return false;
  const scroller = scrollParent(row);
  if (scroller) scrollWithin(scroller, row, request.row ? "center" : "start", 16);
  if (!request.row) return true;
  row.querySelector<HTMLElement>("[data-key-input], [data-key-replace], [data-key-own], [data-key-open], input, button")?.focus({ preventScroll: true });
  row.setAttribute("data-key-highlight", "");
  window.setTimeout(() => row.removeAttribute("data-key-highlight"), HIGHLIGHT_MS);
  return true;
}

/** The AI providers' accounts, on the model providers page: the same rows the keys page used to show, in one block
 * beside the engines they sign in to. The rest of the keys (voice, apps, computers…) stay on the keys page. */
export function AiProviderAccounts({ bare = false }: { bare?: boolean } = {}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const focus = useKeyFocus();
  const aiRows = KEY_CATALOG.filter((entry) => entry.section === "ai");
  useEffect(() => {
    if (!focus) return;
    const entry = KEY_CATALOG.find((candidate) => candidate.id === focus.row);
    if (entry?.section !== "ai") return;
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      if (landOn(pageRef.current, focus, "ai") || ++tries > 60) finishKeyFocus(focus);
      else frame = window.requestAnimationFrame(attempt);
    };
    frame = window.requestAnimationFrame(attempt);
    return () => window.cancelAnimationFrame(frame);
  }, [focus]);
  const body = (
    <div className="flex flex-col gap-0.5 px-1 py-1.5">
      {/* Sign in once here: the account instance needs no pasted key and bills 梦币 directly. */}
      <MengBotAccountCard />
      {/* One vendor, one key: it fills every capability it can wire, and each one may be pointed at another vendor. */}
      <VendorBundleSettings />
      <AggregateQuotaCard />
      {aiRows.map((entry) => <KeyCatalogRow key={entry.id} entry={entry} />)}
    </div>
  );
  if (bare) return <div ref={pageRef} data-keys-section="ai">{body}</div>;
  return (
    <section ref={pageRef} data-keys-section="ai" aria-label={t("keys.section.ai")} className={CARD}>
      <div className="px-4 py-2.5">
        <div className="text-[14px] font-medium leading-5 text-ink">{t("keys.section.ai")}</div>
        <div className="text-[13px] leading-[18px] text-ink-secondary">{t("keys.section.ai.purpose")}</div>
      </div>
      <div className="border-t border-hairline/40 in-data-[settings-look=simple]:border-t-[0.5px] in-data-[settings-look=simple]:border-(--settings-edge)">{body}</div>
    </section>
  );
}

export function KeysPage() {
  const { state } = useStore();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Partial<Record<KeySectionId, KeyGroupId>>>({});
  // A section starts open only when it has something configured: the AI providers are a long list to scroll past,
  // and someone who has not filled one in is not looking for it. The AI providers themselves live on the model
  // providers page now (AiProviderAccounts), so they are not a section here.
  const [open, setOpen] = useState<ReadonlySet<KeySectionId>>(() => new Set(
    KEY_SECTIONS.filter((section) => section.id !== "ai" && KEY_CATALOG.some((entry) => entry.section === section.id && connected(entry, state.config)))
      .map((section) => section.id),
  ));
  const pageRef = useRef<HTMLDivElement>(null);
  const focus = useKeyFocus();
  const q = query.trim().toLowerCase();

  useEffect(() => {
    if (!focus) return;
    const entry = KEY_CATALOG.find((candidate) => candidate.id === focus.row);
    // The row is on the model providers page, which lands on it itself.
    if (entry?.section === "ai") { finishKeyFocus(focus); return; }
    const section = entry?.section ?? "ai";
    // A row in another kind opens that kind of its section first, or the landing below would look at a hidden row.
    if (entry?.group) setCategory((current) => current[section] === entry.group ? current : { ...current, [section]: entry.group });
    setQuery("");
    setOpen((current) => current.has(section) ? current : new Set([...current, section]));
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      if (landOn(pageRef.current, focus, section) || ++tries > 60) finishKeyFocus(focus);
      else frame = window.requestAnimationFrame(attempt);
    };
    frame = window.requestAnimationFrame(attempt);
    return () => window.cancelAnimationFrame(frame);
  }, [focus]);

  // With Azure chosen, Live calls do not use the OpenAI key that row points at.
  const azureLive = state.config?.live?.provider === "azure";
  const rows = KEY_CATALOG.filter((entry) => entry.section !== "ai" && entry.id !== "volcengineLiveKey" && keyMatches(entry, q) && !(azureLive && entry.id === "liveCalls"));
  const sections = KEY_SECTIONS.filter((section) => section.id !== "ai").flatMap((section) => {
    const own = rows.filter((entry) => entry.section === section.id);
    return own.length > 0 ? [{ id: section.id, rows: own }] : [];
  });

  return (
    <div ref={pageRef} data-keys-page className="flex flex-col gap-4">
      <p className="text-[13px] leading-[18px] text-ink-secondary">{t("settings.connections.subtitle")}</p>
      <div className="flex h-8 items-center gap-2 rounded-lg bg-ink/[0.05] px-[9px] focus-within:ring-2 focus-within:ring-focus/60">
        <Search size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />
        <input
          data-keys-search
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !query) return;
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }}
          placeholder={t("keys.search.placeholder")}
          aria-label={t("keys.search.aria")}
          autoComplete="off"
          spellCheck={false}
          className="w-full min-w-0 bg-transparent text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none"
        />
      </div>
      {sections.length === 0 ? (
        <p data-keys-empty className="px-1 text-[13px] leading-[18px] text-ink-secondary">{t("keys.search.none", { query: query.trim() })}</p>
      ) : sections.map(({ id, rows: sectionRows }) => (
        <KeySection
          key={id}
          id={id}
          rows={sectionRows}
          categories={KEY_SECTIONS.find((section) => section.id === id)?.categories}
          category={category[id]}
          onCategory={(group) => setCategory((current) => ({ ...current, [id]: group }))}
          searching={q !== ""}
          open={q !== "" || open.has(id)}
          onToggle={() => setOpen((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })}
        />
      ))}
    </div>
  );
}
