import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import { api, useStore, type Bot } from "@/state/store";
import { BotPickerList } from "./BotPickerList";
import { t } from "@/lib/i18n";
import { MallHireStep } from "./MallHireStep";
import { mallHireAllowsCreate, type MallHireGate, type MallHireMatch } from "@/lib/mall-hire";
import { addMallHireExact } from "@/lib/mall-hire-add";
import { openHireDialog } from "@/lib/hire-dialog";

export function TeamDialog({ section, rename = false, onClose, onRenamed }: {
  section?: string;
  rename?: boolean;
  onRenamed?: (oldName: string, newName: string) => void;
  onClose: () => void;
}) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState(section ?? "");
  const managing = Boolean(section) && !rename;
  const initialMembers = useRef(new Set(managing ? state.bots.filter(bot => !bot.hidden && (bot.section?.trim() ?? "") === section).map(bot => bot.id) : []));
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initialMembers.current));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [mallQuery, setMallQuery] = useState("");
  const [mallTouched, setMallTouched] = useState(false);
  const [mallGate, setMallGate] = useState<MallHireGate>("idle");
  const [derivedName, setDerivedName] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (dialog.current?.querySelector<HTMLElement>("input") ?? dialog.current?.querySelector<HTMLElement>("button"))?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  useEffect(() => {
    if (mallTouched || managing || rename || section !== undefined) return;
    const seed = name.trim();
    if (seed.length >= 2) setMallQuery(seed);
  }, [name, mallTouched, managing, rename, section]);
  const moving = section !== undefined && !rename;
  const title = rename ? t("team.rename") : managing ? t(initialMembers.current.size ? "team.manageBots" : "team.addBots") : moving ? t("team.moveTo", { name: section || "General" }) : t("team.create");
  const candidates = state.bots.filter((bot) => !bot.hidden && (managing || !moving || (bot.section?.trim() ?? "") !== section));
  const addBotIds = [...picked].filter(id => !initialMembers.current.has(id));
  const removeBotIds = [...initialMembers.current].filter(id => !picked.has(id));
  const unchanged = managing ? !addBotIds.length && !removeBotIds.length : moving && !picked.size;
  const save = async () => {
    if (saving || (!moving && !name.trim()) || unchanged) return;
    // Creating a department is behind the same search gate as creating a role; renames, moves and membership edits are not.
    if (!rename && !managing && !moving && !mallHireAllowsCreate(mallGate)) return;
    if (section === undefined && [...(state.sections ?? []), ...state.bots.map((bot) => bot.section), ...state.groups.map((group) => group.section)].includes(name.trim())) {
      setError(t("team.duplicate"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result: { sections: string[]; bots?: Bot[] } = await api(
        rename || managing ? `/api/sidebar-sections?section=${encodeURIComponent(section!)}` : "/api/sidebar-sections",
        { method: rename ? "PATCH" : managing ? "PUT" : "POST", body: JSON.stringify(rename ? { name: name.trim() } : managing ? { addBotIds, removeBotIds } : { name: name.trim(), botIds: [...picked] }) },
      );
      dispatch({ type: "sections", sections: result.sections });
      for (const bot of result.bots ?? []) dispatch({ type: "botPatched", bot });
      if (rename && section !== undefined) onRenamed?.(section, name.trim());
      onCloseRef.current();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };
  const addExactFromMall = async (match: MallHireMatch) => {
    const sectionName = name.trim() || match.candidate.name;
    if (!(state.sections ?? []).includes(sectionName)) {
      const result = await api<{ sections: string[] }>("/api/sidebar-sections", {
        method: "POST", body: JSON.stringify({ name: sectionName, botIds: [] }),
      });
      dispatch({ type: "sections", sections: result.sections });
    }
    const added = await addMallHireExact(match, { dispatch, section: sectionName });
    if (added.warnings.length) setError(added.warnings.join("\n"));
    onCloseRef.current();
  };
  const useApproxFromMall = (match: MallHireMatch) => {
    setName(match.candidate.name);
    setDerivedName(match.candidate.name);
    setMallGate("ready");
  };
  const createBot = () => {
    setError("");
    openHireDialog({ section, onCreated: (bot) => {
      initialMembers.current.add(bot.id);
      setPicked(previous => new Set([...previous, bot.id]));
    } });
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="team-dialog-title"
        className="max-h-[90vh] w-full max-w-[430px] overflow-y-auto rounded-2xl border border-hairline/50 bg-panel p-5 text-ink shadow-2xl"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !saving) { event.stopPropagation(); onClose(); }
          if (event.key === "Tab") {
            const controls = dialog.current?.querySelectorAll<HTMLElement>("input:enabled, button:enabled");
            if (!controls?.length) return;
            const first = controls[0], last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }
        }}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="team-dialog-title" className="text-[17px] font-semibold">{title}</h2>
          <button aria-label={t("team.closeDialog")} disabled={saving} onClick={onClose} className="rounded-lg p-1.5 text-ink-secondary hover:bg-raised"><X size={18} /></button>
        </div>
        {(!moving || rename) && <label className="mb-3 block text-[13px] text-ink-secondary">{t("team.name")}
          <input value={name} maxLength={60} disabled={saving} onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") void save(); }}
            className="mt-1 w-full rounded-lg border border-hairline/50 bg-inset px-3 py-2 text-[14px] text-ink" />
        </label>}
        {!rename && !managing && section === undefined && <div className="mb-3">
          <MallHireStep compact query={mallQuery} onQueryChange={(value) => { setMallTouched(true); setMallQuery(value); setMallGate("idle"); }}
            onGate={setMallGate} onExact={addExactFromMall} onApprox={useApproxFromMall}
            onSelfBuild={() => setMallGate("skipped")} />
          {derivedName && <p data-mall-derived className="mt-2 rounded-lg bg-raised/70 px-3 py-1.5 text-[12px] text-ink-secondary">
            {t("mallHire.derived", { name: derivedName })}
          </p>}
        </div>}
        {!rename && <>
          <p className="mb-3 text-[13px] leading-relaxed text-ink-secondary">
            {managing ? t("team.manageIntro") : moving ? t("team.moveIntro") : t("team.createIntro")} {t("team.moveWarning")}
          </p>
          {managing && <button disabled={saving || state.botCreationPending} onClick={createBot}
            className="mb-3 flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] text-accent hover:bg-raised disabled:opacity-40">
            <Plus size={14} />{t("sidebar.newBot")}
          </button>}
          <fieldset disabled={saving}>
            <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("team.existingBots")}</legend>
            <BotPickerList bots={candidates} picked={picked} emptyHint={t("team.noBots")} onToggle={(id) => setPicked((previous) => {
              const next = new Set(previous);
              if (next.has(id)) next.delete(id); else next.add(id);
              return next;
            })} />
          </fieldset>
        </>}
        {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
        <div className="mt-4 flex items-center justify-end gap-2">
          {!rename && !managing && !moving && !mallHireAllowsCreate(mallGate) && <p className="mr-auto max-w-[55%] text-[11px] leading-[1.35] text-ink-tertiary">{t("mallHire.gateHint")}</p>}
          <button disabled={saving} onClick={onClose} className="rounded-lg px-3 py-2 text-[13px] text-ink-secondary hover:bg-raised">{t("common.cancel")}</button>
          <button disabled={saving || (!moving && !name.trim()) || unchanged || (!rename && !managing && !moving && !mallHireAllowsCreate(mallGate))} onClick={() => void save()}
            className="rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white disabled:opacity-40">
            {saving ? t("team.saving") : rename ? t("folder.saveName") : managing ? t("common.save") : moving ? picked.size ? t(picked.size === 1 ? "team.moveOne" : "team.moveMany", { count: picked.size }) : t("team.moveSelected") : t("team.create")}
          </button>
        </div>
      </div>
    </div>, document.body,
  );
}
