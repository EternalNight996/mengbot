import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { BotPickerList } from "./BotPickerList";
import { Select } from "./Select";

/** Sidebar → New channel: name it, file it under a department, give it a shared working folder and a lead, pick bots. */
export function NewRoomPanel({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");
  const [section, setSection] = useState("");
  const [newSection, setNewSection] = useState(false);
  const [department, setDepartment] = useState("");
  const [folder, setFolder] = useState("");
  const [leaderId, setLeaderId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const bots = state.bots.filter((b) => !b.hidden);
  const departments = [...new Set([
    ...(state.sections ?? []),
    ...state.bots.map((bot) => bot.section?.trim()).filter((value): value is string => Boolean(value)),
    ...state.groups.map((group) => group.section?.trim()).filter((value): value is string => Boolean(value)),
  ])].sort((left, right) => left.localeCompare(right));
  const chosenSection = (newSection ? department : section).trim();
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // A project group with a department and at least two bots must name a lead; one-bot and unfiled rooms stay optional.
  const leadRequired = Boolean(chosenSection) && picked.size >= 2;
  // The department's Chief of Staff leads by default, but only when it is one of the picked members.
  const departmentHead = chosenSection
    ? bots.find((bot) => bot.chiefOfStaff && (bot.section ?? "").trim().toLowerCase() === chosenSection.toLowerCase())
    : undefined;
  const suggestedLeadId = departmentHead && picked.has(departmentHead.id) ? departmentHead.id : undefined;
  // A lead must be a member: picking a bot out of the room clears a lead that is no longer in it.
  useEffect(() => {
    if (leaderId && !picked.has(leaderId)) setLeaderId("");
  }, [picked, leaderId]);
  // Fill the required lead with the department head (or leave it for the person to pick when the head is not a member).
  useEffect(() => {
    if (!leadRequired) return;
    if (leaderId && picked.has(leaderId)) return;
    if (suggestedLeadId) setLeaderId(suggestedLeadId);
  }, [leadRequired, leaderId, picked, suggestedLeadId]);
  const pickFolder = async () => {
    const chosen = await window.ogb?.pickFolder?.(folder || undefined);
    if (chosen) setFolder(chosen);
  };
  const create = () => {
    if (!picked.size) return;
    if (leadRequired && !leaderId) return;
    dispatch({
      type: "createGroup",
      memberIds: [...picked],
      name: name.trim() || undefined,
      section: chosenSection || undefined,
      cwd: folder.trim() || undefined,
      leaderId: leaderId || undefined,
    });
    track("room_created", {
      members: picked.size,
      context: Boolean(chosenSection),
      folder: Boolean(folder.trim()),
      lead: Boolean(leaderId),
    });
    onClose();
  };
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-[90vh] w-[380px] overflow-y-auto rounded-2xl border border-hairline/50 bg-card p-4 shadow-2xl">
        <div className="mb-3 text-[15px] font-semibold text-ink">{t("sidebar.newChannel.title")}</div>
        <input
          autoFocus
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") create();
            if (e.key === "Escape") onClose();
          }}
          aria-label={t("sidebar.newChannel.nameLabel")}
          placeholder={t("sidebar.newChannel.name")}
          className="mb-3 w-full rounded-lg bg-raised/70 px-3 py-2 text-[14px] text-ink placeholder:text-ink-secondary focus:outline-none"
        />
        <label className="mb-2 block text-[12px] text-ink-secondary">
          {t("sidebar.newChannel.department")}
          <Select size="lg" className="mt-1 w-full" value={newSection ? "__new__" : section}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "__new__") { setNewSection(true); setSection(""); }
              else { setNewSection(false); setSection(value); }
            }}>
            <option value="">{t("sidebar.newChannel.noDepartment")}</option>
            {departments.map((departmentName) => <option key={departmentName} value={departmentName}>{departmentName}</option>)}
            <option value="__new__">{t("sidebar.newChannel.newDepartment")}</option>
          </Select>
        </label>
        {newSection && (
          <input
            autoFocus
            maxLength={60}
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
              if (e.key === "Escape") onClose();
            }}
            aria-label={t("sidebar.newChannel.departmentName")}
            placeholder={t("sidebar.newChannel.departmentName")}
            className="mb-3 w-full rounded-lg bg-raised/70 px-3 py-2 text-[14px] text-ink placeholder:text-ink-secondary focus:outline-none"
          />
        )}
        <label className="mb-2 block text-[12px] text-ink-secondary">
          {t("sidebar.newChannel.folder")}
          <span className="mt-1 flex gap-2">
            <input
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") create();
                if (e.key === "Escape") onClose();
              }}
              aria-label={t("sidebar.newChannel.folder")}
              placeholder={t("sidebar.newChannel.folderPlaceholder")}
              className="min-w-0 flex-1 rounded-lg bg-raised/70 px-3 py-2 font-mono text-[12px] text-ink placeholder:font-sans placeholder:text-ink-secondary focus:outline-none"
            />
            {window.ogb?.pickFolder && (
              <button type="button" onClick={() => void pickFolder()}
                className="shrink-0 rounded-lg bg-raised px-3 py-2 text-[12px] text-ink hover:bg-raised-hover">
                {t("sidebar.newChannel.chooseFolder")}
              </button>
            )}
          </span>
        </label>
        <label className="mb-3 block text-[12px] text-ink-secondary">
          {t("sidebar.newChannel.leader")}
          <Select size="lg" className="mt-1 w-full" value={leaderId} disabled={!picked.size}
            onChange={(event) => setLeaderId(event.target.value)}>
            <option value="" disabled={leadRequired}>
              {leadRequired ? t("sidebar.newChannel.chooseLeader") : t("sidebar.newChannel.noLeader")}
            </option>
            {[...picked].map((id) => {
              const bot = bots.find((candidate) => candidate.id === id);
              return bot ? <option key={id} value={id}>{bot.name}</option> : null;
            })}
          </Select>
          <span className="mt-1 block text-[11px] leading-[1.35] text-ink-tertiary">
            {leadRequired && !leaderId
              ? t("sidebar.newChannel.leadRequired")
              : picked.size ? t("sidebar.newChannel.leaderHint") : t("sidebar.newChannel.leaderOnlyMembers")}
          </span>
        </label>
        <BotPickerList
          bots={bots}
          picked={picked}
          onToggle={toggle}
          emptyHint={t("sidebar.newChannel.emptyHint")}
        />
        <button
          onClick={create}
          disabled={!picked.size || (leadRequired && !leaderId)}
          className="mt-3 w-full rounded-lg bg-accent py-2 text-[14px] font-medium text-white hover:brightness-110 disabled:opacity-40"
        >
          {picked.size === 0
            ? t("sidebar.newChannel.create")
            : picked.size === 1
              ? t("sidebar.newChannel.createOne")
              : t("sidebar.newChannel.createMany", { count: picked.size })}
        </button>
      </div>
    </div>
  );
}
