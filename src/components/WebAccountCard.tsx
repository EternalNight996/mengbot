import { useEffect, useState } from "react";

import { cloudAvatarUrl } from "@/lib/cloud-avatar";
import { activeLocale } from "@/lib/i18n";
import { readSessionState, type SessionState } from "@/lib/session";

import { Card } from "./SettingsPrimitives";

const text = (zh: string, en: string) => (activeLocale().toLowerCase().startsWith("zh") ? zh : en);

interface SessionRow { id: string; label: string; email?: string; createdAt: number; lastSeenAt: number; expiresAt: number }

/** Who this browser is signed in as, and the way out. The desktop's Cloud account lives in the same section when the
 * app runs on that computer; on the web there is no Cloud bridge, so this is the account card. */
export function WebAccountCard() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const loadSessions = async (alive: () => boolean) => {
    setListFailed(false);
    try {
      const response = await fetch("/api/auth/sessions", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!alive()) return;
      if (!response.ok) { setListFailed(true); return; }
      const data = (await response.json()) as { sessions?: SessionRow[]; current?: string | null };
      if (!alive()) return;
      setRows(data.sessions ?? []);
      setCurrentId(data.current ?? null);
    } catch {
      if (alive()) setListFailed(true);
    }
  };
  useEffect(() => {
    let alive = true;
    void (async () => {
      const next = await readSessionState().catch(() => null);
      if (!alive || !next) return;
      setSession(next);
      if (next.kind !== "session" || !next.scopes.includes("admin")) return;
      await loadSessions(() => alive);
    })();
    return () => { alive = false; };
  }, []);
  const admin = session?.kind === "session" && session.scopes.includes("admin");
  if (session?.kind !== "session") return null;
  const email = session.email?.trim() ?? "";
  const display = session.name?.trim() || email || session.label;
  const role = session.scopes.includes("admin") ? text("管理员", "Administrator") : text("成员", "Member");
  const avatar = session.avatarUrl?.trim() || (email ? cloudAvatarUrl(email) : "");
  const until = session.expiresAt ? new Date(session.expiresAt).toLocaleDateString() : "";
  const capLine = () => {
    const caps = session.plan?.caps;
    if (!caps) return "";
    const label = (name: string, value?: number | null) => (value === null ? text(name + " 不限", name + " unlimited") : typeof value === "number" ? name + " " + value : null);
    return [
      label(text("机器人", "Bots"), caps.bots),
      label(text("应用", "Apps"), caps.apps),
      label(text("任务", "Tasks"), caps.tasks),
      label(text("设备", "Devices"), caps.devices),
    ].filter(Boolean).join(" · ");
  };
  const revoke = async (id: string) => {
    setRevoking(id);
    setListError(null);
    try {
      const response = await fetch(`/api/auth/sessions/${id}`, { method: "DELETE", credentials: "same-origin" });
      if (!response.ok) throw new Error(text("撤销失败", "Could not revoke that device"));
      if (id === currentId) { location.replace("/pair"); return; }
      setRows((previous) => previous?.filter((row) => row.id !== id) ?? previous);
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : text("撤销失败", "Could not revoke that device"));
    } finally {
      setRevoking(null);
    }
  };

  const revokeOthers = async () => {
    const others = rows?.filter((row) => row.id !== currentId) ?? [];
    if (!others.length) return;
    setRevoking("all");
    setListError(null);
    try {
      await Promise.all(others.map((row) => fetch(`/api/auth/sessions/${row.id}`, { method: "DELETE", credentials: "same-origin" })));
      setRows((previous) => previous?.filter((row) => row.id === currentId) ?? previous);
    } catch {
      setListError(text("部分设备没能退出，请重试", "Some devices could not be signed out; try again"));
    } finally {
      setRevoking(null);
    }
  };

  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      // The network can be gone; the sign-in page is still the right place to land.
    }
    location.replace("/pair");
  };
  return (
    <Card title={text("账号", "Account")} subtitle={text("已登录这台服务器；手机、平板和电脑共用同一个账号。", "Signed in to this server.")}>
      <div className="mt-3 flex items-center gap-3">
        {avatar ? (
          <img src={avatar} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e7f4ee] text-[16px] font-semibold text-[#176b52]">
            {(email || session.label).slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <div className="truncate text-[14px] font-semibold text-ink">{display}</div>
          <div className="text-[12px] text-ink-secondary">{role}</div>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
        {email ? <>
          <dt className="text-ink-secondary">{text("邮箱", "Email")}</dt>
          <dd className="break-all">{email}</dd>
        </> : null}
        <dt className="text-ink-secondary">{text("设备", "Device")}</dt>
        <dd className="break-all">{session.label}</dd>
        <dt className="text-ink-secondary">{text("权限", "Role")}</dt>
        <dd>{role}</dd>
        {session.plan ? <>
          <dt className="text-ink-secondary">{text("套餐", "Plan")}</dt>
          <dd>
            {session.plan.label}
            {session.plan.endsAt ? text(" · 至 ", " · until ") + new Date(session.plan.endsAt).toLocaleDateString() : ""}
            {session.plan.daysLeft ? text(" · 剩余 " + session.plan.daysLeft + " 天", " · " + session.plan.daysLeft + " days left") : ""}
          </dd>
          {capLine() ? <>
            <dt className="text-ink-secondary">{text("额度", "Limits")}</dt>
            <dd>{capLine()}</dd>
          </> : null}
        </> : null}
        {until ? <>
          <dt className="text-ink-secondary">{text("有效期至", "Valid until")}</dt>
          <dd>{until}</dd>
        </> : null}
      </dl>
      {admin ? (
        <div className="mt-4 border-t border-hairline/30 pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[12px] font-medium text-ink-secondary">{text("登录设备", "Signed-in devices")}</div>
            {rows && rows.some((row) => row.id !== currentId) ? (
              <button type="button" disabled={revoking === "all"} onClick={() => void revokeOthers()} className="text-[12px] text-[#8d2e13] underline disabled:opacity-50">
                {text("退出其他设备", "Sign out other devices")}
              </button>
            ) : null}
          </div>
          {listError ? <p className="mt-1 text-[12px] text-[#8d2e13]">{listError}</p> : null}
          {rows === null && listFailed ? (
            <p className="mt-1 text-[12px] text-ink-secondary">
              {text("设备列表暂时加载不出来。", "Could not load the device list.")}{" "}
              <button type="button" onClick={() => { setRows(null); setListFailed(false); void (async () => { await loadSessions(() => true); })(); }} className="underline">
                {text("重试", "Retry")}
              </button>
            </p>
          ) : rows === null ? (
            <p className="mt-1 text-[12px] text-ink-secondary">{text("加载中…", "Loading…")}</p>
          ) : rows.length === 0 ? (
            <p className="mt-1 text-[12px] text-ink-secondary">{text("没有其他设备。", "No other devices.")}</p>
          ) : (
            <ul className="mt-1 divide-y divide-hairline/30">
              {rows.map((row) => (
                <li key={row.id} className="flex items-center gap-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] text-ink">
                      {row.label}{row.id === currentId ? <span className="text-ink-secondary"> · {text("此设备", "this device")}</span> : null}
                    </div>
                    <div className="truncate text-[11px] text-ink-secondary">
                      {row.email ? row.email + " · " : ""}{new Date(row.lastSeenAt).toLocaleString()}
                    </div>
                  </div>
                  {row.id !== currentId ? (
                    <button type="button" disabled={revoking === row.id || revoking === "all"} onClick={() => void revoke(row.id)} className="rounded-md px-2 py-1 text-[12px] text-[#8d2e13] hover:bg-control disabled:opacity-50">
                      {text("撤销", "Revoke")}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <button type="button" disabled={busy} onClick={() => void signOut()} className="ui-button mt-4">
        {text("退出登录", "Sign out")}
      </button>
    </Card>
  );
}
