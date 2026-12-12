import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Loader2, LockKeyhole, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";

import type { BitwardenCredentials, BitwardenStatus, BitwardenVault, LoginBots, LoginSummary } from "../../shared/logins";
import { t } from "@/lib/i18n";
import { addLogin, changeLogin, connectBitwarden, deleteLogin, disconnectBitwarden, grantVault, importLoginsCsv, listLogins, refreshBitwarden } from "@/lib/logins";
import { relativeTime } from "@/lib/memory";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore } from "@/state/store";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { Card } from "./SettingsPrimitives";

// Security: a row never shows the password, which no route returns.

const SOURCE_KEYS = {
  card: "settings.logins.source.card",
  settings: "settings.logins.source.settings",
  bitwarden: "settings.logins.source.bitwarden",
} as const;

const ROW_BUTTON = "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-50";

export function LoginsSettings() {
  const { state } = useStore();
  const ownerOrAdmin = useOwnerOrAdmin();
  const cn = state.config?.region === "cn";
  const bots = state.bots.map((bot) => ({ id: bot.id, name: bot.name }));
  const [logins, setLogins] = useState<LoginSummary[] | null>(null);
  const [bitwarden, setBitwarden] = useState<BitwardenStatus>({ connected: false });
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [site, setSite] = useState("");
  const [addBots, setAddBots] = useState<LoginBots>("all");
  const [addExact, setAddExact] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBots, setEditBots] = useState<LoginBots>("all");
  const [editExact, setEditExact] = useState(false);
  const [removeTotp, setRemoveTotp] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const answer = await listLogins();
      setLogins(answer.logins);
      setBitwarden(answer.bitwarden ?? { connected: false });
      setError(null);
    }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.loadError")); }
  };
  useEffect(() => { if (ownerOrAdmin) void load(); }, [ownerOrAdmin]);

  if (ownerOrAdmin === false) {
    return <Card title={t("settings.logins.title")} subtitle={t("settings.logins.adminOnly")} />;
  }

  const botNames = (value: LoginBots) => {
    if (value === "all") return t("settings.logins.allBots");
    const names = value.flatMap((id) => bots.find((bot) => bot.id === id)?.name ?? []);
    return names.length ? names.join(", ") : t("settings.logins.noBots");
  };
  const startEdit = (login: LoginSummary) => {
    setAdding(false);
    setDeleting(null);
    setRemoveTotp(false);
    setEditBots(login.bots);
    setEditExact(login.exactHost);
    setEditing(login.id);
  };
  const remove = async (id: string) => {
    if (deleting !== id) { setDeleting(id); return; }
    setBusy(true);
    try { await deleteLogin(id); setDeleting(null); await load(); }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.deleteError")); }
    finally { setBusy(false); }
  };

  return (
    <Card title={t("settings.logins.title")} subtitle={t("settings.logins.subtitle")}>
      <div className="flex flex-col gap-3" aria-busy={logins === null || busy}>
        {state.config?.cloudHome === true && <p className="text-[12px] leading-relaxed text-ink-secondary" data-logins-cloud-own>{t("settings.logins.cloudOwn")}</p>}
        {logins === null && !error && <p className="text-[12px] text-ink-secondary">{t("settings.logins.loading")}</p>}
        {logins?.length === 0 && !adding && <p className="text-[12px] leading-relaxed text-ink-secondary">{t("settings.logins.empty")}</p>}
        {!!logins?.length && (
          <ul className="divide-y divide-hairline/30" data-logins-list>
            {logins.map((login) => (
              <li key={login.id} className="flex flex-col gap-2 py-2.5" data-login-row={login.site}>
                <div className="flex min-w-0 items-start gap-2">
                  <KeyRound size={14} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-tertiary" />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span dir="ltr" className="truncate text-[13px] font-medium text-ink" title={login.site}>{login.site}</span>
                      {login.hasTotp && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-ink/[0.07] px-1.5 text-[11px] text-ink-secondary">
                          <ShieldCheck size={11} aria-hidden="true" />{t("settings.logins.twoFactor")}
                        </span>
                      )}
                    </div>
                    <div dir="auto" className="truncate text-[12px] text-ink-secondary">{login.username || t("settings.logins.noUsername")}</div>
                    {signInHostsLine(login) && <div dir="ltr" className="truncate text-[12px] text-ink-tertiary" data-login-hosts>{signInHostsLine(login)}</div>}
                    <div className="mt-0.5 text-[12px] leading-snug text-ink-tertiary">
                      {[t(SOURCE_KEYS[login.source]), botNames(login.bots),
                        login.lastUsedAt ? t("settings.logins.used", { when: relativeTime(login.lastUsedAt) }) : t("settings.logins.neverUsed")].join(" · ")}
                    </div>
                  </div>
                  {login.source !== "bitwarden" && (
                    <div className="flex shrink-0 gap-1">
                      <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => startEdit(login)}
                        aria-label={t("settings.logins.changeFor", { site: login.site })}>{t("settings.logins.change")}</button>
                      <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => void remove(login.id)}
                        aria-label={deleting === login.id ? t("settings.logins.deleteConfirm") : t("settings.logins.deleteFor", { site: login.site })}>
                        <Trash2 size={13} />{deleting === login.id ? t("settings.logins.deleteConfirm") : t("settings.logins.delete")}
                      </button>
                    </div>
                  )}
                </div>
                {editing === login.id && (
                  <div className="ms-6 rounded-lg bg-inset/60 p-3">
                    <LoginForm username={false} replacing submitLabel={t("settings.logins.saveChange")} autoFocus
                      onCancel={() => setEditing(null)}
                      onSubmit={async (fields) => {
                        await changeLogin(login.id, { password: fields.password, totp: fields.totp, removeTotp, bots: editBots, ...(editExact === login.exactHost ? {} : { exactHost: editExact }) });
                        setEditing(null);
                        await load();
                      }}>
                      {login.hasTotp && (
                        <label className="flex items-center gap-2 text-[13px] text-ink">
                          <input type="checkbox" checked={removeTotp} onChange={(event) => setRemoveTotp(event.target.checked)} />
                          {t("settings.logins.removeTotp")}
                        </label>
                      )}
                      <ExactHostChoice checked={editExact} onChange={setEditExact}
                        label={t("settings.logins.exactHostFor", { hosts: login.hosts.join(", "), site: login.site })} />
                      <LoginBotPicker value={editBots} onChange={setEditBots} bots={bots} />
                    </LoginForm>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {adding ? (
          <div className="rounded-lg bg-inset/60 p-3">
            <LoginForm site={{ value: site, onChange: setSite }} submitLabel={t("settings.logins.save")} autoFocus
              onCancel={() => setAdding(false)}
              onSubmit={async (fields) => {
                await addLogin(site, fields, addBots, addExact);
                setAdding(false);
                setSite("");
                setAddBots("all");
                setAddExact(false);
                await load();
              }}>
              <ExactHostChoice checked={addExact} onChange={setAddExact} label={t("settings.logins.exactHost")} />
              <LoginBotPicker value={addBots} onChange={setAddBots} bots={bots} />
            </LoginForm>
          </div>
        ) : (
          <button type="button" className="ui-button ui-button-md self-start" disabled={logins === null}
            onClick={() => { setEditing(null); setDeleting(null); setAdding(true); }}>
            <Plus size={14} />{t("settings.logins.add")}
          </button>
        )}
        <p className="text-[12px] leading-relaxed text-ink-tertiary">{t("settings.logins.limits")}</p>
        {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
        {cn
          ? <LocalVaultCard disabled={logins === null} onImported={load} />
          : <BitwardenConnection status={bitwarden} disabled={logins === null} bots={bots} botNames={botNames}
            onChange={async (next) => { setBitwarden(next); await load(); }} />}
      </div>
    </Card>
  );
}

/** Where a login signs in beyond its site's own pages, or that it is kept to those hosts. */
function signInHostsLine(login: LoginSummary): string | null {
  if (login.exactHost) return t("settings.logins.onlyOn", { hosts: login.hosts.join(", ") });
  const elsewhere = login.hosts.filter((host) => host !== login.site);
  return elsewhere.length ? t("settings.logins.signsInOn", { hosts: elsewhere.join(", ") }) : null;
}

function ExactHostChoice({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] leading-snug text-ink">
      <input type="checkbox" name="exactHost" className="mt-[2px]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function VaultAccess({ vault, bots, botNames, disabled, onChange }: {
  vault: BitwardenVault;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
  disabled: boolean;
  onChange: (status: BitwardenStatus) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<LoginBots>(vault.bots);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try { await onChange(await grantVault(vault.id, value)); setEditing(false); }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.bitwarden.error")); }
    finally { setBusy(false); }
  };
  return (
    <li className="flex flex-col gap-2 py-2" data-vault={vault.title}>
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-ink">{vault.title}</div>
          <div className="text-[12px] text-ink-tertiary">{t("settings.logins.bitwarden.vaultUse", { count: String(vault.items), who: botNames(vault.bots) })}</div>
        </div>
        {!editing && (
          <button type="button" className={ROW_BUTTON} disabled={disabled || busy} onClick={() => { setValue(vault.bots); setEditing(true); }}
            aria-label={t("settings.logins.bitwarden.changeVault", { vault: vault.title })}>{t("settings.logins.change")}</button>
        )}
      </div>
      {editing && (
        <div className="flex flex-col gap-2 rounded-lg bg-inset/60 p-3">
          <LoginBotPicker value={value} onChange={setValue} bots={bots} disabled={busy} />
          {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="ui-button ui-button-md" disabled={busy} onClick={() => setEditing(false)}>{t("logins.cancel")}</button>
            <button type="button" className="ui-button ui-button-md ui-button-primary" disabled={busy} onClick={() => void save()}>{t("settings.logins.saveChange")}</button>
          </div>
        </div>
      )}
    </li>
  );
}

/** The national build keeps passwords in the local vault; a CSV export is how people move in. */
function LocalVaultCard({ disabled, onImported }: { disabled: boolean; onImported: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const answer = await importLoginsCsv(await file.text());
      setResult(t("settings.logins.localVault.imported", { imported: String(answer.imported), skipped: String(answer.skipped) }));
      await onImported();
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.localVault.failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-1 flex flex-col gap-2 border-t border-hairline/30 pt-3" aria-label={t("settings.logins.localVault.title")} data-local-vault>
      <div className="text-[13px] font-medium text-ink">{t("settings.logins.localVault.title")}</div>
      <p className="text-[12px] leading-relaxed text-ink-secondary">{t("settings.logins.localVault.subtitle")}</p>
      <label className="ui-button ui-button-md inline-flex w-fit cursor-pointer items-center gap-1.5">
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
        {busy ? t("settings.logins.localVault.importing") : t("settings.logins.localVault.import")}
        <input type="file" accept=".csv,text/csv" className="sr-only" disabled={disabled || busy} onChange={(event) => void pick(event.target.files?.[0])} />
      </label>
      <p className="text-[11px] leading-relaxed text-ink-tertiary">{t("settings.logins.localVault.hint")}</p>
      {result && <p role="status" className="text-[12px] text-ink-secondary">{result}</p>}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </section>
  );
}

function BitwardenConnection({ status, disabled, bots, botNames, onChange }: {
  status: BitwardenStatus;
  disabled: boolean;
  bots: ReadonlyArray<{ id: string; name: string }>;
  botNames: (value: LoginBots) => string;
  onChange: (status: BitwardenStatus) => Promise<void>;
}) {
  const [serverUrl, setServerUrl] = useState("");
  const [email, setEmail] = useState("");
  const [masterPassword, setMasterPassword] = useState("");
  const [busy, setBusy] = useState<"connect" | "refresh" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<BitwardenStatus>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      await onChange(await work());
      if (kind === "connect") { setServerUrl(""); setEmail(""); setMasterPassword(""); }
    }
    catch (cause) { setError(cause instanceof Error && cause.message ? cause.message : t("settings.logins.bitwarden.error")); }
    finally { setBusy(null); }
  };
  const connect = (event: FormEvent) => {
    event.preventDefault();
    const credentials: BitwardenCredentials = { serverUrl: serverUrl.trim(), email: email.trim(), masterPassword };
    if (credentials.serverUrl && credentials.email && credentials.masterPassword) void run("connect", () => connectBitwarden(credentials));
  };
  const field = "min-w-0 flex-1 rounded-lg border border-hairline/60 bg-inset px-3 py-1.5 text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent disabled:opacity-60";
  return (
    <section className="mt-1 flex flex-col gap-2 border-t border-hairline/30 pt-3" aria-label={t("settings.logins.bitwarden.title")} data-bitwarden>
      <div className="text-[13px] font-medium text-ink">{t("settings.logins.bitwarden.title")}</div>
      {status.connected ? (
        <>
          <p className="text-[13px] leading-snug text-ink-secondary">
            {t("settings.logins.bitwarden.connected", { server: status.serverUrl ?? "—", email: status.email ?? "—", count: String(status.items ?? 0) })}
          </p>
          {status.error && <p role="alert" className="text-[12px] text-danger">{status.error}</p>}
          {!!status.vaults?.length && (
            <ul className="divide-y divide-hairline/30" aria-label={t("settings.logins.bitwarden.vaults")}>
              {status.vaults.map((vault) => <VaultAccess key={vault.id} vault={vault} bots={bots} botNames={botNames} disabled={disabled} onChange={onChange} />)}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ui-button ui-button-md" disabled={disabled || busy !== null} onClick={() => void run("refresh", refreshBitwarden)}>
              {busy === "refresh" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{t("settings.logins.bitwarden.refresh")}
            </button>
            <button type="button" className="ui-button ui-button-md" disabled={disabled || busy !== null} onClick={() => void run("disconnect", disconnectBitwarden)}>
              {t("settings.logins.bitwarden.disconnect")}
            </button>
          </div>
        </>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={connect}>
          <p className="text-[12px] leading-relaxed text-ink-secondary">{t("settings.logins.bitwarden.guide")}</p>
          <div className="flex flex-wrap gap-2">
            <input name="bitwardenServerUrl" type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048} value={serverUrl}
              onChange={(event) => setServerUrl(event.target.value)} disabled={disabled || busy !== null}
              aria-label={t("settings.logins.bitwarden.serverUrl")} placeholder={t("settings.logins.bitwarden.serverUrlPlaceholder")} className={field} />
            <input name="bitwardenEmail" type="email" autoComplete="username" spellCheck={false} maxLength={320} value={email}
              onChange={(event) => setEmail(event.target.value)} disabled={disabled || busy !== null}
              aria-label={t("settings.logins.bitwarden.email")} placeholder={t("settings.logins.bitwarden.email")} className={field} />
            <input name="bitwardenMasterPassword" type="password" autoComplete="current-password" maxLength={1024} value={masterPassword}
              onChange={(event) => setMasterPassword(event.target.value)} disabled={disabled || busy !== null}
              aria-label={t("settings.logins.bitwarden.masterPassword")} placeholder={t("settings.logins.bitwarden.masterPassword")} className={field} />
            <button type="submit" className="ui-button ui-button-md ui-button-primary" disabled={disabled || busy !== null || !serverUrl.trim() || !email.trim() || !masterPassword}>
              {busy === "connect" && <Loader2 size={13} className="animate-spin" />}{t("settings.logins.bitwarden.connect")}
            </button>
          </div>
        </form>
      )}
      <p className="flex items-start gap-1 text-[12px] leading-snug text-ink-tertiary">
        <LockKeyhole size={11} aria-hidden="true" className="mt-[3px] shrink-0" /> {t("settings.logins.bitwarden.note")}
      </p>
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </section>
  );
}