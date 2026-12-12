const refused = new Set<string>();

export function lacksAdminScope(cause: unknown): boolean {
  const error = Object(cause) as { status?: unknown; message?: unknown; rawMessage?: unknown };
  if (error.status !== 403) return false;
  // ApiError keeps the server's untranslated words in rawMessage (src/state/api.ts); `message` may already be a
  // translation, which never contains this English phrase.
  if (typeof error.rawMessage === "string") return error.rawMessage.includes("lacks the admin scope");
  return typeof error.message === "string" && error.message.includes("lacks the admin scope");
}

/** Asks for `route` until the server says this session lacks the admin scope; from then on answers `refusedAnswer`
 * without asking again. */
export async function unlessRefused<T>(route: string, request: () => Promise<T>, refusedAnswer: T): Promise<T> {
  if (refused.has(route)) return refusedAnswer;
  try {
    return await request();
  } catch (cause) {
    if (!lacksAdminScope(cause)) throw cause;
    refused.add(route);
    return refusedAnswer;
  }
}
