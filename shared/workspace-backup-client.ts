// Exact app-owned browser state that belongs in an encrypted full backup.
// Never include cookies, authentication tokens, connection caches or unknown keys.
export const WORKSPACE_BACKUP_CLIENT_KEYS = [
  "mengbot-drafts",
  "mengbot-draft-attachments",
  "mengbot-draft-send-ids",
  "mengbot-draft-channel-modes",
  "mengbot-skin",
  "mengbot-show-threads",
  "mengbot-show-run-card",
  "mengbot-send-key",
  "mengbot-color-user-bubbles",
  "mengbot-chat-width",
  "mengbot.sidebarDensity",
  "mengbot.sidebarToolsLayout",
  "mengbot.sidebarCollapsedSections.v1",
  "mengbot.sidebarSectionOrder.v1",
  "mengbot-analytics-opt-out",
  "mengbot.remote-voice.v1",
] as const;

export type WorkspaceBackupClientState = Partial<Record<(typeof WORKSPACE_BACKUP_CLIENT_KEYS)[number], string>>;
