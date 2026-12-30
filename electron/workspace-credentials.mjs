export const WORKSPACE_CREDENTIALS = [
  { section: "xai", field: "key", name: "xaiApiKey", env: "XAI_API_KEY" },
  { section: "box", field: "token", name: "boxToken", env: "BOX_TOKEN" },
  { section: "tts", field: "key", name: "ttsKey", env: "MB_TTS_KEY" },
  { section: "tts", field: "fishKey", name: "fishAudioKey", env: "MB_FISH_AUDIO_API_KEY" },
  { section: "tts", field: "geminiKey", name: "geminiTtsKey", env: "MB_GEMINI_API_KEY" },
  { section: "tts", field: "mossKey", name: "mossTtsKey", env: "MB_MOSS_TTS_KEY" },
  { section: "decider", field: "key", name: "jevApiKey", env: "MB_JEV_API_KEY" },
  { section: "decider", field: "openrouterKey", name: "openrouterDeciderKey", env: "MB_OPENROUTER_DECIDER_KEY" },
  { section: "decider", field: "workersAiToken", name: "workersAiToken", env: "MB_WORKERS_AI_TOKEN" },
  { section: "imageGen", field: "key", name: "openaiImageApiKey", env: "MB_OPENAI_IMAGE_KEY" },
  { section: "imageGen", field: "customApiKey", name: "customImageApiKey", env: "MB_CUSTOM_IMAGE_KEY" },
  { section: "videoGen", field: "apiKey", name: "videoGenApiKey", env: "MB_VIDEO_API_KEY" },
  { section: "live", field: "key", name: "openaiLiveKey", env: "MB_OPENAI_LIVE_KEY" },
  { section: "live", field: "volcengineKey", name: "volcengineLiveKey", env: "MB_VOLCENGINE_LIVE_KEY" },
  { section: "treg", field: "key", name: "tregApiKey", env: "MB_TREG_KEY" },
  { section: "postiz", field: "key", name: "postizApiKey", env: "MB_POSTIZ_API_KEY" },
  { section: "opencodeGo", field: "apiKey", name: "opencodeGoApiKey", env: "OPENCODE_API_KEY" },
];

/** Moves plaintext secrets into the store and deletes the field. "" never drops a stored secret: every packaged
 * credential save writes an empty tombstone to config.json. The caller persists credentials before config. */
export function migrateWorkspaceCredentials(config, credentials) {
  const nextConfig = structuredClone(config ?? {});
  const nextCredentials = { ...credentials };
  let configChanged = false;
  let credentialsChanged = false;
  for (const { section, field, name } of WORKSPACE_CREDENTIALS) {
    const home = nextConfig?.[section];
    if (!home || typeof home !== "object" || Array.isArray(home)) continue;
    if (!Object.hasOwn(home, field)) continue;
    const value = home[field];
    if (typeof value !== "string") continue;
    const secret = value.trim();
    if (secret && nextCredentials[name] !== secret) {
      nextCredentials[name] = secret;
      credentialsChanged = true;
    }
    delete home[field];
    configChanged = true;
  }
  return { config: nextConfig, credentials: nextCredentials, configChanged, credentialsChanged };
}

export function workspaceCredentialEnv(credentials) {
  const env = {};
  for (const { name, env: envName } of WORKSPACE_CREDENTIALS) {
    const value = credentials?.[name];
    if (typeof value === "string" && value) env[envName] = value;
  }
  // The MengBot account token is not a workspace credential with a config section: nothing migrates it, and it only
  // ever travels from the OS store to the local server's child environment.
  const account = credentials?.mengbotAccountToken;
  if (typeof account === "string" && account.startsWith("mb_acct_")) env.MB_ACCOUNT_TOKEN = account;
  return env;
}
