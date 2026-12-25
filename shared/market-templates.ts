// The three template libraries the desktop app's Templates panel reads from the
// market, and the addresses the panel opens for them. One contract for the
// server's market reads (server/market-templates.ts) and the renderer's panel,
// so a new library is a change here, not in two places.
//
// The market publishes each library as its own item type: teams are whole teams,
// workflows are multi-role packs, staff are single employees, and skills are the
// market's skill cards. The Templates panel shows the first three as
// 团队模版 / 工作流模版 / 员工模版; the Skills panel shows the skill library.

/** The market's own page for each library; the panel never builds a path itself. */
export const MARKET_SITE_URL = "https://market.mengbot.com.cn";

import type { MarketMcpInstallRecipe } from "./market-mcp.ts";
export {
  isMarketMcpPlaceholder,
  marketMcpInputFields,
  normalizeMarketMcpInstall,
  type MarketMcpInputField,
  type MarketMcpInstallRecipe,
  type MarketMcpOAuthRecipe,
  type MarketMcpRemoteInstallRecipe,
  type MarketMcpStdioInstallRecipe,
  type MarketMcpTransport,
  type MarketMcpValueSpec,
} from "./market-mcp.ts";

/** The storefront itself, for the toolbar's fixed Market entry. */
export const MARKET_URL = `${MARKET_SITE_URL}/`;

/** The item types the market API keys each library by. */
export const MARKET_TEMPLATE_KINDS = ["teams", "workflows", "staff"] as const;

export type MarketTemplateKind = (typeof MARKET_TEMPLATE_KINDS)[number];

export function isMarketTemplateKind(value: unknown): value is MarketTemplateKind {
  return typeof value === "string" && (MARKET_TEMPLATE_KINDS as readonly string[]).includes(value);
}

/** Every library the app lists from the market: the three template kinds, skills, and the apps the market lists
 * (whose ids are the connector slugs the App panel connects). */
export const MARKET_LIBRARY_KINDS = [...MARKET_TEMPLATE_KINDS, "skills", "apps", "mcp"] as const;

export type MarketLibraryKind = MarketTemplateKind | "skills" | "apps" | "mcp";

export function isMarketLibraryKind(value: unknown): value is MarketLibraryKind {
  return typeof value === "string" && (MARKET_LIBRARY_KINDS as readonly string[]).includes(value);
}

/** The market page that lists one library. */
export function marketLibraryPageUrl(kind: MarketLibraryKind): string {
  return `${MARKET_SITE_URL}/${kind}/`;
}

/** The market page that lists one template library (kept for the Templates panel's three tabs). */
export function marketTemplatePageUrl(kind: MarketTemplateKind): string {
  return marketLibraryPageUrl(kind);
}

/** One member of a team or a workflow pack: the card's stacked avatars are these people, not a kind icon. */
export interface MarketTemplateMember {
  /** The role's name, e.g. 学习规划师. */
  name: string;
  /** The market's absolute avatar URL for this member; empty when the pack names none. */
  avatar: string;
  /** A single emoji the market uses when there is no avatar file. */
  emoji: string;
  /** The member's own colour, for the avatar's background. */
  color: string;
}

/** One item as the market lists it: a template or a skill. Nothing here is trusted beyond the shape. */
export interface MarketTemplateEntry {
  /** The market item's id; for a team the team's slug, for a skill the publisher's namespace and the skill's slug. */
  id: string;
  title: string;
  summary: string;
  category: string;
  tags: string[];
  /** The publisher the market names, when it names one. */
  author: string;
  /** The market's own page for this template: the only place a person can read it in full. */
  detailUrl: string;
  /** The install package the page offers, when it names one. */
  installUrl: string | null;
  featured: boolean;
  /** This build's version: the console's label, the item's own, or the day it went up. "" when the market names none. */
  version: string;
  /** The people inside a team or workflow pack (empty for a single employee, a skill or an app). A card with two or
   * more draws them stacked, so a workflow never reads as one employee. */
  members: MarketTemplateMember[];
  /** For a market plugin (kind mcp): how to start or reach its MCP server. Absent when the market sent no valid, safe
   * recipe; the panel then never pretends it can install the entry and offers manual setup instead. */
  install?: MarketMcpInstallRecipe;
}

/** One library, with the market's own count so a cut-off list still says how many exist. */
export interface MarketTemplateList {
  format: "mengbot.templates";
  version: 1;
  kind: MarketLibraryKind;
  total: number;
  items: MarketTemplateEntry[];
}
