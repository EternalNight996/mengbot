import { MessageSquare, UserRound, Zap } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export type MobileTab = "chats" | "activity" | "me";

/**
 * 手机端一级导航（对话 / 活动 / 这台电脑）。
 *
 * 只在手机抽屉（机器人列表）底部渲染，和微信一致：一级页有 tab，进到会话里就没有。
 * 不是 fixed：由 SidebarPhoneBar 放在流内，避免和抽屉的滚动区打架。
 * 自带 safe-area 内边距，全面屏 iPhone 上不会被 Home 条压住。
 */
export function MobileTabBar({
  active,
  unread,
  waiting,
  onSelect,
  className,
}: {
  active: MobileTab;
  /** 未读消息总数，>0 时对话 tab 右上角显示数字。 */
  unread: number;
  /** 待你处理的数量，>0 时活动 tab 显示红点。 */
  waiting: number;
  onSelect: (tab: MobileTab) => void;
  /** 由父级补偿布局（例如抵消抽屉的水平内边距，让 tab 通栏）。 */
  className?: string;
}) {
  const items = [
    { id: "chats" as MobileTab, label: t("mobile.tab.chats"), icon: MessageSquare, badge: unread },
    { id: "activity" as MobileTab, label: t("mobile.tab.activity"), icon: Zap, badge: waiting },
    { id: "me" as MobileTab, label: t("mobile.tab.me"), icon: UserRound, badge: 0 },
  ];

  return (
    <nav
      aria-label="主导航"
      className={cn(
        "border-t-[0.5px] border-edge bg-app/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl",
        className,
      )}
    >
      <div className="flex h-13 items-stretch">
        {items.map(({ id, label, icon: Icon, badge }) => {
          const on = id === active;
          return (
            <button
              key={id}
              type="button"
              aria-selected={on}
              onClick={() => onSelect(id)}
              className={cn(
                "relative flex flex-1 flex-col items-center justify-center gap-0.5 outline-none",
                "active:opacity-55 [transition:opacity_.12s_ease]",
                on ? "text-ink" : "text-ink-secondary",
              )}
            >
              <span className="relative">
                <Icon size={21} strokeWidth={on ? 2.3 : 1.9} aria-hidden="true" />
                {badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none text-white">
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </span>
              <span className={cn("text-[10.5px] leading-none", on ? "font-semibold" : "font-medium")}>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
