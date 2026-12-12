// The MB_* switches the harness gives the agents proxy, read into the profile agents-catalog.ts lists tools for.

/** Which tools a conversation is shown, the same on every one of its turns. Presentation only: the server still
 * authenticates and scopes every call. */
export interface CatalogProfile {
  skillAuthoring: boolean;
  sharedComputers: boolean;
  voiceNotes: boolean;
  /** The picture tools: `enabled` is the whole picture capability's switch, `chat` also allows making pictures in a
   * conversation. Absent means off, so no agent sees generate_image until the person set the service up and allowed it. */
  imageGen?: { enabled: boolean; chat: boolean };
  /** An external video model is switched on and set up: generate_video is mounted. Absent means off. */
  videoGen?: { enabled: boolean };
  /** A treg key or a Cloud plan's research credential is held and this bot's research switch is on: x_search is mounted.
   * Absent means off. */
  xResearch?: boolean;
  /** As xResearch, and research works for that credential (the person's treg key, or a plan whose relay has research
   * on): research_search, research_endpoint and research_call are mounted too. Absent means off. */
  research?: boolean;
  cloudHome: boolean;
  memoryEnabled?: boolean;
  /** The section's Chief of Staff; the server refuses Chief-only tools to every other bot. */
  chief: boolean;
  /** Only for Watcher's own tool. Never written into a schema: a list that names its bot can't share a prompt cache with other bots. */
  botId: string;
  /** features.chiefEscalations: raise_escalation is mounted. */
  escalations?: boolean;
  /** A Team Cloud: message_person is mounted. */
  team?: boolean;
  /** The person's MengBot with a Chief's powers: its notification tools are mounted. */
  mengbot?: boolean;
  /** A direct chat whose bot may pick where it works (Works on is not Off and no team computer is its own): select_computer
   * is mounted, and the harness refuses a pick on any turn but a person's own message. */
  computerSelection?: boolean;
  /** A room's thread: the widget and page tools, which rooms refuse, and the wait tools, since a room holds no wait,
   * are not mounted. */
  room?: boolean;
}

/** Everything is off unless the harness says "1". */
export function catalogProfileFromEnv(env: NodeJS.ProcessEnv): CatalogProfile {
  const imageOn = env.MB_IMAGE_GEN === "1";
  return {
    skillAuthoring: env.MB_SKILL_AUTHORING_ENABLED === "1",
    sharedComputers: env.MB_SHARED_COMPUTERS_ENABLED === "1",
    voiceNotes: env.MB_VOICE_NOTES === "1",
    // The harness sets these only when the switch, the chat use and the saved credentials all allow it, so both of the
    // picture switches read the one flag: a later split into two flags keeps this shape.
    imageGen: imageOn ? { enabled: true, chat: true } : { enabled: false, chat: false },
    videoGen: { enabled: env.MB_VIDEO_GEN === "1" },
    xResearch: env.MB_X_RESEARCH === "1",
    research: env.MB_RESEARCH === "1",
    cloudHome: env.MB_CLOUD_HOME === "1",
    memoryEnabled: env.MB_MEMORY_ENABLED !== "0",
    chief: env.MB_CHIEF_OF_STAFF === "1",
    botId: env.MB_BOT_ID ?? "",
    escalations: env.MB_ESCALATIONS === "1",
    team: env.MB_TEAM_PEOPLE === "1",
    mengbot: env.MB_MENGBOT === "1",
    computerSelection: env.MB_COMPUTER_SELECTION === "1",
    room: env.MB_ROOM === "1",
  };
}
