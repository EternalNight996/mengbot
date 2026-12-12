// A turn must never wait on its MCP servers forever: a wedged server would hold the turn before it ever reaches the
// engine, where Stop has nothing to abort. The whole prepare/turnMcp chain is bounded here instead.

/** How long a turn waits for its MCP servers before starting without them. A server that misses this is not
 * mounted for the turn and is retried by the next health check; the turn itself must never wait on it. */
export const MCP_CHAIN_BOUND_MS = 8_000;

export async function boundedMcpChain<T>(run: () => Promise<T>, botId: string): Promise<T | Record<string, never>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<Record<string, never>>((resolve) => {
    timer = setTimeout(() => {
      console.log(`[turn] ${botId.slice(0, 8)} mcp chain exceeded ${MCP_CHAIN_BOUND_MS}ms, starting without it`);
      resolve({});
    }, MCP_CHAIN_BOUND_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([run(), bound]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
