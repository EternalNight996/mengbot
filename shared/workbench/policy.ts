/**
 * Pure workbench tool policy: official task declarations -> an effective MengBot ToolScope.
 *
 * Boundary of the guarantee: a workbench constrains what the `agents` MCP server may do for the
 * binding. Only the declared media actions (`generate_image`, `generate_video`, `send_voice_note`)
 * are allowed there; every other agents action and every other MCP server is denied. Engine-native
 * tools stay with the engine's existing approval/host policy (the compiled scope keeps `native:*`),
 * which is also what lets MCP-only engines accept the policy at all.
 */
import { WORKBENCH_HOST_TOOLS } from "./host.ts";
import { allowsTool, parseToolScope, type ToolIdentity, type ToolScope } from "../tool-scope.ts";

/** Native capabilities are not narrowed by a workbench; they remain under the engine's own policy. */
export const WORKBENCH_NATIVE_SELECTOR = "native:*";

export type CompiledWorkbenchScope = { ok: true; scope: ToolScope } | { ok: false; error: string };

/**
 * Compiles the tools an official workbench task declares into a ToolScope.
 *
 * Only selectors declared in WORKBENCH_HOST_TOOLS are accepted: an unknown or malformed selector
 * fails closed instead of being passed through as an allow rule. An empty declaration is a
 * chat-only role: the scope then allows no agents action at all.
 */
export function compileWorkbenchToolScope(declaredTools: unknown): CompiledWorkbenchScope {
  if (!Array.isArray(declaredTools)) return { ok: false, error: "Workbench tools must be a list." };
  if (declaredTools.length > WORKBENCH_HOST_TOOLS.length) return { ok: false, error: "Workbench declared more tools than the host offers." };
  const allow: string[] = [WORKBENCH_NATIVE_SELECTOR];
  const known = new Set(WORKBENCH_HOST_TOOLS.map((tool) => tool.selector as string));
  for (const candidate of declaredTools) {
    if (typeof candidate !== "string" || !known.has(candidate)) {
      return { ok: false, error: `Workbench requested a tool the host does not expose: ${String(candidate)}` };
    }
    if (!allow.includes(candidate)) allow.push(candidate);
  }
  return { ok: true, scope: { allow } };
}

function identityOf(selector: string): ToolIdentity | undefined {
  if (selector === "native:*") return { kind: "native", name: "*" };
  if (selector.startsWith("native:")) return { kind: "native", name: selector.slice(7) };
  const rest = selector.slice(4);
  const separator = rest.indexOf(":");
  if (separator < 0) return undefined;
  return { kind: "mcp", server: rest.slice(0, separator), name: rest.slice(separator + 1) };
}

export type ConjoinedScope = { ok: true; scope: ToolScope | undefined } | { ok: false; error: string };

/**
 * Conjoins a bot's persisted tool selection with a required (workbench) scope.
 *
 * - undefined on either side adds no restriction; both undefined stays undefined (inherit).
 * - allow is intersected (a tool must be allowed by both), deny is unioned, deny always wins.
 * - the required side is a host-compiled scope whose MCP selectors are exact tool names.
 * - either side being present but invalid fails closed: the caller must refuse the turn, never fall back to "inherit".
 *
 * Pure: never writes back to bot.toolScope.
 */
export function conjoinToolScopes(base: unknown, required: unknown): ConjoinedScope {
  const parsedBase = parseToolScope(base);
  if (!parsedBase.ok) return { ok: false, error: "The bot's tool selection is invalid." };
  const parsedRequired = parseToolScope(required);
  if (!parsedRequired.ok) return { ok: false, error: "The workbench tool policy is invalid." };
  const first = parsedBase.scope;
  const second = parsedRequired.scope;
  if (second === undefined) return { ok: true, scope: first };
  if (first === undefined) return { ok: true, scope: second };

  let allow: string[] | undefined;
  if (first.allow === undefined && second.allow === undefined) allow = undefined;
  else if (first.allow === undefined) allow = [...second.allow!];
  else if (second.allow === undefined) allow = [...first.allow];
  else {
    allow = [];
    for (const selector of second.allow) {
      if (selector === WORKBENCH_NATIVE_SELECTOR) {
        // Required native:* means "whatever native tools the bot may use": keep the bot's own native grants
        // instead of testing the literal wildcard against them (which would drop a narrowed native list).
        allow.push(...first.allow.filter((base) => base.startsWith("native:")));
        continue;
      }
      const identity = identityOf(selector);
      // Wildcard MCP grants on the required side cannot be intersected exactly; refuse rather than widen.
      if (!identity || (identity.kind === "mcp" && identity.name === "*")) {
        return { ok: false, error: "The workbench tool policy must name explicit tools." };
      }
      if (allowsTool(first, identity)) allow.push(selector);
    }
  }

  const deny = [...new Set([...(first.deny ?? []), ...(second.deny ?? [])])];
  if (allow !== undefined) {
    const denyOnly: ToolScope | undefined = deny.length ? { deny } : undefined;
    allow = allow.filter((selector) => {
      // native:* is a wildcard grant, not a tool name: a concrete native deny (native:bash) is applied by
      // the gate per call, so it must not remove the whole native allowance here.
      if (selector === WORKBENCH_NATIVE_SELECTOR || selector === "native:*") return true;
      const identity = identityOf(selector);
      return identity !== undefined && allowsTool(denyOnly, identity);
    });
    allow = [...new Set(allow)];
  }
  const scope: ToolScope = {};
  if (allow !== undefined) scope.allow = allow;
  if (deny.length) scope.deny = deny;
  return { ok: true, scope };
}
