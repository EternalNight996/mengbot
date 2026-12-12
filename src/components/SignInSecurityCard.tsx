import { useEffect, useState } from "react";

import { activeLocale } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { api, useStore, type ConfigStatus } from "@/state/store";

import { Card } from "./SettingsPrimitives";

const text = (zh: string, en: string) => (activeLocale().toLowerCase().startsWith("zh") ? zh : en);
const split = (value: string) => value.split(/[\s,]+/).map((entry) => entry.trim()).filter(Boolean);
const field = "mt-1 min-h-[64px] w-full resize-y rounded-lg border border-hairline/40 bg-card px-3 py-2 font-mono text-[12px] leading-relaxed text-ink outline-none focus:border-accent-border";

/** Who may start a sign-in on this server: accounts, and optionally the addresses they may come from. */
export function SignInSecurityCard() {
  const { state, dispatch } = useStore();
  const ownerOrAdmin = useOwnerOrAdmin();
  const [admins, setAdmins] = useState("");
  const [members, setMembers] = useState("");
  const [ips, setIps] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const list = state.config?.signIn;
    if (!list) return;
    setAdmins((list.admins ?? []).join("\n"));
    setMembers((list.members ?? []).join("\n"));
    setIps((list.ips ?? []).join("\n"));
  }, [state.config?.signIn]);

  if (!ownerOrAdmin) return null;

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const next = await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ signIn: { admins: split(admins), members: split(members), ips: split(ips) } }),
      });
      dispatch({ type: "configStatus", config: next });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : text("保存失败", "Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={text("登录与安全", "Sign-in & security")}
      subtitle={text("只有名单内的账号可以登录这台服务器；IP 留空表示不限制地址。", "Only these accounts may sign in; leave the address list empty to allow any address.")}
    >
      <label className="mt-3 block text-[12px] font-medium text-ink-secondary" htmlFor="signin-admins">
        {text("管理员邮箱（每行一个，或逗号分隔）", "Admin emails (one per line)")}
      </label>
      <textarea id="signin-admins" value={admins} onChange={(event) => { setAdmins(event.target.value); setSaved(false); }} className={field} spellCheck={false} placeholder="you@example.com" />
      <label className="mt-3 block text-[12px] font-medium text-ink-secondary" htmlFor="signin-members">
        {text("成员邮箱（@domain 表示整个域）", "Member emails (@domain allows a whole domain)")}
      </label>
      <textarea id="signin-members" value={members} onChange={(event) => { setMembers(event.target.value); setSaved(false); }} className={field} spellCheck={false} placeholder="@your-company.com" />
      <label className="mt-3 block text-[12px] font-medium text-ink-secondary" htmlFor="signin-ips">
        {text("允许的 IP（精确地址或 CIDR，每行一个；留空不限制）", "Allowed addresses (IP or CIDR, one per line; empty allows any)")}
      </label>
      <textarea id="signin-ips" value={ips} onChange={(event) => { setIps(event.target.value); setSaved(false); }} className={field} spellCheck={false} placeholder="203.0.113.9\n10.0.0.0/8" />
      {error ? <p className="mt-2 text-[12px] text-danger">{error}</p> : null}
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={busy} className="ui-button ui-button-primary">
          {busy ? text("保存中…", "Saving…") : text("保存", "Save")}
        </button>
        {saved ? <span className="text-[12px] text-ink-secondary">{text("已保存", "Saved")}</span> : null}
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
        {text("本机回环地址永远允许，避免把桌面端自己锁在门外。", "Loopback is always allowed so the desktop that runs this server cannot lock itself out.")}
      </p>
    </Card>
  );
}
