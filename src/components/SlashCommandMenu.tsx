import type { RefObject } from "react";
import { BookOpen, Plug, Sparkles, Target } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { ComposerSlashCommand } from "@/lib/composer-commands";
import type { MenuMotion } from "./MenuMotion";

const GROUP_LABEL = {
  command: "composer.commands.group.commands",
  skill: "composer.commands.group.skills",
  plugin: "composer.commands.group.plugins",
} as const;

/** The composer's keyword menu: `/` lists built-ins, skills and plugins; `#` lists plugins only. Amber = plugin, violet = skill. */
export function SlashCommandMenu({ listRef, motion, commands, trigger = "/", highlight, onPick, onHighlight }: {
  listRef: RefObject<HTMLDivElement | null>;
  motion: MenuMotion;
  commands: ComposerSlashCommand[];
  /** Which keyword opened this menu; colours and headings follow it. */
  trigger?: "/" | "#";
  highlight: number;
  onPick: (command: ComposerSlashCommand) => void;
  onHighlight: (index: number) => void;
}) {
  if (!motion.shown) return null;
  const heading = trigger === "#" ? t("composer.commands.pluginsTitle") : t("composer.commands.skillsPluginsTitle");
  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={t("composer.commands.aria")}
      data-command-trigger={trigger}
      className={cn("absolute bottom-full left-2 z-20 mb-2 max-h-80 w-80 max-w-[calc(100%-1rem)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border border-hairline/40 bg-panel p-1 shadow-2xl")}
    >
      <div className="border-b border-hairline/20 px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-secondary">
        {heading}
      </div>
      {commands.map((command, index) => {
        const previous = commands[index - 1];
        const showGroup = trigger === "/" && (!previous || previous.kind !== command.kind);
        const plugin = command.kind === "plugin";
        const skill = command.kind === "skill";
        const look = plugin
          ? { icon: "bg-[#f59e0b]/15 text-[#fbbf24]", label: "text-[#fbbf24]", tag: "bg-[#f59e0b]/15 text-[#fbbf24]", tagText: t("composer.command.pluginTag") }
          : skill
            ? { icon: "bg-[#8b5cf6]/15 text-[#c4b5fd]", label: "text-[#c4b5fd]", tag: "bg-[#8b5cf6]/15 text-[#c4b5fd]", tagText: t("composer.command.skillTag") }
            : { icon: "bg-accent/10 text-accent", label: "text-accent", tag: "bg-accent/10 text-accent", tagText: t("composer.command.builtinTag") };
        const title = command.kind === "plugin" ? command.displayName ?? command.label : command.label;
        return (
          <div key={`${command.kind}:${command.id}`}>
            {showGroup && (
              <div data-command-group={command.kind} className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-tertiary">
                {t(GROUP_LABEL[command.kind])}
              </div>
            )}
            <button
              data-command-index={index}
              data-command-kind={command.kind}
              data-command-label={command.label}
              type="button"
              role="option"
              aria-selected={index === highlight}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(command)}
              onMouseEnter={() => onHighlight(index)}
              className={cn(
                "flex w-full items-center gap-3 px-3 py-2.5 text-left",
                index === highlight ? "bg-raised-hover" : "",
              )}
            >
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", look.icon)}>
                {plugin ? <Plug size={15} aria-hidden="true" /> : skill ? <Sparkles size={15} aria-hidden="true" /> : command.id === "goal" ? <Target size={15} aria-hidden="true" /> : <BookOpen size={15} aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={cn("truncate text-[14px] font-medium", look.label)}>{title}</span>
                  {command.kind === "plugin" && command.displayName && command.displayName !== command.label && (
                    <span data-command-alias={command.label} className="shrink-0 font-mono text-[11px] text-ink-tertiary">{command.label}</span>
                  )}
                  <span className={cn("shrink-0 rounded-full px-1.5 text-[11px] font-medium leading-4", look.tag)}>{look.tagText}</span>
                </span>
                <span className="block truncate text-xs text-ink-secondary">
                  {command.description}
                </span>
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
