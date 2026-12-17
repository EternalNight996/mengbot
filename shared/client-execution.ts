/** Engines whose turns run inside a desktop app's own process rather than in MengBot's: the app decides the model,
 *  keeps the tools and the files, and reports back over a protocol. Every surface that says so reads THIS map, so the
 *  chat status line, the thread list and a notification cannot drift apart. */
export interface ClientExecutedEngine {
  driverKind: string;
  /** The product as a person reads it; a brand, so it is not translated. */
  client: string;
}

export const CLIENT_EXECUTED_ENGINES: Readonly<Record<string, string>> = {
  dshDesktop: "deepseek CLI · 应用内置",
  dshGui: "deepseek 桌面端",
};

/** The client that runs this engine's turns, or null for an engine MengBot runs itself. */
export function clientExecutionOf(driverKind: string | undefined): ClientExecutedEngine | null {
  if (!driverKind) return null;
  const client = CLIENT_EXECUTED_ENGINES[driverKind];
  return client ? { driverKind, client } : null;
}

/** Which clients a model choice may say it runs in, for a picker or a settings card that lists the engines. */
export function clientExecutedKinds(): string[] {
  return Object.keys(CLIENT_EXECUTED_ENGINES);
}
