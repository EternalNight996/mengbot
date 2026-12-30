import { useMemo } from "react";

import type { Bot } from "@/state/store";
import type { SlashPlugin } from "./composer-commands";
import { mcpServersForBot, useMcpServers } from "./mcp-servers";
import { pluginDisplayName } from "./plugin-labels";

/** Enabled MCP plugins the current bot may use (loaded on demand when a # or / menu opens, then kept from the shared cache). */
export function useSlashPlugins(bot: Pick<Bot, "id" | "mcpServers"> | undefined, active: boolean): SlashPlugin[] {
  const { servers } = useMcpServers(active);
  return useMemo(() => {
    if (!bot || !servers) return [];
    return mcpServersForBot(servers, bot.mcpServers ?? null, bot.id)
      .filter((server) => !server.offFor?.includes(bot.id))
      .map((server) => {
        const displayName = pluginDisplayName(server.name);
        return { name: server.name, ...(displayName ? { displayName } : {}) };
      });
  }, [bot, servers]);
}
