import { Check, ChevronDown, Plus, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/cn";
import { useCloudFilesReady } from "@/lib/cloud-files";
import { t } from "@/lib/i18n";
import { removeWorkspaceMember, useWorkspaceMembers } from "@/lib/workspace-preferences";
import { useWebPanels } from "@/lib/web-panel-preferences";
import { useWorkbenchPrefs } from "@/lib/workbench-api";
import { useWorkbenchCatalog } from "@/lib/workbench-catalog";
import {
  WORKSPACE_DEFAULT_ID,
  WORKSPACE_TONE_CLASS,
  isWorkbenchMemberKey,
  openWorkspace,
  resolveWorkspace,
  workspaceAvailability,
  workspaceOptions,
  type WorkspaceOption,
} from "@/lib/workspace-entries";
import { useStore } from "@/state/store";

import { WorkspaceMark, WorkspaceTile } from "./WorkspaceIcon";

const WINDOW_NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;
const MENU_WIDTH = 272;

/**
 * The product workspace switcher at the top-left of the sidebar: "MengBot工作区 ›".
 *
 * It is not the native DesktopWorkspaceSwitcher (that one switches which computer/Cloud this
 * window talks to and stays where it was). This menu lists the default workspace plus the
 * workbenches, built-in tools and pinned pages the person joined, lets them switch or remove
 * an entry, and leads to the workspace hub for adding more.
 */
export function WorkspaceSwitcher({ variant = "full", className }: {
  /** "compact" is the icon-only trigger for the icons density, the rail and narrow phone chrome. */
  variant?: "full" | "compact";
  className?: string;
}) {
  const { state, dispatch } = useStore();
  const catalog = useWorkbenchCatalog();
  const prefs = useWorkbenchPrefs();
  const members = useWorkspaceMembers();
  const webPanels = useWebPanels();
  const filesReady = useCloudFilesReady();
  const availability = workspaceAvailability(filesReady);
  const input = { members, catalog, prefs, webPanels, availability };
  const options = workspaceOptions(input);
  const activeWorkspaceId = state.activeWorkspaceId || WORKSPACE_DEFAULT_ID;
  const resolved = resolveWorkspace({ ...input, activeWorkspaceId });
  const compact = variant === "compact";

  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  // A removed, disabled, unknown or no-longer-available selection falls back to the default workspace.
  // While the catalog or the host switches are merely unsettled, keep the context instead of resetting it.
  useEffect(() => {
    if (resolved.fallback) dispatch({ type: "selectWorkspace", id: WORKSPACE_DEFAULT_ID });
  }, [resolved.fallback, dispatch]);

  const place = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewport = typeof window === "undefined" ? 1024 : window.innerWidth;
    const width = Math.min(MENU_WIDTH, Math.max(220, viewport - 16));
    // The rail's trigger sits near the window edge: open to its right like the rail's own menus.
    let left = compact && rect.right < 120 ? rect.right + 8 : rect.left;
    left = Math.max(8, Math.min(left, viewport - width - 8));
    const top = Math.max(8, rect.bottom + 6);
    setPosition({ top, left, width });
  }, [compact]);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setPosition(null);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  const toggle = () => {
    if (open) { close(); return; }
    place();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const menu = menuRef.current;
      if (!menu) return;
      const selected = menu.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]');
      (selected ?? menu.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])'))?.focus();
    });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(true); };
    // The menu is anchored to a screen position: a resize detaches it, a scroll elsewhere leaves it floating away.
    const onResize = () => close();
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      close();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, close]);

  const choose = (activeId: string) => {
    close(true);
    openWorkspace(activeId, dispatch);
  };

  const remove = (option: WorkspaceOption) => {
    removeWorkspaceMember(option.memberKey);
    // The remove button disappears with its row; keep keyboard focus inside the menu.
    requestAnimationFrame(() => {
      const menu = menuRef.current;
      if (!menu) return;
      (menu.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
        ?? menu.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])'))?.focus();
    });
  };

  const openMore = () => {
    close(true);
    // The hub is the default workspace's "工作空间" entry; showWorkbenches also selects the default workspace.
    dispatch({ type: "showWorkbenches" });
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab") { close(); return; }
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ?? []);
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (event.key === "ArrowDown") next = items[(index + 1 + items.length) % items.length];
    else if (event.key === "ArrowUp") next = items[(index - 1 + items.length) % items.length];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    else return;
    event.preventDefault();
    next?.focus();
  };

  const isDefault = resolved.kind === "default" && !resolved.fallback;
  const unsettled = !(catalog.status === "ready" && !catalog.refreshing && prefs.status === "ready");
  const pendingWorkbenches = unsettled && members.some(isWorkbenchMemberKey);
  const triggerLabel = t("workspace.switcher.aria", { name: resolved.name });
  const trigger = resolved.icon === "mengbot-workspace"
    ? <WorkspaceMark size={28} />
    : <WorkspaceTile icon={resolved.icon} tone={WORKSPACE_TONE_CLASS[resolved.tone]} size={28} iconSize={15} />;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-workspace-switcher={compact ? "compact" : "full"}
        data-workspace-active={resolved.fallback ? WORKSPACE_DEFAULT_ID : activeWorkspaceId}
        data-workspace-state={resolved.pending ? "pending" : resolved.fallback ? "fallback" : "ready"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerLabel}
        title={compact ? resolved.name : undefined}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) { event.preventDefault(); place(); setOpen(true); }
        }}
        style={WINDOW_NO_DRAG}
        className={cn(
          // pointer-events-auto: Simple mode's framed top corner is pointer-events-none except its controls (no-drag for the window).
          "pointer-events-auto inline-flex shrink-0 items-center rounded-xl text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
          compact ? "size-10 justify-center" : "h-9 min-w-0 max-w-full gap-1.5 px-1.5",
          open ? "bg-raised" : "hover:bg-raised/60",
          className,
        )}
      >
        {trigger}
        {!compact && (
          <>
            <span data-workspace-name className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-5">{resolved.name}</span>
            <ChevronDown size={15} aria-hidden="true" className={cn("shrink-0 text-ink-secondary transition-transform", open && "rotate-180")} />
          </>
        )}
      </button>
      {open && position && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t("workspace.switcher.menuAria")}
          data-workspace-menu=""
          onKeyDown={onMenuKeyDown}
          style={{ position: "fixed", top: position.top, left: position.left, width: position.width, WebkitAppRegion: "no-drag" } as CSSProperties}
          className="z-[80] flex max-h-[min(70vh,540px)] flex-col gap-0.5 overflow-y-auto rounded-2xl border border-hairline/60 bg-menu p-1.5 text-ink shadow-2xl [&_svg.lucide]:stroke-[1.75]"
        >
          <button
            type="button"
            role="menuitemradio"
            aria-checked={isDefault}
            data-workspace-option={WORKSPACE_DEFAULT_ID}
            onClick={() => choose(WORKSPACE_DEFAULT_ID)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
              isDefault ? "bg-accent/12" : "hover:bg-raised/60",
            )}
          >
            <WorkspaceMark size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold leading-5 text-ink">{t("workspace.default.name")}</span>
              <span className="block truncate text-[12px] leading-4 text-ink-tertiary">{t("workspace.default.hint")}</span>
            </span>
            {isDefault && <Check size={16} aria-hidden="true" className="shrink-0 text-accent" />}
          </button>

          <div role="separator" className="mx-2 my-1 h-px shrink-0 bg-hairline/60" />

          {options.length > 0 && (
            <div role="presentation" className="px-2 pb-1 pt-0.5 text-[11px] font-medium leading-4 text-ink-tertiary">{t("workspace.switcher.added")}</div>
          )}
          {options.map((option) => {
            const selected = resolved.option?.activeId === option.activeId && activeWorkspaceId === option.activeId;
            return (
              <div
                key={option.activeId}
                role="none"
                data-workspace-item={option.activeId}
                className={cn("flex items-center gap-0.5 rounded-xl pr-1 transition-colors", selected ? "bg-accent/12" : "hover:bg-raised/60")}
              >
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  data-workspace-option={option.activeId}
                  onClick={() => choose(option.activeId)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <WorkspaceTile icon={option.icon} tone={WORKSPACE_TONE_CLASS[option.tone]} size={30} iconSize={16} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold leading-5 text-ink">{option.name}</span>
                    <span className="block truncate text-[12px] leading-4 text-ink-tertiary">{option.hint}</span>
                  </span>
                  {selected && <Check size={16} aria-hidden="true" className="shrink-0 text-accent" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-workspace-remove={option.memberKey}
                  aria-label={t("workspace.switcher.removeNamed", { name: option.name })}
                  title={t("workspace.hub.remove")}
                  onClick={(event) => { event.stopPropagation(); remove(option); }}
                  className="flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-tertiary transition-colors hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            );
          })}
          {options.length === 0 && (
            <p data-workspace-empty="" className="px-2 py-2 text-[12px] leading-relaxed text-ink-tertiary">{t("workspace.switcher.empty")}</p>
          )}
          {pendingWorkbenches && (
            <p role="status" data-workspace-pending="" className="mx-2 mt-1 rounded-lg bg-warning/10 px-2 py-1.5 text-[11px] leading-4 text-warning">
              {t("workspace.switcher.workbenchPending")}
            </p>
          )}

          <div role="separator" className="mx-2 my-1 h-px shrink-0 bg-hairline/60" />

          <button
            type="button"
            role="menuitem"
            data-workspace-more=""
            onClick={openMore}
            className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] font-medium text-ink-secondary transition-colors hover:bg-raised/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-[8px] border border-dashed border-hairline text-ink-secondary">
              <Plus size={15} />
            </span>
            <span className="min-w-0 flex-1 truncate">{t("workspace.switcher.more")}</span>
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}
