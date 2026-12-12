import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import type { MarketTemplateEntry } from "../../shared/market-templates";

/**
 * 市场条目的完整内容，弹窗里读。
 *
 * 内容来自市场自己的包（`entry.installUrl`，形如 /files/packages/zh/<id>.md）：那份 .md 既有 frontmatter
 * （tagline / 作者 / 许可证 / 产出 / 上手分钟数），也有正文。它同时是安装时喂给导入器的文件，所以这里看到的就是
 * 装进来会得到什么，不会两处走样。
 *
 * 没有包地址的条目（应用、MCP）不猜：正文区改成"到市场页面看"，并给出那个页面。
 */

/** 只从市场自己的域名读文档：包地址来自目录数据，不该让目录把客户端带去任意站点。 */
export function marketDocUrl(installUrl: string | null | undefined): string | null {
  const raw = (installUrl ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (!/(^|\.)market\.mengbot\.(vip|com\.cn)$/i.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** `---` 之间那几行，够显示卡片说不完的部分；其余原样当正文。 */
export interface MarketDoc {
  front: Record<string, string>;
  body: string;
}

export function parseMarketDoc(text: string): MarketDoc {
  const source = (text ?? "").replace(/^\uFEFF/, "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { front: {}, body: source.trim() };
  const front: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line.trim());
    if (pair) front[pair[1]] = pair[2].trim();
  }
  return { front, body: source.slice(match[0].length).trim() };
}

/**
 * 同一个路径的另一个域名：`mengbot.com.cn` 在备案完成前没有 A 记录，而目录数据里两种域名都可能出现。
 * 只在第一次真的失败后才试它，不预判哪个能用。
 */
export function marketDocFallbackUrl(docUrl: string | null): string | null {
  if (!docUrl) return null;
  try {
    const url = new URL(docUrl);
    if (/\.mengbot\.com\.cn$/i.test(url.hostname)) {
      url.hostname = url.hostname.replace(/\.mengbot\.com\.cn$/i, ".mengbot.com.cn");
      return url.toString();
    }
    if (/\.mengbot\.vip$/i.test(url.hostname)) {
      url.hostname = url.hostname.replace(/\.mengbot\.vip$/i, ".mengbot.com.cn");
      return url.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function MarketEntryDialog({ entry, onClose, onAdd }: {
  entry: MarketTemplateEntry;
  onClose: () => void;
  /** 装上它：与卡片上的按钮同一条路。 */
  onAdd?: () => void;
}) {
  const docUrl = useMemo(() => marketDocUrl(entry.installUrl), [entry.installUrl]);
  const [state, setState] = useState<{ phase: "loading" | "ready" | "failed"; text: string }>({ phase: docUrl ? "loading" : "failed", text: "" });

  useEffect(() => {
    if (!docUrl) return;
    let live = true;
    void (async () => {
      // 先读目录给的那个域名；失败再试同路径的另一域名（备案期间 .com.cn 没有 A 记录）。
      const fallback = marketDocFallbackUrl(docUrl);
      for (const candidate of [docUrl, fallback]) {
        if (!candidate) continue;
        try {
          const response = await fetch(candidate);
          if (!response.ok) continue;
          const text = await response.text();
          if (live) setState({ phase: "ready", text });
          return;
        } catch {
          // 换下一个候选
        }
      }
      if (live) setState({ phase: "failed", text: "" });
    })();
    return () => { live = false; };
  }, [docUrl]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const doc = useMemo(() => (state.phase === "ready" ? parseMarketDoc(state.text) : null), [state]);
  const tagline = doc?.front.tagline || entry.summary || "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 md:p-8"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={entry.title} data-market-doc={entry.id}
        className="flex max-h-[86vh] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl">
        <header className="flex items-start gap-3 border-b border-hairline/40 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-[16px] font-semibold leading-6 text-ink">{entry.title}</h2>
            {tagline && <p className="mt-1 break-words text-[13px] leading-5 text-ink-secondary">{tagline}</p>}
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-tertiary">
              {entry.category && <span>{entry.category}</span>}
              {doc?.front.author && entry.author && <span>{entry.author}</span>}
              {doc?.front.license && <span>{t("marketHub.docLicense", { license: doc.front.license })}</span>}
              {doc?.front.setupMinutes && <span>{t("marketHub.docSetup", { minutes: doc.front.setupMinutes })}</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("chat.error.dismiss")}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-raised hover:text-ink">
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {state.phase === "loading" && <p className="text-[13px] text-ink-tertiary">{t("marketHub.docLoading")}</p>}
          {state.phase === "failed" && (
            <p className="text-[13px] text-ink-secondary">
              {docUrl ? t("marketHub.docFailed") : t("marketHub.docNoPackage")}
            </p>
          )}
          {doc && (
            <div className="market-doc text-[13px] leading-[1.6] text-ink-secondary">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{doc.body}</ReactMarkdown>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-hairline/40 px-5 py-3">
          <button type="button" onClick={() => { void openExternalLink(entry.detailUrl); }}
            className="flex h-8 items-center rounded-full px-3 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink">
            {t("marketHub.docOpenPage")}
          </button>
          {onAdd && (
            <button type="button" onClick={onAdd} data-market-doc-add
              className="flex h-8 items-center rounded-full bg-accent px-4 text-[12px] font-medium text-white hover:brightness-110">
              {t("marketHub.add")}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
