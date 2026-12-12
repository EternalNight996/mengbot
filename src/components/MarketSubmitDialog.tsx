import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, X } from "lucide-react";
import { Select } from "./Select";

import { showToast } from "@/lib/toast";

const KINDS = [
  ["skills", "技能"],
  ["apps", "应用"],
  ["mcp", "MCP"],
  ["teams", "团队模板"],
  ["workflows", "工作流模板"],
  ["staff", "员工模板"],
] as const;
type Kind = (typeof KINDS)[number][0];

interface FormState {
  type: Kind;
  id: string;
  title: string;
  category: string;
  summary: string;
  detail: string;
  tags: string;
  path: string;
  homepage: string;
  endpoint: string;
  members: string;
  steps: string;
  role: string;
  url: string;
}

const EMPTY: FormState = {
  type: "skills", id: "", title: "", category: "", summary: "", detail: "", tags: "",
  path: "", homepage: "", endpoint: "", members: "", steps: "", role: "", url: "",
};

/** What each type needs besides the shared fields; the pay API enforces the same set. */
const TYPE_FIELD: Record<Kind, { key: keyof FormState; label: string; placeholder: string; multiline?: boolean }> = {
  skills: { key: "path", label: "技能入口 / 文件路径", placeholder: "skills/daily-standup/SKILL.md 或入口命令" },
  apps: { key: "homepage", label: "官网 / 应用主页", placeholder: "https://..." },
  mcp: { key: "endpoint", label: "MCP 服务地址或启动命令", placeholder: "npx -y @scope/server 或 https://..." },
  teams: { key: "members", label: "成员 / 角色（逗号分隔，至少 2 个）", placeholder: "负责人, 研究员, 写手" },
  workflows: { key: "steps", label: "工作流步骤（每行一步，至少 2 步）", placeholder: "接收需求\n拆解任务\n汇总交付", multiline: true },
  staff: { key: "role", label: "岗位职责 / 提示词", placeholder: "这个员工负责什么、怎么做事。", multiline: true },
};

function Field({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-ink-secondary">{label}</span>{children}</label>;
}

const inputClass = "h-9 w-full rounded-lg border border-hairline/60 bg-card px-3 text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent";

/** Submit a market item from inside the app. The Cloud token stays in Electron main; this form only sends fields. */
export function MarketSubmitDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Record<string, unknown> | null }): ReactNode {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) return;
    const payload = initial?.payload && typeof initial.payload === "object" ? initial.payload as Record<string, unknown> : {};
    setForm({
      ...EMPTY,
      type: (typeof initial?.type === "string" ? initial.type : EMPTY.type) as Kind,
      id: String(payload.id ?? ""),
      title: String(initial?.title ?? ""),
      category: String(payload.category ?? ""),
      summary: String(initial?.summary ?? ""),
      detail: String(payload.detail ?? ""),
      tags: Array.isArray(payload.tags) ? payload.tags.join(", ") : "",
      path: String(payload.path ?? ""),
      homepage: String(payload.homepage ?? ""),
      endpoint: String(payload.endpoint ?? ""),
      members: Array.isArray(payload.members) ? payload.members.join(", ") : "",
      steps: Array.isArray(payload.steps) ? payload.steps.join("\n") : "",
      role: String(payload.role ?? ""),
      url: String(payload.sourceUrl ?? ""),
    });
    setError("");
    setDone("");
    setFile(null);
    setBusy(false);
    void window.ogb?.cloudAccount?.state?.().then((account) => {
      if (account?.status === "connected") setEmail(account.account?.email ?? "");
    }).catch(() => {});
  }, [open, initial]);

  if (!open) return null;

  const update = (key: keyof FormState, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const typeField = TYPE_FIELD[form.type];

  const submit = async () => {
    if (busy) return;
    const fields: Record<string, unknown> = {
      id: form.id.trim(),
      category: form.category.trim(),
      detail: form.detail.trim(),
      tags: form.tags.split(/[,，]/u).map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
    };
    const value = String(form[typeField.key] ?? "").trim();
    if (form.type === "teams") fields.members = value.split(/[,，、]/u).map((entry) => entry.trim()).filter(Boolean);
    else if (form.type === "workflows") fields.steps = value.split(/\n+/u).map((entry) => entry.trim()).filter(Boolean);
    else fields[typeField.key] = value;
    if (form.url.trim()) fields.sourceUrl = form.url.trim();

    if (!/^[a-z0-9][a-z0-9._-]*$/iu.test(String(fields.id))) return setError("条目 ID 只能包含字母、数字、点、下划线和短横线。");
    if (!form.title.trim() || form.title.trim().length < 4) return setError("标题至少 4 个字。");
    if (!fields.category) return setError("请填写分类。");
    if (form.summary.trim().length < 10) return setError("摘要至少 10 个字。");
    if (form.detail.trim().length < 20) return setError("详细说明至少 20 个字。");
    if (!value) return setError("请填写" + typeField.label + "。");
    if (form.type === "teams" && (fields.members as string[]).length < 2) return setError("请至少填写 2 个成员 / 角色。");
    if (form.type === "workflows" && (fields.steps as string[]).length < 2) return setError("请至少填写 2 步工作流步骤。");
    let files: Array<{ name: string; type: string; data: string }> | undefined;
    if (file) {
      if (file.size > 4 * 1024 * 1024) return setError("单个文件不能超过 4 MB。");
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("读取文件失败"));
        reader.readAsDataURL(file);
      }).catch(() => "");
      if (!data) return setError("读取文件失败。");
      files = [{ name: file.name, type: file.type || "application/octet-stream", data }];
    }
    const bridge = window.ogb?.cloudAccount;
    if (!bridge?.submitMarketItem) return setError("当前客户端版本不支持内部投稿，请更新 MengBot。");
    setBusy(true);
    setError("");
    try {
      const result = await bridge.submitMarketItem({
        type: form.type,
        title: form.title.trim(),
        summary: form.summary.trim(),
        payload: fields,
        ...(files ? { files } : {}),
      });
      if (result.outcome === "submitted") {
        setDone("已提交" + (result.id ? "，编号 " + result.id : "") + "。审核通过后会出现在商城里。");
        showToast("投稿已提交，等待审核");
        return;
      }
      if (result.outcome === "signed-out") setError("登录已失效，请先在客户端重新登录。");
      else setError(result.outcome === "duplicate" ? (result.message || "标题已存在，请换一个。") : (result.message || "投稿失败，请稍后再试。"));
    } catch {
      setError("投稿失败，请稍后再试。");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="market-submit-title" className="flex max-h-[min(820px,calc(100dvh-2rem))] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-hairline/40 px-6 py-4">
          <div>
            <h2 id="market-submit-title" className="text-[17px] font-semibold text-ink">投稿到 MengBot 商城</h2>
            <p className="mt-1 text-[12px] text-ink-secondary">使用当前账号 {email || "…"} 投稿；审核通过后才会出现在商城里。</p>
          </div>
          <button type="button" aria-label="关闭" disabled={busy} onClick={onClose} className="rounded-lg p-1.5 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-40"><X size={18} /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="类型 *"><Select value={form.type} onChange={(event) => update("type", event.target.value)} className="w-full">{KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
            <Field label="条目 ID *"><input value={form.id} onChange={(event) => update("id", event.target.value)} placeholder="daily-standup" className={inputClass} /></Field>
          </div>
          <Field label="标题 *"><input value={form.title} onChange={(event) => update("title", event.target.value)} maxLength={120} className={inputClass} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="分类 *"><input value={form.category} onChange={(event) => update("category", event.target.value)} maxLength={40} placeholder="运营 / 开发工具" className={inputClass} /></Field>
            <Field label="标签"><input value={form.tags} onChange={(event) => update("tags", event.target.value)} maxLength={120} placeholder="逗号分隔" className={inputClass} /></Field>
          </div>
          <Field label="一句话摘要 *"><textarea value={form.summary} onChange={(event) => update("summary", event.target.value)} rows={2} maxLength={600} placeholder="至少 10 个字" className="w-full rounded-lg border border-hairline/60 bg-card px-3 py-2 text-[13px] text-ink outline-none focus:border-accent" /></Field>
          <Field label="详细说明 *"><textarea value={form.detail} onChange={(event) => update("detail", event.target.value)} rows={4} maxLength={4000} placeholder="安装方式、适用场景、依赖、注意事项，至少 20 个字。" className="w-full rounded-lg border border-hairline/60 bg-card px-3 py-2 text-[13px] text-ink outline-none focus:border-accent" /></Field>
          <Field label={typeField.label + " *"}>{typeField.multiline
            ? <textarea value={String(form[typeField.key])} onChange={(event) => update(typeField.key, event.target.value)} rows={3} placeholder={typeField.placeholder} className="w-full rounded-lg border border-hairline/60 bg-card px-3 py-2 text-[13px] text-ink outline-none focus:border-accent" />
            : <input value={String(form[typeField.key])} onChange={(event) => update(typeField.key, event.target.value)} placeholder={typeField.placeholder} className={inputClass} />}</Field>
          <Field label="来源 / 安装链接"><input value={form.url} onChange={(event) => update("url", event.target.value)} placeholder="可选，https://..." className={inputClass} /></Field>
          <Field label="资产文件（可选，≤4 MB）"><input type="file" accept=".md,.zip,.json,.yaml,.yml,.txt,.png,.jpg,.jpeg,.webp,.svg" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="w-full text-[12px] text-ink-secondary" /></Field>
          <p className="rounded-lg bg-raised/60 px-3 py-2 text-[12px] leading-relaxed text-ink-secondary">授权范围：以当前账号投稿、查看审核状态。仅本次提交使用，不上传本地文件。</p>
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
          {done && <p role="status" className="flex items-center gap-1.5 text-[13px] text-success"><Check size={14} />{done}</p>}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-hairline/40 px-6 py-4">
          <button type="button" disabled={busy} onClick={onClose} className="h-9 rounded-lg px-4 text-[13px] text-ink-secondary hover:bg-raised disabled:opacity-40">取消</button>
          {!done && <button type="button" disabled={busy} onClick={() => void submit()} className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-medium text-accent-ink disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : null}授权并提交</button>}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
