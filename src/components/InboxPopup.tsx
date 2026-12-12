import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { api } from "@/state/store";
import { t } from "@/lib/i18n";
import { NoticeCard } from "./NoticeCard";

interface InboxItem {
  id: string;
  title: string;
  body: string;
  sender?: string;
  createdAt?: string;
}

/**
 * 站内弹窗：后台「通知用户」发给这个账号的消息。本机服务中转 pay 的接口，
 * 拿不到（未登录 Cloud / 未配置）就什么都不显示——这里不猜、不报错。
 */
export function useInboxPopups() {
  const [items, setItems] = useState<InboxItem[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => {
      // 桌面端走主进程（令牌留在主进程）；浏览器/Cloud 环境走本机服务的中转。
      const desktop = window.ogb?.inbox;
      const pending = desktop
        ? desktop.load().then((answer) => ({ items: answer.items ?? [] }))
        : api<{ items?: InboxItem[] }>("/api/inbox");
      void pending
        .then((body) => { if (live) setItems((body.items ?? []).slice(0, 3)); })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 5 * 60_000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  return items;
}

export function InboxPopup({ items, onDismiss }: { items: InboxItem[]; onDismiss: (id: string) => void }) {
  const item = items[0];
  if (!item) return null;
  return (
    <NoticeCard titleId="inbox-title" notice={`inbox:${item.id}`} icon={Bell} title={item.title} onDismiss={() => onDismiss(item.id)}>
      <p className="mb-3 mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-secondary">{item.body}</p>
      <p className="text-[12px] text-ink-tertiary">{t("cloudInbox.from", { sender: item.sender || t("cloudInbox.official") })}</p>
    </NoticeCard>
  );
}

/** 挂一次就够了：队列里的第一条先弹，关掉一条取下一条。 */
export function CloudInboxPopups({ quiet = false }: { quiet?: boolean }) {
  const items = useInboxPopups();
  const [dismissed, setDismissed] = useState<string[]>([]);
  if (quiet) return null;
  const visible = items.filter((item) => !dismissed.includes(item.id));
  return (
    <InboxPopup
      items={visible}
      onDismiss={(id) => {
        setDismissed((current) => [...current, id]);
        markInboxRead(id);
      }}
    />
  );
}

/** 关掉的那条要回写「已读」，否则下次启动还会弹。 */
export function markInboxRead(id: string) {
  const desktop = window.ogb?.inbox;
  const pending = desktop
    ? desktop.read([id])
    : api("/api/inbox/read", { method: "POST", body: JSON.stringify({ ids: [id] }) });
  void Promise.resolve(pending).catch(() => undefined);
}
