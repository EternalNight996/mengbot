// Import first: every language but English, so a server line reads in the reader's language from the first turn.
import "./server-line-packs.ts";
import { reserveGmailDrafts } from "./gmail-draft-policy.ts";


import { randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { rm as removeDirectory } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { TOOL_RESULT_MAX_CHARS } from "./tool/tool-results.ts";
import { join } from "node:path";

import { z } from "zod";


import { compactionReading } from "./context/context-budget.ts";




import { sharedComputerOperation } from "./shared/shared-computers.ts"; import { lentScreenResult } from "./lent/lent-screen-guidance.ts"; 
import { cloudHomeLendingRefusal } from "./cloud/cloud-lending.ts";   import { createPlacesElsewhereRoutes } from "./routes/places-elsewhere.ts";  import { startCloudHomeConnectedApps, stopCloudHomeConnectedApps } from "./cloud/cloud-connected-apps.ts";   import { createTeamConnectionRoutes } from "./routes/team-connections.ts";


 import { type CoordinateBotsCall, type Coordinator, type HandoffOptions, type HandoffView } from "./coordinator.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
   import { workThreadFor } from "./host/work-thread.ts"; import { anyCardLive } from "./host/resumable-cards.ts";  import { isMcpSignInCard } from "./host/mcp-sign-in-cards.ts";
import { assertRequestTarget, guardedRequestPath, requestConflict, requestNeedsInput } from "./guarded-requests.ts";
import { botAvatarUrlFromStoredPath } from "../shared/bot-avatar.ts";
import { parseWorkMode } from "../shared/work-mode.ts";
import { nativeCodingPromptForDriver } from "../shared/work-mode-tools.ts";
import { BOT_PROFILE_LIMITS } from "../shared/bot-profile.ts";
import { CLOUD_COMPUTER_BUSY_ERROR } from "../shared/computer-contention.ts";
import { failedTurnTool } from "../shared/failed-turn.ts";
import { assistantTranscript, errorTranscript } from "../shared/client-cancel.ts"; import { PersonStops, stoppedTurnRow } from "./person/person-stops.ts"; 
import { phonePairingLink } from "../shared/pairing-link.ts"; 
import { canWorkOnCloud } from "../shared/cloud-computer.ts";
import { approvalModeFor, isEmergencyApprovalDowngrade, isApprovalMode, setDefaultApprovalMode, type ApprovalMode } from "../shared/approval-mode.ts";

import { escapeAttribute } from "../src/lib/composer-attachments.ts";
import { isPendingSignInRequest, normalizeSignInSite, signInOutcome, signInResumePrompt } from "../shared/sign-in-request.ts";


 import { THIS_COMPUTER } from "./host/person-languages.ts"; import { conversationLanguage, serverLine, setConversationLanguage } from "./server-lines.ts";

import { approvalHeldNote, approvalHeldReason, autoVerdict, deliverFullAccessApproval, undeliveredApprovalTool } from "./auto/auto-approve.ts"; import { readsOwnFiles } from "./own/own-file-reads.ts";
import { bindSafetyFloor, denyAtSafetyFloor, heldAtSafetyFloor } from "./safety/safety-floor-gate.ts";
import { commandAllowlistCandidate } from "./command-allowlist.ts";
import { providerMcpTool, providerToolAllowKey } from "./provider/provider-tool-allow.ts";
import type { CommandAllowlistResponse } from "../shared/command-allowlist.ts";
import { claudeAccountInfo } from "./claude/claude-accounts.ts";
import { BrowserCleanupCoordinator, requireBrowserCleanupAcknowledged } from "./browser/browser-lifecycle-cleanup.ts";
import { DESKTOP_PRIVATE_PHONE_KEY_KIND, DESKTOP_PRIVATE_PHONE_KEY_MESSAGE, DESKTOP_PRIVATE_TOKEN_KIND, desktopPrivateSyncAckMessage, desktopPrivateSyncRequestMessage } from "../shared/runtime/desktop-private-sync.mjs";

import { commandReceipt } from "./commands.ts";
import { digestPromptLine } from "./digest.ts";
import { appendDecision, bindDecisionRetention, decisionRetentionDays, flushDecisionLog, pruneDecisions, withDecisionActor } from "./decision-log.ts";
import { inMyFolderCwd, validateBotCwd } from "./bot/bot-cwd.ts";
import { ATTACHMENTS_DIR, attachmentExists, deleteAttachment, keptAttachmentNames, offerAttachmentClear, saveAudio, saveImage } from "./attachments.ts";
import { messageAttachmentName } from "./message/message-file.ts";
import { avatarGenerationRequestSchema, generateAvatarImage } from "./avatar-image.ts";
import { fitsOnOneLine, parseBotProfilePatch } from "./bot/bot-profile.ts";
  import { COMPUTER_JOURNAL_PATH } from "./saved-steps/saved-steps.ts";

import { parseConversationTurnTimeout } from "./room/room-turn-timeout.ts";

import { applyHoldDirective, classifyHoldDirective } from "./room/room-holds.ts";
import { createPersonStop } from "./host/person-stop.ts"; import { createTurnOrder } from "./host/turn-order.ts";  import { parkGeneratedMedia, settleParkedFiles } from "./host/turn-attachments.ts"; import type { DirectSendInput, DirectSendReceipt } from "./direct/direct-send.ts";

import { pickComputer } from "./computer/computer-selection.ts";
import * as boat from "./boat.ts"; 
import { cloudComputerRpc } from "./cloud/cloud-computer-tools.ts";
import { chartRenderer, compileChart, dataEngine, validateVegaLite } from "./data/deps.ts";

import { DATA_INTERNAL_MCP_PATH, dataRpc } from "./data/rpc.ts";

import { HIGHLEVEL_INTERNAL_MCP_PATH } from "./highlevel/rpc.ts";

import { createHighLevelRoutes } from "./routes/highlevel.ts"; import { createEmailRoutes } from "./routes/email.ts"; import { EMAIL_INTERNAL_MCP_PATH } from "./email/host.ts";  import { createPostizRoutes } from "./routes/postiz.ts"; import { createPostiz } from "./postiz/service.ts";


import { PHONE_INTERNAL_MCP_PATH } from "./phones/rpc.ts";
import { isLongPollPath } from "./routes/phones.ts";
import { createDataRoutes } from "./data/routes.ts";
import { DataSheetRegistry } from "./data/sheet.ts";
import { DataFailure } from "./data/types.ts";
import { teamComputerOwner } from "./team/team-computers.ts";
import { type SignInRequestCardData } from "../shared/wire.ts";
import { isPersistentQuestionCard, shouldSettleRequestCard } from "../shared/ask-question.ts";

import type { TeamComputersPayload } from "../shared/team-computer.ts";
import { boatCreateRecoverySnapshot } from "./boat/boat-create-idempotency.ts";
import { boatDeletionSnapshot } from "./boat/boat-delete-journal.ts";
 
import { vpsLeftBehindNotice } from "./cloud/cloud-backend.ts";
import * as composio from "./composio.ts";
import { appsRegion } from "./market/apps-cn.ts";
import { connectorCallFromFrame, connectorRefusalText, connectorScopeRefusalText, connectorUnrecognizedText, evaluateConnectorTools } from "./connector/connector-verdict.ts";
import { connectorCardDescription, connectorCardText, signInCardText } from "./connector/connector-card-text.ts";
import { BOT_LIMIT_CODE } from "../shared/bot-limit.ts";  import { chiefOfStaffSystemPrompt } from "./chief/chief-of-staff.ts"; import { applyChineseBotNames } from "./zh-brand-migration.ts"; import { chiefLevel, readTeamRolesWith } from "./chief/chief-level.ts"; import { defaultBotRefusal, ensureDefaultBot } from "./default/default-bot.ts";
import { recallRooms, recallThreadIds } from "./recall.ts";

import { upkeepEnabled } from "./memory/memory-upkeep.ts";
import { type KeepWarmTarget } from "./cache-keepwarm.ts";
import { turnToolSteps } from "./skill/skill-review.ts";


 import { createPersonPreference } from "./host/person-preference.ts";
import { botMemoryUpdate, ownersOwnAsk } from "./memory/memory-forget.ts";
import { canManage, canReach, hasTeamAuthority, peerRosterSystemPrompt, peerStatus, peerStatusWords, reachablePeers, resolveTeammate } from "./peer/peer-roster.ts"; import { roomPostRefusal } from "./same/same-name-mentions.ts"; import { orgReachRefusal } from "./org-reach.ts";
import { containerComputerAction, containerComputerStatus, containerExec, containerRuntimeStatus, perBotLocalVmTarget, poolLocalVmTarget, SHARED_LOCAL_VM_TARGET, setupCommands, VM_WORKSPACE_GUEST, type LocalVmTarget } from "./container/container-computer.ts";
import { attachForTurn, saveBotAttachment } from "./bot/bot-attachment.ts";
import { migrateClientHostedEmployee } from "./bot/client-hosted-migration.ts";
import { CLIENT_DRIVER_KINDS, clientEmployeeKindOf } from "../shared/client-employee.ts";
import { renameLegacyClientEmployees } from "./bot/client-employee.ts";
import { resolveDshDesktopCli } from "./engine/dsh-desktop.ts";
import { ensureDirs, instanceConfigs, loadConfig, changedInstanceIds, engineLaunches, localVmMaxInstances, localVmMode, threadEventLogMaxBytes, threadEventLogRetentionDays, saveConfig, skillAuthoringEnabled, roomMemoryCaptureEnabled, sharedComputersEnabled, builtInBrowserEnabled, persistableInstanceConfigs, type AppConfig, DATA_DIR, EVENTS_DIR, onConfigSaved, CLAUDE_API_INSTANCE } from "./config.ts";
import { serveStatic } from "./static-files.ts";
import { createDataReset } from "./data/data-reset.ts";
import { createDataResetRoutes } from "./routes/data-reset.ts";

import { startUpkeep } from "./host/start-upkeep.ts";

import { resetPathCache } from "./env/env-path.ts";
import { registerEnginesBinDir } from "./engine/engine-install.ts";
import { flushUsageLedger, usageTriggerFor } from "./usage/usage-ledger.ts"; 




import type { RequestAuth } from "./request-auth.ts";
import { adminAuditPlan, type AuditPlan } from "./admin/admin-audit-plan.ts";
import { onKeyRejectionChange } from "./key/key-rejections.ts";
import { assertWithinBudget, spendState } from "./spend.ts";

import { HOSTED_CONTRACT_HEADER, HOSTED_CONTRACT_METADATA, HOSTED_CONTRACT_VERSION } from "./hosted/hosted-contract.ts";
import { cliProbeEnvironment, testCliBinary } from "./cli/cli-probe.ts";
import { buildMentionNotification, buildNotification } from "./notify.ts";
import { clientExecutionOf } from "../shared/client-execution.ts";
import { type ModelSelection, type RuntimeEvent, type SteerOutcome } from "./contracts.ts";
import { RETRY_MAX_ATTEMPTS } from "./drivers/retry.ts";
import { startupBackups } from "./automatic-recovery.ts";
import { createQuotaSwitchHost } from "./host/quota-switch.ts"; import { quotaSwitchEnabled } from "./quota-switch.ts";
import { decodeGeneratedImage } from "./generated-image.ts";
 import { signedOutStop } from "./host/limit-takeover.ts";


import { MCP_OAUTH_CALLBACK_PATH } from "./mcp/mcp-oauth.ts";
import { groupGoalCompletionTurnId, parseGroupGoalDecision } from "./group/group-goal-run.ts";






import { setOpenCodeProviderKeyPolicy } from "./drivers/acp/opencode-go.ts";
import { readMessageText, recallMessages, recentMessages, closeMessageSearch, closeMessageDb, chatFollowups, cancelledChatFollowup, settleChatFollowups, threadsReferencing, lastRowAt } from "./message/message-db.ts";
import { claimRecallCrossings, recallCrossingLabel } from "./recall-disclosure.ts";
import { parseSince, parseUntil, turnOutcomeLine } from "./recent/recent-work.ts";
import { chiefEscalationsEnabled, NEEDS_INPUT_GATE, RAISED_GATE } from "./escalations.ts";

import { needsInputQuestion } from "./runtime-coordinator.ts";
 import { IDLE_HTTP_SERVER } from "./due-timer.ts";

const SESSION_READ_MAX_CHARS = 8_000;
import { promptWithReply } from "./replies.ts";

import { promptWithDataContext } from "../shared/data-context.ts";
import { admit } from "./admission.ts";
import { hasQueuedSteeredMessages, isSteeredMessageQueued, onSteeredQueueChange, queuedSteerSnapshot, queuedSteeredMessage, queuedThreadPosition, queueSteeredMessage, restoreSteeredMessages } from "./steer-queue.ts"; 
import { restoreChannelMessages } from "./channel-queue.ts";
import { acceptedSendMatch, sendFingerprint } from "./send-idempotency.ts";

import { ENGINE_LIST_REUSE_MS, engineMemory, enginesByUse } from "./harness/registry.ts"; import { afterFirstEngineRead } from "./first/first-engine-read.ts";

import { wasOldestThread } from "./main-thread.ts";
 import { nudgeCloudTeamPolicy, remoteAccessPaths, startCloudTeamPolicy, stopCloudTeamPolicy } from "./cloud/cloud-team-policy.ts";
import { mallSearchEnabled } from "./config.ts";
import { setMallSearchEnabled } from "./drivers/agents-catalog.ts";
import { HOSTED_MODEL_POLICY_HEADER } from "./hosted/hosted-models.ts";
import { CLOUD_HOME_SECRET_KEYS, CLOUD_IGNORED_KEYS, cloudHomeOffersPlace, cloudHomePlaceRefusal, firstCloudTurnPatch } from "./cloud/cloud-home.ts";
import { botBox, startBotBoxAtBoot } from "./bot-box/boot.ts";  
import { createCloudSignedHost } from "./host/cloud-signed-host.ts"; import { createBotNameClash } from "./host/bot-name-clash.ts"; import { hiddenThreadRefusal, hideOthersSyncFolders } from "./host/team-private.ts"; import { createTeamMemberLeft } from "./host/team-member-left.ts"; import { createUploadOwners, uploadsFor } from "./host/member-uploads.ts"; import { createMemberOwnBot } from "./host/member-own-bot.ts";  import { refusalFor, relayedSendRefusal } from "./host/bot-access-gate.ts"; import { createBotAccessRoutes, writeAccess } from "./routes/bot-access.ts"; import { createAccessRequests } from "./host/access-requests.ts";
import { createCloudPower, registerCloudPower, wokeFromSleep } from "./cloud/cloud-power.ts"; import { createSharedComputerRoutes } from "./routes/shared-computers.ts";
import { noteSyncBotTurn } from "./routes/cloud-sync.ts"; import { mcpReconnectLine, retryBrokeredMcp } from "./bot-box/broker-mcp.ts";
import { CLOUD_PERSONAL_REFUSAL } from "./cloud/cloud-owner.ts"; import { memberLoginRefusal, personalMoveRefusal } from "./cloud/cloud-team.ts";   import { audienceMember, layerId, memberAudience } from "./audience.ts";  import { createMeRoutes } from "./routes/me.ts"; import { createTeamPhoneRoutes } from "./routes/team-phone.ts"; import { settleCloudHome } from "./cloud/cloud-home-settle.ts"; import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "./cloud/cloud-sharing.ts";

import { RESTART_EXIT_CODE } from "./restart.ts";
import { applyIncludedXMessage, holdIncludedServices, researchCredential, xCredential, xResearchStatus } from "./included-services.ts"; 

 
import { TRIAL_CREDIT_OWN_AI, TRIAL_KEY_HELD } from "./trial-credit.ts"; 
import type { ProviderInstance } from "./contracts.ts";
import { readyToRun, withEnabledModelCatalog, type SelectableInstance } from "./default/default-model-selection.ts"; import { recommendedModelsFor, withDeepSeekAccountModels, withModelVendors, type ModelPricing } from "./model-catalog-view.ts"; import { ModelCatalogStore } from "./model-catalog/catalog.ts"; import { catalogCostIndex } from "./model-catalog/cost-index.ts"; import { USD_TO_CNY_AS_OF } from "./model/model-prices.ts";  import { instanceIcon } from "./provider/provider-icon.ts";


import { cancelPeerApprovalsFor, dismissStalePeerCards, peerApprovalFailure, requestPeerApproval } from "./peer/peer-approval.ts";
import { peerDeliveryReceipt, type PeerDeliveryReceipt } from "./peer/peer-delivery.ts";
import { PRIVATE_CHAT_ROOM_WRITE } from "./host/room-access.ts";
import { outsideRoomNote, sentRow } from "./host/handoff-sent.ts";




import { requestWorkOrigin, type WorkOrigin } from "./peer/peer-provenance.ts";  import { openRoomThread } from "./host/room-new-thread.ts"; 
import { decideRoomPost, emptyRoomPostBudget, type RoomPostAttempt, type RoomPostBudget } from "./room/room-post-budget.ts";
import { pageSize, slimMessage } from "./host/message-pages.ts";
  


import { mentionedBots, sectionKey, type BotRecord, type GroupRecord, type Message } from "./store.ts";
import * as tts from "./tts/index.ts";
import { deciderReady } from "./decider/index.ts"; 
import { createStopLineRoutes } from "./routes/stop-line.ts";  
import { createLiveSession, liveAttachUrl, liveHistoryFrom, LiveSessionError, type LiveBot, type LiveHistoryMessage } from "./live/live-call.ts";
import { LiveCallController, LiveCallSignedOutError, openLiveSocket } from "./live/live-call-controller.ts";
import { liveCallSettings, liveConfigForManualVideo, liveDomesticSettings, liveSettingsFor, saveLiveSettings } from "./live/live-settings.ts";
import { probeDomesticSession } from "./live/live-domestic.ts";
import { assembleCallContext } from "./live/call-context.ts";
import { buildCallInstructions, seedRealtimeVideoGuidance } from "./live/call-instructions.ts";
import { SEEDUPLEX_INSTRUCTIONS_MAX } from "./live/live-seeduplex.ts";
import { DOUBAO_AV_MAX_INSTRUCTIONS_CHARS } from "../shared/doubao-realtime-wire.ts";
import { createCallTranscriptWriteback } from "./live/call-writeback.ts";
import { MENGBOT_OPERATE_TOOL_NAME, seeduplexBridgeTools } from "./live/live-bridge-tool.ts";
import { actionBrainTurnDecision, defaultActionBrainSource, warmActionBrainDirectory } from "./live/action-brain.ts";
import { createLiveFastTool } from "./live/live-fast-tool.ts";
import { createDesktopFastInputTransport, type FastParentPort } from "./live/live-fast-input.ts";
import { planLiveReceipt, terminalReplyIds, waitForLiveAnswer } from "./live/live-answer.ts";
import { liveCallFollowUp } from "../shared/live-call-wire.ts";
import { createLiveLatencyTrace } from "../shared/live-latency.ts";
import { liveCallActionsAllowed, liveVoiceTrackFor, resolveLiveRole } from "../shared/live-role.ts";
import { resolveLiveCallMemory } from "../shared/live-memory.ts";
import { DomesticLiveCalls, LiveDelegateRefusal, domesticLiveGreeting, domesticLiveInstructions } from "./live/live-domestic-call.ts";
import { createLiveDomesticRoutes } from "./routes/live-domestic.ts";
import { azureLiveCallRefusal, liveScopeRefusal } from "./live/live-access.ts";
import { recordLiveCall, spokenLineFields, titleLiveCall } from "./live/live-call-record.ts";
import { narrateTool, toUtterances } from "./tts/speech-text.ts";
import { createTtsRoutes } from "./routes/tts.ts";

import { stoppedTurnOutcome } from "./turn/turn-outcome.ts";

import { isContextMessage, recordHanded } from "./delta-context.ts";
import { extractTurnImages } from "./turn/turn-images.ts";
import { callTitleExcerpt } from "./thread/thread-title.ts";
import { generateThreadTitle, llmThreadTitlesEnabled } from "./thread/thread-title-generate.ts";


import { supportsWorkspaceFiles, appendMemoryLog, loadMemory, memoryLogPath, memorySystemPrompt, memorySourceLabel, searchMemoryFiles, readMemoryOnlyFromRegularFiles, workspaceDir } from "./workspace.ts";
import { listMemoryTopics, readMemoryFile, readMemoryTopic, writeMemoryFile, writeMemoryTopic } from "./workspace.ts";
import { endMemoryTurn, flushAllMemoryJournals, journalTurnWrite } from "./memory/memory-journal.ts";
import { readSections, sectionContextSystemPrompt, readSectionContext, writeSectionContext } from "./section-context.ts";
import { installOrgSkill, installSkill, parseSkillMd, scanSkillText, listSkills, listStagedSkillWrites, readSkillFile, removeSkill, rejectStagedSkillWrite, setSkillEnabled, skillPackageStamps, stageSkillWrite, undoSkillWrite } from "./skills.ts";
import { fetchSkillFromSource } from "./skill/skill-fetch.ts";
  
import { parseSkillManageReferences } from "./skill/skill-request-card.ts";


import { skillExport } from "./skill/skill-export.ts";
import { pickBotName } from "./names.ts";
import { botSkillTemplateSchema, newBotDefaultsSchema } from "./new-bot-defaults.ts";
import { learnSource } from "./skill/skill-learn.ts";
import { setupModeActive, setupSystemPrompt } from "./setup/setup-mode.ts"; import { forgetSetupPresser, setupPresser } from "./setup/setup-request.ts"; import { setupSuggestionsFor } from "./setup/setup-suggestions.ts"; import { createSetupRequestRoutes } from "./routes/setup-request.ts";

import { readSoulDrift, soulFile, writeSoulMirror } from "./bot/bot-folder.ts";
import { botPersona, buildSystemPrompt, userProfileSystemPrompt, MARKET_HIRING_PROMPT, cloudHomePrompt, syncedFolders, computerPrompt, composioSystemPrompt, customMcpPrompt, CREDENTIAL_PROMPT, longCommandsPrompt, PROFILE_PROMPT, TEAM_MEMORY_PROMPT, TRIGGER_PROMPT, resolveComputerPromptKind, teamAvailabilityPart, gearPart } from "./system-prompt.ts";
import { shellTimeoutHookResult } from "./shell-timeout-hint.ts";
import { spillToolResult } from "./tool/tool-result-spill.ts";

import { desktopComputer } from "./desktop/desktop-computer.ts";
import { dismissStaleYourComputerCards, yourComputerCallFrom, yourComputerWaiting } from "./your-computer-consent.ts"; 
import { discoverExistingPerBotLocalVms, localVmInventoryEntry } from "./local/local-vm-inventory.ts";
import { LOCAL_VM_UPDATING_PROBLEM, recoverLocalVms, VPS_OUTDATED_HINT, vpsDesktopOutdated, withoutHostWhileUpdating } from "./desktop/desktop-updates.ts";

import { localVmStopReason } from "./local/local-vm-stop-reason.ts";




 import { createPersonFirst } from "./host/person-first.ts";
import { claudeUserSkillsEnabled } from "./turn/turn-settings.ts";
import { addHeldSecretScrubber, redactSecretsInText, scrubHeldSecrets } from "./redact.ts";
import * as vps from "./vps/vps-computer.ts";
import { vpsConfigForBot, vpsSshAliasForBot } from "./vps/vps-hosts.ts";
import { ROUTINE_RESTARTED, RoutineManager, type RoutineRun } from "./routines.ts"; import { routineRunsFor } from "./routine/routine-run-window.ts"; 
import { CalendarCallManager, type CalendarCall } from "./calendar-calls.ts";
import { BROWSER_UPLOAD_TOOL, browserRuntimeEnv } from "./browser/browser-runtime.ts";
import { BrowserUploadRefusal, uploadableFiles } from "./browser/browser-upload.ts";
import { listSignedInSites, signOutOfSites } from "./browser/browser-sites.ts";
import { HeldSecrets } from "./login/login-store.ts";

import { createFillLoginTurn } from "./host/fill-login-turn.ts";
import { cardLoginPlace, cardSignInElsewhere, observeSignInPage, type ObservedPage } from "./bot/bot-logins.ts";

import { browserEvidence, stepContext } from "./browser/browser-steps.ts";
import { parseLoginFields, parseTotpField, createLoginRoutes } from "./routes/logins.ts";
import { loginSite } from "../shared/logins.ts";
import { browserRestartRefusal } from "./browser/browser-live.ts";

import { chromeLauncher } from "./browser/chrome/launcher.ts";
import { botThreadsHost, maxConcurrentBotThreads } from "./bot/bot-thread-limits.ts"; import { createBrowserSeats } from "./host/browser-seats.ts";  

import { screenSurfaceForTool, screenTouchingTool } from "./screen/screen-frame-gate.ts";
import { asSchedule, RoutineRequestService } from "./routine/routine-requests.ts"; import { ownerSpokeOnly } from "./cloud/cloud-routine-level.ts"; import { routineRunCard, routineRunFallbackText } from "./routine/routine-run-card.ts";

import { createRefusedHandoffs } from "./host/refused-handoffs.ts";  import { createAutomationDestinations } from "./automation/automation-destinations.ts";  import { startFirstHour, welcomeDonePatch } from "./host/first-hour-host.ts"; import { greetingMessage } from "./host/first-hour.ts"; import { READ_AND_DRAFT_REFUSAL, recordsAnswer } from "./read-and-draft.ts"; import { createPresenceRoutes } from "./routes/presence.ts"; 
 import { loadPlanUsage } from "./plan-usage.ts";  import { createLimitResetRoutes } from "./routes/limit-resets.ts";
import { parseTriggerRequest, triggerTarget } from "./trigger-tools.ts"; import { WebhookRequestError, WebhookRequestService } from "./webhook/webhook-requests.ts"; 
import { directApply, UNDO_STALE, type DirectApply } from "./direct/direct-apply.ts";

import { createAgentCard } from "./chat/chat-widgets.ts";
import { createChatAppRoutes } from "./routes/chat-apps.ts";
import { buildBotOverview, type BotOverview, connectedAppsFacts } from "./bot/bot-overview.ts";
import { ProfileRequestService } from "./profile/profile-requests.ts";
import { ModelRequestService } from "./model/model-requests.ts";
import { TeamSetupError, TeamSetupRequestService } from "./team/team-setup-requests.ts";
import type { TeamSetupRequest } from "../shared/team-setup.ts";
import { profileRevision, profileSnapshot } from "./profile/profile-revision.ts";
import { flushAllProfileHistory, flushProfileHistory, readHistory, recordProfileChange } from "./profile/profile-versions.ts";
import { TEAM_MEMORY_KINDS, type TeamMemoryKind } from "./team/team-memory.ts";
import { describeTool } from "./activity.ts";
import { OutboundCounts } from "./outbound/outbound-counts.ts";
import { OutboundRequestService } from "./outbound/outbound-requests.ts";
import { createOutboundHold, OUTBOUND_HOLD_MS, type OutboundHoldAnswer } from "./outbound/outbound-hold.ts";
import { connectorCallsIn, outboundCallsIn } from "../shared/outbound.ts";
import { connectorAccessDecision, describeConnectorScopes } from "../shared/connector-scopes.ts";
import { bindThreadLogCapProvider } from "./thread/thread-log-rotation.ts";
import { listenWebhookIngress } from "./webhook/webhook-ingress.ts"; import { createBotApiHost } from "./bot/bot-api-host.ts"; import { BOT_API_REFUSAL, botApiRouteRefused } from "./bot/bot-api-fence.ts";
import { addressFor } from "./webhook/webhook-address.ts";


import { tieAutomationsToBots } from "./bot/bot-automations.ts";  import { cancelWaitFromCard, waitRunChat } from "./wait/wait-host.ts"; import { createWaitRoutes, findWaitPeer, hostWaitRefusal, waitSourceRefusal, type WaitRouteContext } from "./routes/waits.ts";
import type { WebhookTrigger } from "../shared/webhooks.ts";

import { agentsToolBridgeEnv, bridgedToolTitle, turnEngine } from "./agents/agents-bridge-switch.ts"; import { COMPUTER_OFF_REFUSAL, computerPickRefusal, roomSkillsRefusal } from "./agents/agents-turn.ts";

import { skillsLibraryEnabled, readSkillLibraryIndex } from "./skill/skill-library.ts";
import { runSkillsLibraryBootSweep } from "./skills-library-migration.ts";


import type { PackageImportDeps } from "./package/package-import.ts";
import { createPresetStore } from "./presets.ts";
import { OrgLibrary } from "./org/org-library.ts";
import { shouldMountLocalComputer } from "./local/local-routing.ts";
import { autoLocalVmAttachable } from "./container/container-computer.ts";

import { lazyClaimRetryText, settledWithin, startAutoVmClaim } from "./auto/auto-vm-claims.ts";
import { CONTROL_BUSY, CONTROL_HANDED_BACK, CONTROL_WAITED, controlRefusal, type ControlState } from "./control-client.ts";
import { computerPersonAwayText } from "./computer/computer-wait.ts";
import { modelContextWindow } from "./model/model-context-window.ts";
import { cloudPlaceRefusal, computerToolsRefusal, parseSurface, resolveSurface, surfaceLabel, surfacePrompt, type Surface } from "./surface.ts";


import { createGracefulShutdown } from "./graceful-shutdown.ts";
import { acquireDataDirLeaseForProcess } from "./data/data-dir-lease.ts";
import { createWorkspaceAccess, describeEdition, editionStatus, entitled, hostedWorkspaceConfiguration, licenseWarning, sharedWorkspaceFullAccessConfigured, loadEnterpriseLayer } from "./enterprise.ts";
import { environmentDescriptor, serverVersion } from "./environment.ts";

import { createWorkspaceBackupRoutes, isWorkspaceBackupSessionControl } from "./workspace/workspace-backup-http.ts";
import { applyPendingWorkspaceRestore, readLastWorkspaceRestore } from "./workspace/workspace-backup.ts";
import { repairMovedWorkspacePaths } from "./moved-paths-repair.ts";
import { createCustomDomainVerifier, customDomainIpv4 } from "./custom-domain.ts";
import { createEmailSignIn } from "./account-signin.ts";
import { createDeviceSignIn } from "./device-signin.ts";

import { clearSessionCookie, isLoopbackHost, isProxied, labelFromUserAgent, requestOrigin, requestSource, resolveRequestAuth, parseCookies, serializeSessionCookie, sessionCookieName, ownerOrAdmin } from "./request-auth.ts";
import { signInIpAllowed } from "./sign-in-ip.ts";
import { cookieMaxAgeSeconds, formatPairingCode, type Scope } from "./sessions.ts";

import { appendAdminAction, BOT_AUDIT_FIELDS, botAuditSnapshot, botChangeRows, TEAM_BOT_AUDIT_FIELDS, configChangeRows, flushAdminActivity, pruneAdminActivity, sharedSignIn, signInListsOf, type AdminActionRow, type AdminActor } from "./admin/admin-activity.ts";
import { memberBody, notFoundFor, pathSubject, routineRunVisible, routineVisible, sameAudience } from "./bot/bot-visibility.ts";
import { describeBrand, loadBrand } from "./brand.ts";
import { openSseHeartbeat } from "./sse-fanout.ts";

// Keep these two last, so loading the route table leaves module start-up order as is.
import { gzipTunnelReplies, json, onJsonBody, parsedBodyOf, readBody } from "./harness/http.ts";
import { holdBodyDeadline } from "./body-deadline.ts";
 import { PASS, ROUTES, dispatchRoutes } from "./routes/table.ts";  import { createInternalCredentialRequestRoutes, createSecretCardRoutes } from "./routes/secret-cards.ts"; import { applyIncludedPagesMessage } from "./pages/access.ts"; import { createPublishedPages } from "./pages/service.ts"; import { createInternalToolRoutes } from "./routes/internal-tools.ts"; import { createHelperSuggestionRoutes } from "./routes/helper-suggestion.ts"; import { createXConnectorRoutes } from "./routes/x-connector.ts"; import { switchAutomationsOff } from "./move/move-freeze.ts"; import { createMoveFreezeRoutes } from "./routes/move-freeze.ts"; import { createMoveWaits } from "./move/move-waits.ts"; import { createBotMoves } from "./bot/bot-moves.ts"; import { createBotMoveRoutes } from "./routes/bot-moves.ts"; import { createTeamMoveIn, moveInRefusal } from "./team/team-move-in.ts";
import { createHostedSlackRoutes } from "./routes/hosted-slack.ts";
import { createBotPresetRoutes } from "./routes/bot-presets.ts"; import { createWorkspaceBannerRoutes, workspaceBannerStore } from "./routes/workspace-banner.ts";
import { createBotMemoryRoutes } from "./routes/bot-memory.ts";
import { createWorkbenchRoutes } from "./routes/workbenches.ts";
import { WorkbenchPrefsStore } from "./workbench/prefs.ts";
import { WorkbenchProjectsStore } from "./workbench/projects.ts";
import { workbenchMarket, workbenchRegistry, workbenchRuntime } from "./workbench/runtime.ts";
import { projectTurnEngine } from "./turn-engine-projection.ts";
import { createBotCreateRoutes } from "./routes/bots-create.ts";
import { createTeamOwnerRoutes } from "./routes/team-owners.ts";
import { createBotSettingsRoutes } from "./routes/bot-settings.ts";
import { createBotPatchRoutes } from "./routes/bot-patch.ts";
import { createBotOrderRoutes } from "./routes/bot-order.ts";
import { createBotLifecycleRoutes } from "./routes/bot-lifecycle.ts";
import { createBotSkillsRoutes } from "./routes/bot-skills.ts";
import { createSkillShareRoutes } from "./routes/skill-share.ts";
import { createTeamContextRoutes } from "./routes/team-context.ts";
import { createDeciderRoutes } from "./routes/decider.ts"; import { createCloudSendRoutes } from "./routes/cloud-send.ts"; import { claudeCodeSkillInputs } from "./setup/setup-import.ts"; 
import { createUpdateCheckRoutes, serverUpdateChecker } from "./routes/update-check.ts"; import { createTimeZoneRoutes } from "./routes/time-zone.ts";
import { createBrowserSiteRoutes } from "./routes/browser-sites.ts";
import { createInternalSignInRoutes } from "./routes/sign-in.ts";
import { createInternalMcpRoutes } from "./routes/internal-mcp.ts";
import { createInternalThreadRoutes } from "./routes/internal-threads.ts";
import { createBrowserEvidenceRoutes } from "./routes/browser-evidence.ts";
import { createSignInCardRoutes } from "./routes/sign-in-cards.ts";
import { createInternalEscalateRoutes } from "./routes/internal-escalate.ts";
import { createInternalChiefTeamRoutes } from "./routes/internal-chief-team.ts";
import { createRoomHoldRoutes } from "./routes/room-holds.ts";
import { checkedGroupResponder, createGroupRoutes } from "./routes/groups.ts";
import { createChannelRoutes } from "./routes/channels.ts";
import { createTaskRoutes } from "./routes/tasks.ts";
import { createTeamRoutes } from "./routes/teams.ts";
import { createThreadModelRoutes } from "./routes/thread-models.ts";
import { createUndoRoutes } from "./routes/undo.ts";
import { createDesktopViewer, desktopViewerUrl } from "./routes/desktop-viewer.ts";

import { createBrowserViewerRoutes } from "./routes/browser-viewers.ts";
import { localDesktopTarget, localVmViewerStatus } from "./desktop/desktop-viewer-targets.ts";
import { viewerTargetId } from "../shared/desktop-viewer.ts";

import { createAntigravityLeftoverRoutes } from "./routes/antigravity-leftovers.ts";
import { createAntigravityAccountRoutes } from "./routes/antigravity-accounts.ts";
import { createConfigRoutes } from "./routes/config.ts";
import { createInstanceRoutes } from "./routes/instances.ts";

import { createMcpServerRoutes } from "./routes/mcp-servers.ts";
import { ensureBuiltinMemoryEternal, MEMORY_ETERNAL_SERVER_NAME } from "./mcp/builtin-memory-eternal.ts";
import { createMemoryEternalCapture, formatCaptureText } from "./memory/memory-eternal-capture.ts";
import { teamAdminSummary } from "./cloud/cloud-team-admin.ts";
import { createSetupImportRoutes } from "./routes/setup-import.ts";
import { createComputerRoutes } from "./routes/computers.ts";
import { createStatusRoutes } from "./routes/status.ts";
import { createUnlockRoutes } from "./routes/unlock.ts";
import { appLimitRefusal } from "./app/app-limit.ts";



import { capFromPlan, mergeCaps } from "../shared/cap.ts";
import { findAntigravityLeftovers, removeAntigravityLeftovers } from "./drivers/antigravity-temp.ts";
import { createLiveRoutes } from "./routes/live.ts";
import { createModelListRoutes } from "./routes/image-models.ts";
import { createMediaGenerator, imageChatAvailable, mediaSettings, videoGenerationAvailable } from "./media-generation.ts";
import { createVendorBundleRoutes } from "./routes/vendor-bundles.ts";
import { createAiModelRoutes } from "./routes/ai-models.ts";
import { createSelfModelRoutes } from "./routes/self-models.ts";
import { aiCatalogSnapshot, warmAiCatalog } from "./ai-model-resolver.ts";
import { peekModelDirectory, warmModelDirectory } from "./model-catalog/model-directory.ts";
import { createGatewayAccountRoutes } from "./routes/gateway-account.ts";
import { createCloudInboxRoutes } from "./routes/cloud-inbox.ts";
import { createTranscribeRoutes, resolveTranscription } from "./routes/transcribe.ts";
import { createVideoAssemblyRoutes } from "./routes/video-assembly.ts";
import { createWorkbenchArtifactRoutes } from "./routes/workbench-artifacts.ts";
import { createVideoAssemblyEngine } from "./video-assembly/engine.ts";
import { createDeepSeekToolRoutes } from "./routes/deepseek-tools.ts";
import { createInboxRoutes } from "./routes/inbox.ts";
import { createNotificationRoutes } from "./routes/notifications.ts";
import { createTodayRoutes } from "./routes/today.ts"; import { createSidebarSectionRoutes } from "./routes/sidebar-sections.ts";
import { createToolTimingRoute, createUsageRoutes } from "./routes/usage.ts";
import { createBotMessageRoutes } from "./routes/bot-messages.ts";
import { clearInternalTurn, isInternalTurn } from "./internal-turns.ts"; import { createFirstReplyRescue } from "./first/first-reply-rescue.ts";
import { createReactionRoutes } from "./routes/reactions.ts";
import { createReactions, type Reactor } from "./reactions.ts";

import { personKey, relayedPersonKey } from "./person/person-key.ts";
import { OUTSIDE_STAYS_HERE } from "./host/outside-lineage.ts"; import { OUTSIDE_REFUSAL, outsideRouteRefused } from "./host/outside-fence.ts"; import { createOutsideWrites } from "./host/outside-writes.ts";
import { teamAiOwner } from "./host/team-ai-owner.ts";     
   
import { linePersonKey } from "./host/thread-person.ts"; import { selfThreadRefusal } from "./host/self-threads.ts"; import { lookedAfterBy } from "./host/looked-after.ts"; import { withPerson } from "./host/acting-person.ts";
import { createThreadRoutes } from "./routes/threads.ts";
import { createWebhookRoutes } from "./routes/webhooks.ts";
import { withScopeHint } from "./connector/connector-scope-hint.ts";
import { connectorRequestItems } from "./connector/connector-request-items.ts";
import { onThreadSeen, personAsks as personAskAt, sawThread } from "./thread/thread-presence.ts"; 
import { directTurnDispatchClaims, hasDirectDispatch, activeVpsThreads, vpsThreadEnded, boatInventoryRequestsBusyIds, type RemoteComputerProvider, providerTransitionMessage, claimBoatInventoryRequest, screenPollers, pokeScreenPoller, stopScreenPoller } from "./runtime/pollers.ts";
import { state } from "./runtime/state.ts";
import { signInAllowList, signInAllowedIps, CLOUD_SECRETS, CLOUD_ENV, CLOUD_HOME, appLanguage, HOSTED_WORKSPACE, DESKTOP_MANAGED, cfg, registry, sharedMembership, store, CLOUD_TEAM, CLOUD_PERSONAL } from "./runtime/context.ts";
import { modelHealth } from "./runtime/model-health.ts";
import { toolResults, persistMcpServers, sendSkillResolution, resolveSkillRequest, rejectDeletedThreadSkillStages, stagedSkillCleanupsForThread, stagedSkillListing, TOOL_RESULT_SPILL_MAX, TOOL_RESULTS_DIR, toolMessageByItem } from "./runtime/skills.ts";
import { workspaceAccessTimer, resolveAndSendRoutine, recoveredRoutineGoalRuns, routineSourceThread, routineSourceOwner, activeRoutineRunForThread, scheduleTurnDigest, memoryRowsByThread, turnStartedAt, routineHolds, cloudRoutineIsOwners, CLOUD_OWNER_KEY, cloudRoutineAuthors, cloudOwnersRoutine, withRoutineWriter, ownerStartedRoutineRuns } from "./runtime/routines.ts";
import { teamMemoryRequests, teamMemory } from "./runtime/memory.ts";
import { TUNNEL_SOCKET, upgrades } from "./runtime/tunnel.ts";
import { botForThread, directTurnBots, runningTurnInstance, runningTurnEngines, claimBotComputerLifecycle, computerPreviews, boatLifecycleBusyBots, engineSteersImages, computerPreviewBot, cloudEngine, botComputerControlKey, inheritedTeamComputer, teamComputers, ENVIRONMENT_ID, teamComputerPrompt, computerProviderConfigTransitions, COMPUTER_CALL_POLL_MS, COMPUTER_CALL_ACT_WITHIN_MS, COMPUTER_CALL_WAIT_MS, COMPUTER_WAIT_MAX_MS, threadEngine, providerConfigs, hostedModels, engineSwitchNeedsAsk, computerControlRevision, teamComputerTurns, turnComputerResources, turnResources, sharedComputerControl, computerSelectionTurns, firstEngineRead, sharedComputers, deviceLinks, sessions } from "./runtime/computers.ts";
import { defaultsPresetFor, externalRuntimeCapability, EXTERNAL_RUNTIME_GENERATION, type InternalCapability, checkedMemberIds, checkedModelSelection, providerInstancesChanging, answerRequest, commandAllowlist, pendingCommandRules, askMessageByRequest } from "./runtime/answers.ts";
import { MAX_CREATED_BOTS_PER_TURN, MAX_ROOM_POSTS_PER_TURN, MAX_ATTACHED_FILES_PER_TURN, turnPromptBytes, groupUsageReader, planCaps, operatorPrices, usageTrace, turnUsage } from "./runtime/usage.ts";
import { createApikeyUsageCalibration } from "./usage/apikey-calibration.ts";
import { WEBHOOK_PUBLIC_URL, FALLBACK_PUBLIC_URL, publicUrl, savedCustomDomain, marketIconRoute, cloudMoveRoutes, routedRoomReplies, createChannel, roomAudienceConflict } from "./runtime/channels.ts";
import { groupSpeakers, groupTurnOperations, captureRoomTurnFor, activeGroupTurnForBot } from "./runtime/turns.ts";
import { mainThreadTasks, cloudGuestOpened, cloudOwnerPerson, cloudOwnerDevice, cloudThreadStarters, coordinator, threadPersonKey, threadStarters, directRequestOwners, teamHost, adminActorScope, personLanguages, followupAtBoot, delegatedLevel, outsideLineage, threadLanguage, cloudGuestDriven, confinedWhy, outsideWorkStaysHere, outsideDrivenThread, approvalModeForTurn, supportsApprovalMode, proactive, phones, internalCapabilityIsActive, activeInternalGenerationByThread, localVmThreadTargets, localVmOwnerBusy, localVmLeaseFor, localVmLeases, mintInternalCapability, ENDED, internalCapabilities, sessionCredentials, PORT, broadcast, memberFrame, groupWithThread, DEFAULT_PAGE, messagePage, messageWindow, publicGroupState, roomJobs, roomTalks, roomSetupPending, roomHandoffTarget, roomHandoffProblem, roomRootProblem, groupIsWorking, roomMemberContexts, groupThreadIsWorking, publicBot, wireTask, teamMessages, teamConnections, mcpServersHost, notify, managedPolicy, resyncOpenCodeProviderKeys, configStatus, CLOUD_HOME_LENDER, lendingLifts, foreignTurnRunning, foreignTurns, cloudCardAnswerer, cloudProvenOwnerPerson, startTurn, checkedTaskModelSwitch, threadBusy, clearTurnDigestState, liveTurnByThread, settlingResourceOwners, settleDirectCoordination, parkedNodesToReconcile, signInSettle, currentBrowserSession, eraseAudienceBrowsers, uploadPaths, signedInSitesTarget, browserSessionsOf, eraseDeletedBrowser, browserEngineSwitched, closeBrowser, loginInput, currentBrowserSpec, browserReady, browserIntegration, browserSessionSpec, usesMyChrome, forgetTemporaryBrowser, temporaryBrowserSessions, browserSweep, usedBrowserSessions, browserLive, browserRuntime, computerControl, postDesktopPrivateMessage, utilityParentPort, wireBot, botMainThread, releaseCardNode, answerCardNode, signInMessage, connectorThread, type DirectTurnOutcome, directFollowupTurns, revokeInternalCapabilityGeneration, internalGenerationByProviderTurn, endForeignTurns, lendingMemory, standInRoots, turnAttachmentsByTurn, retiredProviderTurns, devsReports, engineName, limitTakeover, limitClock, selectableInstances, selectionContext, testedAi, refreshUnsetModelSelections, defaultSelection, creditMoves, cloudCredit, companyRuntimeStarted, bus, savedSteps, markTaskContextExternallyUpdated, handoffs, directTurnGenerationByThread, quickFallback, heldKeys, policyModelRefusal, managedDesktop, activeGroupSpeaker, revokeInternalCapabilitiesForThread, revokeEarlierTurnCapabilities, cancelGroupTurnOperations, watchdog, drainQueuedSends, parksBehindCoordination, botAtThreadCapacity, cloudPlanTier, teamOwners, settlingTurns, botApiThread, retryThread, reportEscalation, reportIncident, automationReports, releaseTurnResources, turnResourceOwners, cloudComputerPower, claimTeamComputerLifecycle, teamComputerInUse, botHasActiveTurn, wants, type SseClient, turnSurfacePlan, managedBoatOwners, autoVmClaims, releaseLocalVmThread, localVmActiveThreads, localVmSeatPool, goalTurns, turnContext, settleDirectFollowup, stoppedTurnText, turnStops, repeats, interruptDirectThread, closeOpenApprovals, computerAsks, cloudLendingRefusalForBot, cloudRoutineRunIsOwners, cloudReportFromOthers, cloudLendingView, cloudLendingRefusalNotice, cloudLendingTurn, sharedComputerPrincipal, cancelDirectTurnDispatch, stopParkedCards, providerAuthSessions, threadReadableFrom, cloudOwnerOnlyThread, ownerOnlyCache, roomFeedsBot, settleRoomFloor, hiddenRoutineTarget, subjectVisible, threadShown, forgetVisibility, visibleTo, threadOwner, viewerFor, placesElsewhere, webhooks, unattendedDispatchState, appTriggers, webhookIngressStatus, WEBHOOK_PORT, isUnattended, emailHost, emailService, highlevelHost, highlevel, browserPromptFor, botLogins, bitwarden, logins, firstHourHooks, lendingEnabled, ownHome, setupConnectedApps, teammatePrompts, questionRouting, fullAccessForSource, sourceApprovalMode, queuedStatus, openPersonCard, personWaits, claimTurnResource, researchAvailability, turnPlaces, approvalBus, boatNotConfigured, holderOfTurn, waitEventBase, liveApprovalMode, localVmUpdates, localVmIdleFor, localVmLifecycleBusy, localVmIdleMs, localVmIdles, noteLocalVmSeen, localVmSeen, botComputerControlSnapshot, existingPerBotLocalVmCount, localVmTargetForBot, chatAppsMcp, mcpOAuth, mcpSignInCards, mcpConfig, mcpPolicyRefusal, secretCards, phoneSecretSubmissions, phoneSecrets, mcpServerResponse, resolveAndSendMcp, mcpServerDeps, mcpRequests, engineMcpServers, chatApps, userNameFor, personPrompt, skillsHost, appendSkillRequestCard, skillReview, applyOwnStagedSkill, appliesDirectly, workspaceMaintenance, sideJobs, bookTurnUsage, turnTriggers, settleTrackedRequest, warmSummaries, cacheKeepWarm, botWaits, directChatOf, cloudRoutineReadiness, turnSelection, handoffOpener, beginInternalCapabilityGeneration, liveTurns, noteForeignTurn, askCards, respondToCard, deliverLateQuestionAnswer, personReplies, startOrQueueDirectMessage, waitWords, startGroupTurn, drainQueuedChannelSends, resolveReplyTarget, unansweredApprovals, roomSessions, roomTurnLevels, shouldIgnoreProviderEvent, heldInterrupts, moveFreeze, decider, messageSender, actorKey, sendSequencer, answeringCardAs, cardAnswererFor, decisionActorFor, cardAnswerRefusal, botAccess, levelOf, cloudCardRefusal, cloudConnections, doneNotice, noAiNotice, retryComputerEngineMove, clearUnattended, botLimit, unlockStore, openCodeKeysAllowed, actingPeople, cloudOwnerSession, STREAM_ID, personRooms, readCursor, teamConfigFrame, configForAccess, streamFor, sseClients, replayBuffer, turnOrigin, LOOPBACK, extractor, memoryUpkeep, captureTurnFor, roomCaptureAllowed, aboutMeFacts, MAX_COMMS_DEPTH, reviewAnswerThreads, oneOnOneGoals, canAdmitDirectTurn, handoffTicks, parentThreadModel, mengbotOwnChat, cloudThreadRefusal, setCloudHome, settleDeadTurn } from "./runtime/chat.ts";
import { finalScreenFrame, claimPhoneSecretBotDeletion, messageFileRootsForThread } from "./runtime/files.ts";

const STATIC_DIR = process.env.MB_STATIC_DIR || null;
// The worker/server share this credential; bot engines must not inherit it in their environment. A short value is
// treated as unset so a typo cannot silently become a weak credential.
const SERVICE_RELAY_RAW = String(process.env.MB_RELAY_TOKEN ?? "").trim();
const SERVICE_RELAY_TOKEN = SERVICE_RELAY_RAW.length >= 24 ? SERVICE_RELAY_RAW : "";
if (SERVICE_RELAY_RAW) delete process.env.MB_RELAY_TOKEN;

ensureDirs();
// Acquire before any durable identity, sessions, config or Store state is loaded.
const dataDirLease = acquireDataDirLeaseForProcess(DATA_DIR);
function releaseDataDirLeaseAtExit(): void {
  if (state.dataDirLeaseReleaseAttempted) return;
  state.dataDirLeaseReleaseAttempted = true;
  try {
    dataDirLease.release();
  } catch (error) {
    console.error(`[data-directory] lease release failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
process.once("exit", releaseDataDirLeaseAtExit);
// Restore before constructing any long-lived config, Store, session or provider objects.
if (existsSync(join(DATA_DIR, ".backups"))) {
  state.workspaceRestore = applyPendingWorkspaceRestore(DATA_DIR);
  if (state.workspaceRestore.restored) state.restoredAtStart = state.workspaceRestore.id;
  if (!state.workspaceRestore.restored && !state.workspaceRestore.rolledBack) state.workspaceRestore = readLastWorkspaceRestore(DATA_DIR) ?? state.workspaceRestore;
}
// Only after ensureDirs(), whose one-time legacy data-dir rename must not find ~/.mengbot already there.
 onConfigSaved(() => sessions.membershipChanged());
 // A Cloud home's secrets come over the launcher's pipe, never this process's environment.
const TEAM_LABEL = CLOUD_TEAM ? { label: CLOUD_TEAM.name } : {};
/** The language set on this server, else (on a Team Cloud) the team's default from the Admin. threadLanguage: the one a line in a conversation is written in, its person's, else the place's (server/server-lines.ts). */
   setConversationLanguage(threadLanguage);
if (CLOUD_HOME) repairMovedWorkspacePaths(DATA_DIR);
if (CLOUD_PERSONAL) sessions.requireAdmin(CLOUD_PERSONAL_REFUSAL);
/** Owner-written routines and owner-started runs: the only routine turns that may use a lent Mac. */
if (CLOUD_HOME) readMemoryOnlyFromRegularFiles();
if (CLOUD_HOME) {
  // Held in memory from here on: no engine or tool this server starts inherits the signing secret or a gateway's settings.
  delete process.env.MB_CLOUD_BOOTSTRAP_SECRET;
  for (const key of CLOUD_IGNORED_KEYS) delete process.env[key];
  console.log(`cloud home ${CLOUD_HOME.machineId}: bots run on the engines the person signs in to here`);
  for (const warning of CLOUD_HOME.warnings) console.warn(`cloud home: ${warning}`);
}
holdIncludedServices(CLOUD_ENV);
for (const key of CLOUD_HOME_SECRET_KEYS) delete process.env[key];
await startBotBoxAtBoot({ dataDir: DATA_DIR, port: PORT }); // The bot box (server/bot-box): on a Cloud home every bot turn runs in it, decided before any engine starts.
if (CLOUD_HOME && Object.keys(CLOUD_SECRETS).length === 0) {
  console.warn("cloud home: its secrets came in this process's environment, which anything running as the same user can read in /proc; start it with cloud-home-start");
}
// Every saved login value is scrubbed from whatever a bot or a transcript can read.
  addHeldSecretScrubber((text) => emailService.scrub(text));
const heldSecrets = new HeldSecrets(logins);
addHeldSecretScrubber((text) => heldSecrets.scrub(text));
if (logins.bitwardenCredentials()) void bitwarden.refresh();
const SESSION_COOKIE = sessionCookieName(PORT, ENVIRONMENT_ID);
const SHARED_WORKSPACE_FULL_ACCESS = sharedWorkspaceFullAccessConfigured();
const sharedWorkspaceFullAccessEnabled = () => SHARED_WORKSPACE_FULL_ACCESS && Boolean(state.workspaceAccess) && entitled("admin");
const HOSTED_FULL_ACCESS_REFUSAL = "On a shared company workspace Full access comes only from the operator's dedicated policy";
if (HOSTED_WORKSPACE) setDefaultApprovalMode("ask");
// On a shared workspace loopback is a service, not the owner: every bot's shell is a loopback caller too.
// The CLI's per-launch secret comes on stdin, never an env var: every engine this server starts inherits its environment.
if (process.env.MB_CLI_OWNER_STDIN === "1" && LOOPBACK.trust === "service" && process.stdin) {
  let received = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("error", () => {});
  process.stdin.on("data", (chunk: string) => {
    if (state.cliOwnerToken !== undefined || received.length > 256) return;
    received += chunk;
    const line = received.split("\n", 1)[0]!;
    if (received.includes("\n") && /^[A-Za-z0-9_-]{43}$/.test(line)) state.cliOwnerToken = line;
  });
}
delete process.env.MB_CLI_OWNER_STDIN;
// Empty is a deny-all bootstrap state; only Electron's private utility-process port replaces it.
// The shop-search Experiment switch follows the config from the first moment, and routes/config.ts re-applies it after
// every patch, so turning it off removes the tool for every agent without a restart.
setMallSearchEnabled(mallSearchEnabled(cfg));
const decorateHostedProvider = hostedModels ? (instance: ProviderInstance) => hostedModels!.decorate(instance) : undefined;
if (hostedModels) {
  const selection = hostedModels.select(cfg.defaultModelSelection);
  if (selection.instanceId && JSON.stringify(selection) !== JSON.stringify(cfg.defaultModelSelection)) saveConfig({ defaultModelSelection: selection });
  cfg.defaultModelSelection = selection;
}
bindThreadLogCapProvider(() => threadEventLogMaxBytes(cfg));
bindDecisionRetention(() => decisionRetentionDays(cfg.decisions?.retentionDays));
bindSafetyFloor(() => cfg);
 const customDomainVerifier = createCustomDomainVerifier({ environmentId: ENVIRONMENT_ID });
// The fallback email sign-in talks to the retired Cloud control plane (accounts.mengbot.com.cn / the companion
// control plane). After the cutover it is opt-in only: a deployment either names a compatible account service in
// MB_ACCOUNT_SIGNIN_URL, or explicitly asks for the legacy control plane with MB_LEGACY_CONTROL_PLANE_SIGNIN=1.
// The public cloud signs browsers in through the unified device grant below instead.
const legacyControlPlaneSignIn = process.env.MB_LEGACY_CONTROL_PLANE_SIGNIN === "1";
const accountSignInBase = process.env.MB_ACCOUNT_SIGNIN_URL?.trim();
const emailSignIn = createEmailSignIn({
  allow: accountSignInBase || legacyControlPlaneSignIn ? signInAllowList : { admins: [], members: [] },
  accountBase: accountSignInBase,
});
const deviceSignIn = createDeviceSignIn({
  allow: signInAllowList,
});
function customDomainStatus() {
  return {
    customDomain: savedCustomDomain(), publicUrl: publicUrl(), fallbackUrl: FALLBACK_PUBLIC_URL,
    supported: !DESKTOP_MANAGED, appPort: PORT, webhookPort: WEBHOOK_PORT,
    serverIpv4: DESKTOP_MANAGED ? null : customDomainIpv4(),
  };
}
registerEnginesBinDir();

// Set only when a turn is admitted, never on queue or steer, so a second person's words cannot re-book the first person's turn.
/** What a signed-in person is called on their lines, cards and reactions: their address or device label, and on a Team
 * Cloud the name they chose first. */
/** On a Team Cloud, whose conversation this is: the member's own, or the routine run's writer. */
/** What people's lines are called in this conversation's turns. Where one person uses the server, the profile's name; on
 * a Team Cloud each line its own speaker's, and a line with none the person whose conversation it is. The server's
 * profile names nobody on a team. */
/** On a Team Cloud a group chat has several people: the ones who have spoken in it, by name. */
/** The one person a sentence about this conversation names; on a team also the person whose line it answers. */
  /** Everyone is "user" where one person uses the workspace; where several do, each reacts as their own key. */
function reactorFor(auth: RequestAuth): Reactor {
  const shared = auth.kind === "session" && (sharedMembership() || (CLOUD_HOME !== null && !cloudOwnerSession(auth)));
  if (!shared) return { by: "user" };
  const name = messageSender(auth)?.name;
  return { by: actorKey(auth), ...(name ? { name } : {}) };
}

/** From the harness's own records, never from model text. */
/** Fail closed: only the person whose own message provably started this exact turn generation. Deliberately not the usage ledger's trigger, which defaults to the owner. */
/** The only conversations that may feed a bot's memory, daily log, recall or brief; dropped whenever a session is revoked. */
/** On a Cloud home only the owner's own devices see the lent Mac, never a guest or a local process. */
function sessionLendingPrincipal(auth: RequestAuth): string | null {
  if (CLOUD_HOME) return CLOUD_PERSONAL && cloudOwnerSession(auth) ? CLOUD_HOME_LENDER : null;
  return auth.kind === "session" ? personKey(auth.session) : null;
}

const CLOUD_OWNER_PROFILE_FIELDS = ["name", "title", "description", "soul", "notifications"] as const;

/** On a Cloud home only the owner's devices may rename, rerun, rewrite or delete the owner's conversations; anyone else only their own. */
/** A guest writes only in conversations it started: a line steered into the owner's running turn would reach it before anything could reclassify that turn. */
function cloudGuestSendRefusal(auth: RequestAuth, threadId: string): string | null {
  if (!CLOUD_PERSONAL || auth.kind !== "session" || cloudOwnerSession(auth)) return null;
  return threadStarters.get(threadId) === actorKey(auth)
    ? null : "On this Cloud you can only write in conversations you started. Start a new conversation with this bot.";
}

/** The owner's one key across re-pairing; only an admin session is given it. */
/** Settled at boot once routines load (settleCloudHome); only `proven` feeds lending and memory. */
/** Until it is settled, a Cloud home counts as shared. */
  /** Approving a change never makes anyone else's routine the owner's: `wasOwners` is taken before the change. */
function cloudOwnerApplied(action: string, routineId: string | undefined, wasOwners: boolean): void {
  if (action === "create" || ((action === "update" || action === "pause" || action === "resume") && wasOwners)) cloudOwnersRoutine(routineId);
}

function routineOpener(routineId: string): string {
  if (state.routineWriterInFlight) return state.routineWriterInFlight;
  const routine = state.routines?.listRoutines().find((candidate) => candidate.id === routineId);
  if (routine && CLOUD_OWNER_KEY && cloudRoutineAuthors?.authored(routineId, routine)) return CLOUD_OWNER_KEY;
  const writer = cloudRoutineAuthors?.writer(routineId);
  if (writer && CLOUD_OWNER_KEY && writer === CLOUD_OWNER_KEY) return CLOUD_OWNER_KEY;
  return writer && !cloudOwnerPerson(writer) ? writer : CLOUD_NOBODY_KEY;
}

/** Its turns run in Ask, confined to a private folder, and nothing in it reaches the owner's turns. */
/** Never the owner when a guest drives the source, so the new conversation is confined like it. On a Team Cloud it is the
 * source's audience: one person's only from their own private chat (else a shared chat's work reads their notes). */
function openerFrom(fromThreadId: string): string | undefined {
  if (CLOUD_TEAM) return teamHost.privateTo(fromThreadId) ?? CLOUD_NOBODY_KEY;
  const person = threadPersonKey(fromThreadId);
  if (!CLOUD_HOME || !cloudGuestDriven(fromThreadId)) return person;
  return person && !cloudOwnerPerson(person) ? person : CLOUD_NOBODY_KEY;
}

/** Loopback is not the owner on a Cloud home: only processes on the machine (a bot's shell) arrive that way. */
/** Only a proven owner's words reach the lent Mac, memory and recall; an earlier key needs proof, not just no revocation. */
/** Decides only whose answer to an existing card counts; it adds no card, gate or prompt. */
function canManageCommandAllowlist(auth: RequestAuth): boolean {
  return auth.kind === "loopback" ? auth.trust !== "service" : auth.scopes.includes("admin");
}

const COMMAND_ALLOWLIST_DRIVERS = new Set([
  "claudeAgent", "codex", "antigravityAgent", "grokAgent", "opencodeGo", "kimiAgent",
  "droidAgent", "cursorAgent", "qwenAgent", "geminiAgent", "hermesAgent", "customAcp",
]);

function commandAllowlistResponse(bot: BotRecord): CommandAllowlistResponse {
  const instance = registry.get(bot.modelSelection.instanceId);
  const task = store.taskByThread(bot.id, bot.threadId);
  let cwd = task?.cwd !== undefined ? task.cwd : bot.cwd ?? join(realpathSync(DATA_DIR), "task-workspaces", bot.id, bot.threadId);
  if (cwd && existsSync(cwd)) cwd = realpathSync(cwd);
  return {
    rules: commandAllowlist.list(bot.id),
    supported: COMMAND_ALLOWLIST_DRIVERS.has(instance?.driverKind ?? ""),
    context: {
      providerInstanceId: bot.modelSelection.instanceId,
      cwd,
    },
  };
}

/** The answer reaches the turn before `answeredBy` is written, so a lending turn reads its answerer here. */
 if (CLOUD_TEAM) hideOthersSyncFolders(() => store.bots, threadShown);  const accessRequests = createAccessRequests({ team: CLOUD_TEAM, store: () => store, people: () => teamOwners.people?.list() ?? [], profileName: (email) => teamHost.people.profile(personKey({ id: "", email })).name, inbox: () => teamMessages.inbox, visibleTo, levelOf, writeAccess: (bot, access) => writeAccess({ store, publicGroupState, broadcast, audienceChanged }, bot, access), record: (row, by) => appendAdminAction(DATA_DIR, { ...row, actor: { kind: "session", sessionId: "", label: by, email: by } }) });

function recallThreads(from: BotRecord, capability: Parameters<typeof cloudLendingView>[0]): { roomByThread: Map<string, GroupRecord>; ownThreads: string[] } {
  const roomByThread = recallRooms(store.groups, from, roomFeedsBot);
  return { roomByThread, ownThreads: recallThreadIds(from, roomByThread).filter((id) => !proactive.fence.confines(id) && !botApiThread(id)).filter(CLOUD_TEAM ? teamHost.readableFrom(capability.threadId) : cloudLendingView(capability) ? cloudOwnerOnlyThread : () => true) };
}

/** Other conversations only for a 1:1 turn the person started: another bot, a webhook or a room must not pull a private chat into its reply. */
/** A room is one transcript: a restricted bot's words would otherwise feed a teammate everyone can see. */
function calendarAudienceConflict(body: unknown): string | null {
  const botIds = body && typeof body === "object" ? (body as { botIds?: unknown }).botIds : undefined;
  if (!Array.isArray(botIds) || botIds.length < 2 || botIds.some((id) => typeof id !== "string")) return null;
  return roomAudienceConflict(botIds as string[]);
}

function adminActivityRecording(): boolean {
  if (DESKTOP_MANAGED) return false;
  if (HOSTED_WORKSPACE || CLOUD_TEAM) return true;
  const chatOnly = (scopes: readonly string[]) => !scopes.includes("admin");
  return sharedSignIn(signInAllowList()) || sessions.list().some((session) => chatOnly(session.scopes)) ||
    sessions.openPairings().some((pairing) => chatOnly(pairing.scopes));
}

function adminActorFor(auth: RequestAuth, req: IncomingMessage): AdminActor {
  if (auth.kind === "loopback" && auth.trust !== "service" &&
    (req.headers["x-mengbot-cli"] === "1" || req.headers["x-mengbot-cli-owner"] !== undefined)) return { kind: "cli" };
  return decisionActorFor(auth);
}

onConfigSaved((before, after) => {
  const scope = adminActorScope.getStore();
  if (!scope || DESKTOP_MANAGED) return;
  if (!scope.sharedAtStart && !adminActivityRecording() && !sharedSignIn(signInListsOf(before)) && !sharedSignIn(signInListsOf(after))) return;
  for (const row of configChangeRows(before, after)) appendAdminAction(DATA_DIR, { ...row, actor: scope.actor });
});

const WEBHOOK_AUDIT_FIELDS = ["name", "prompt", "botId", "runOn", "enabled", "eventTypes"] as const;
const BOT_AUDITED = CLOUD_TEAM ? TEAM_BOT_AUDIT_FIELDS : BOT_AUDIT_FIELDS;
const auditBot = (id: string | undefined) => (id ? botAuditSnapshot(store.bot(id) as unknown as Record<string, unknown> | null, BOT_AUDITED) : null);
const auditHook = (id: string | undefined) => (id ? webhooks.list().find((hook) => hook.id === id) : undefined);
const hookFields = (hook: WebhookTrigger, fields: readonly string[] = WEBHOOK_AUDIT_FIELDS) =>
  Object.fromEntries(fields.map((field) => [field, (hook as unknown as Record<string, unknown>)[field] ?? null]));

function requestedBotFields(req: IncomingMessage, path: string): string[] {
  if (path.endsWith("/always-allow")) return ["alwaysAllow"];
  if (path.endsWith("/model")) return ["modelSelection"];
  const body = parsedBodyOf(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) return [];
  const fields = new Set(Object.keys(body));
  if (fields.has("autoApprove") || fields.has("approvalMode")) fields.add("autoApprove").add("approvalMode");
  if (fields.has("chiefOfStaff")) fields.add("managedSections");
  return [...fields];
}

/** Each row compares only what this request named or created, so another admin's concurrent change is not attributed here. */
function beginAdminAudit(req: IncomingMessage, res: ServerResponse, method: string, path: string, auth: RequestAuth): void {
  const plan = DESKTOP_MANAGED ? null : adminAuditPlan(method, path, lendingEnabled());
  const actor = plan ? adminActorFor(auth, req) : null;
  const sharedAtStart = plan ? adminActivityRecording() : false;
  // Set for every request, so a kept-alive connection never inherits one.
  adminActorScope.enterWith(plan?.config && actor ? { actor, sharedAtStart } : null);
  if (!plan || !actor) return;
  const before = {
    bot: auditBot(plan.botId ?? plan.deletesBot),
    botName: store.bot(plan.botId ?? plan.deletesBot ?? "")?.name,
    hook: auditHook(plan.webhookId),
    session: plan.sessionId ? sessions.list().find((session) => session.id === plan.sessionId) : undefined,
    roomFloor: plan.roomId ? store.group(plan.roomId)?.audienceFloor ?? "everyone" : undefined,
  };
  let answered: unknown;
  if (plan.createsBots || plan.createsWebhook || plan.pairing) onJsonBody(res, (body) => (answered = body));
  res.once("finish", () => {
    if (res.statusCode >= 400 || (!sharedAtStart && !adminActivityRecording())) return;
    try {
      for (const row of adminAuditRows(plan, req, path, before, answered)) appendAdminAction(DATA_DIR, { ...row, actor });
    } catch (error) {
      console.warn(`admin activity: could not record ${method} ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}

function adminAuditRows(
  plan: AuditPlan,
  req: IncomingMessage,
  path: string,
  before: { bot: Record<string, unknown> | null; botName?: string; hook?: WebhookTrigger; session?: ReturnType<typeof sessions.list>[number]; roomFloor?: unknown },
  answered: unknown,
): Array<Omit<AdminActionRow, "at" | "actor">> {
  const rows: Array<Omit<AdminActionRow, "at" | "actor">> = [];
  const reply = answered && typeof answered === "object" ? answered as Record<string, unknown> : {};
  const idOf = (value: unknown) => (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : undefined);
  if (plan.botId) {
    rows.push(...botChangeRows({ id: plan.botId, name: store.bot(plan.botId)?.name }, before.bot, auditBot(plan.botId), requestedBotFields(req, path), BOT_AUDITED));
  }
  if (plan.createsBots) {
    const created = [idOf(reply.bot), ...(Array.isArray(reply.bots) ? reply.bots.map(idOf) : [])].filter((id): id is string => Boolean(id));
    for (const id of new Set(created)) {
      const fields = auditBot(id);
      if (fields) rows.push({ category: "bot", action: "bot.create", target: { kind: "bot", id, name: store.bot(id)!.name }, after: fields });
    }
  }
  if (plan.deletesBot && before.bot && !store.bot(plan.deletesBot)) {
    rows.push({ category: "bot", action: "bot.delete", target: { kind: "bot", id: plan.deletesBot, ...(before.botName ? { name: before.botName } : {}) }, before: before.bot });
  }
  const hookTarget = (hook: WebhookTrigger) => ({ kind: "webhook", id: hook.id, name: hook.name });
  if (plan.createsWebhook) {
    const hook = auditHook(idOf(reply.webhook));
    if (hook) rows.push({ category: "webhook", action: "webhook.create", target: hookTarget(hook), after: hookFields(hook) });
  }
  if (plan.webhookId && before.hook) {
    const after = auditHook(plan.webhookId);
    if (!after) rows.push({ category: "webhook", action: "webhook.delete", target: hookTarget(before.hook), before: hookFields(before.hook) });
    else if (path.endsWith("/rotate")) rows.push({ category: "webhook", action: "webhook.rotate-secret", target: hookTarget(after) });
    else {
      const body = parsedBodyOf(req);
      const named = body && typeof body === "object" ? Object.keys(body) : [];
      const changed = WEBHOOK_AUDIT_FIELDS.filter((field) => named.includes(field) &&
        JSON.stringify(hookFields(before.hook!, [field])) !== JSON.stringify(hookFields(after, [field])));
      if (changed.length) {
        rows.push({ category: "webhook", action: "webhook.update", target: hookTarget(after), changed: [...changed], before: hookFields(before.hook, changed), after: hookFields(after, changed) });
      }
    }
  }
  if (before.session && !sessions.list().some((session) => session.id === before.session!.id)) {
    const session = before.session;
    rows.push({ category: "session", action: "session.revoke", target: { kind: "session", id: session.id, name: session.email ?? session.label },
      before: { label: session.label, ...(session.email ? { email: session.email } : {}), scopes: session.scopes } });
  }
  if (plan.pairing) {
    const pairing = sessions.openPairings().find((candidate) => candidate.id === reply.id);
    if (pairing) rows.push({ category: "session", action: "pairing.create", target: { kind: "pairing", name: pairing.label }, after: { label: pairing.label, scopes: pairing.scopes } });
  }
  if (plan.engineAction) rows.push({ category: "engine", action: `engine.${plan.engineAction.action}`, target: { kind: "engine", id: plan.engineAction.id } });
  const roomBody = plan.roomId ? parsedBodyOf(req) : undefined;
  const room = plan.roomId ? store.group(plan.roomId) : undefined;
  if (room && roomBody && typeof roomBody === "object" && (roomBody as { resetAudience?: unknown }).resetAudience === true) {
    rows.push({ category: "visibility", action: "room.audience-reset", target: { kind: "room", id: room.id, name: room.name },
      changed: ["audienceFloor"], before: { audienceFloor: before.roomFloor ?? "everyone" }, after: { audienceFloor: room.audienceFloor ?? "everyone" } });
  }
  return rows;
}


  // Connector tool grants only filter tools/list; the relay's verdict decides each call.
 teamConnections.primeApps();
// OpenCode reads provider keys (ANTHROPIC_API_KEY, OPENAI_API_KEY, …) from its environment. Wired before the first catalog probe below.
setOpenCodeProviderKeyPolicy(openCodeKeysAllowed);
/** OpenCode lists a provider's models only while it may read that provider's key. */
await registry.load(providerConfigs(), decorateHostedProvider);
// Client employees run in their client: records made before that rule still named another engine, so move them (and
// every conversation that follows the bot's default) onto the desktop app's own instance once the engines are loaded.
try {
  for (const bot of store.bots) {
    const kind = clientEmployeeKindOf(bot);
    if (!kind) continue;
    const clientInstance = registry.get(CLIENT_DRIVER_KINDS[kind]);
    if (!clientInstance) continue;
    const options = (clientInstance.models?.options ?? []).map((option) => option.id);
    const model = options.includes(bot.modelSelection.model)
      ? bot.modelSelection.model
      : options.find((id) => id.startsWith("deepseek-account/")) ?? clientInstance.models?.default ?? options[0];
    if (!model) continue;
    if (bot.modelSelection.instanceId !== clientInstance.instanceId || bot.modelSelection.model !== model) {
      store.applyModelDefault(bot.id, { instanceId: clientInstance.instanceId, model });
      console.log(`[employees] ${bot.name} now runs in the desktop app (${clientInstance.instanceId}/${model})`);
    }
  }
} catch (error) {
  console.error(`[employees] binding client employees to their desktop engine failed: ${error instanceof Error ? error.message : String(error)}`);
}
/** Every turn the engine can mount it, whatever its words: they pick only the skill's instructions. A Cloud home or a hosted workspace has no USB port. */
// Only Electron's utility process supplies parentPort, private to the desktop main process; plain Node leaves it absent.
function applyDesktopMutationTokenMessage(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const message = raw as Record<string, unknown>;
  if (message.type !== "mengbot:desktop-mutation-token") return false;
  if (typeof message.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(message.token)) {
    throw new Error("invalid desktop mutation capability");
  }
  state.desktopMutationToken = message.token;
  if (typeof message.companionToken === "string" && /^[A-Za-z0-9_-]{43}$/.test(message.companionToken)) {
    state.companionMutationToken = message.companionToken;
  }
  // Only after both capabilities are stored: the parent stops retrying when this exact request is acknowledged.
  acknowledgeDesktopPrivateMessage(message, DESKTOP_PRIVATE_TOKEN_KIND);
  return true;
}
/** Confirms over the same private parent port that one requested private-state part was applied; carries no secret. */
function acknowledgeDesktopPrivateMessage(message: unknown, kind: string): void {
  if (!message || typeof message !== "object" || Array.isArray(message)) return;
  const ack = desktopPrivateSyncAckMessage(kind, (message as Record<string, unknown>).requestId);
  if (!ack) return;
  try {
    utilityParentPort?.postMessage(ack);
  } catch (error) {
    console.warn(`[desktop-sync] could not acknowledge private state: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const browserCleanup: BrowserCleanupCoordinator = new BrowserCleanupCoordinator({
  file: join(DATA_DIR, "browser-cleanups.json"),
  send: (request) => {
    // Never acknowledge an erase that did not happen: a failure leaves the intent pending for retry.
    void eraseDeletedBrowser(request).catch((error: unknown) => {
      console.warn("browser cleanup: could not clear saved session state", error);
      return false;
    }).then((ok) => {
      browserCleanup.receive({ type: "mengbot:browser-lifecycle-result", requestId: request.requestId, ok });
    }).catch((error) => {
      console.warn("browser cleanup: could not acknowledge cleanup", error);
    });
    return true;
  },
});
utilityParentPort?.on("message", (event) => {
  const message = event?.data;
  try {
    if (applyDesktopMutationTokenMessage(message)) return;
    if (desktopComputer.receive(message)) return;
    if (handleDesktopTrustedApprovalMessage(message)) return;
    if (browserCleanup.receive(message)) return;
    if (phoneSecrets.receive(message)) {
      if (message && typeof message === "object" && (message as Record<string, unknown>).type === DESKTOP_PRIVATE_PHONE_KEY_MESSAGE) {
        acknowledgeDesktopPrivateMessage(message, DESKTOP_PRIVATE_PHONE_KEY_KIND);
      }
      return;
    }
    if (botLogins.receiveHandoff(message, postDesktopPrivateMessage, (what) => cloudConnections.handoff(what))) return;
    if (applyIncludedPagesMessage(message)) return; if (applyIncludedXMessage(message)) return void broadcast({ kind: "config", ...configStatus() });
    composio.applyManagedBrokerMessage(message);
  } catch (error) {
    console.error(`[desktop-sync] rejected private parent message: ${error instanceof Error ? error.message : String(error)}`);
  }
});
// This receiver exists now, but messages Electron queued at spawn may already have been delivered to an earlier
// listener (server modules such as the browser egress registry attach while importing). Ask the parent to send the
// spawn-only private state again; the parent retries until the acknowledgements above confirm it was applied.
if (utilityParentPort) {
  try {
    utilityParentPort.postMessage(desktopPrivateSyncRequestMessage());
  } catch (error) {
    console.warn(`[desktop-sync] could not request private state: ${error instanceof Error ? error.message : String(error)}`);
  }
}

bus.attach(registry.instances()); bus.subscribe((event) => savedSteps.observe(event));
onKeyRejectionChange(() => { registry.forgetSnapshots(); broadcast({ kind: "config", ...configStatus() }); });
 const cloudCreditStarted = (cloudCredit?.start() ?? Promise.resolve()).catch((error) => {
  console.warn(`[trial credit] could not start: ${error instanceof Error ? error.message : String(error)}`);
});
state.openCodeOrganisationManaged = () => managedPolicy.current() !== null || managedDesktop.enrolled();
utilityParentPort?.on("message", event => {
  const message = event.data as { type?: unknown; requestId?: unknown; identity?: unknown } | undefined;
  if (message?.type !== "mengbot:managed-desktop-identity") return;
  const requestId = typeof message.requestId === "string" && message.requestId.length <= 100 ? message.requestId : undefined;
  void companyRuntimeStarted.then(() => managedDesktop.migrateIdentity(message.identity)).then(() => true, () => false).then(ok => {
    utilityParentPort!.postMessage({ type: "mengbot:managed-desktop-result", requestId, ok });
  });
});
utilityParentPort?.on("message", event => {
  const message = event.data as { type?: unknown; requestId?: unknown; policy?: unknown } | undefined;
  if (message?.type !== "mengbot:managed-desktop-policy") return;
  const requestId = typeof message.requestId === "string" && message.requestId.length <= 100 ? message.requestId : undefined;
  let ok = true;
  try { managedPolicy.apply(message.policy); } catch { ok = false; }
  utilityParentPort!.postMessage({ type: "mengbot:managed-desktop-result", requestId, ok });
});
// A relay that arrives before the library exists waits for it; the acknowledgement does not.
utilityParentPort?.on("message", event => {
  const message = event.data as { type?: unknown; requestId?: unknown; library?: unknown } | undefined;
  if (message?.type !== "mengbot:managed-library") return;
  const requestId = typeof message.requestId === "string" && message.requestId.length <= 100 ? message.requestId : undefined;
  let ok = true;
  if (state.orgLibrary) ok = state.orgLibrary.applyRelay(message.library ?? null).ok;
  else state.pendingOrgLibraryRelay = { library: message.library ?? null };
  utilityParentPort!.postMessage({ type: "mengbot:managed-desktop-result", requestId, ok });
});
// Deliberately no HTTP equivalent: only Electron sets the organization identity, endpoint and model capability.
utilityParentPort?.on("message", event => {
  const message = event.data as { type?: unknown; requestId?: unknown; connection?: unknown } | undefined;
  if (message?.type !== "mengbot:managed-desktop") return;
  const requestId = typeof message.requestId === "string" && message.requestId.length <= 100 ? message.requestId : undefined;
  void companyRuntimeStarted.then(() => managedDesktop.apply(message.connection)).then(() => {
    utilityParentPort!.postMessage({ type: "mengbot:managed-desktop-result", requestId, ok: true });
  }, () => {
    utilityParentPort!.postMessage({ type: "mengbot:managed-desktop-result", requestId, ok: false, error: "Company connection could not be applied. Reconnect from desktop Settings." });
  });
});

// Identity, source thread, depth and route family come from this server-side record; caller fields are assertions, never authority.
const MAX_CREATED_BOT_INSTRUCTIONS = 4_000;
// Only an orphan backstop: normal terminal paths revoke a capability synchronously.
// Standing bearer tokens for bots running outside this server (external-runtimes.json, mode 600): peer comms on one thread only; missing bindings fail closed.
function externalRuntimeMayCall(method: string, path: string): boolean {
  if (method === "GET") return path === "/api/internal/agents" || path === "/api/internal/assignment-status";
  return method === "POST" && path === "/api/internal/coordinate-bots";
}
// The bearer is part of the engine's launch contract, so it stays stable per bot, thread and grants; the record behind it is per turn and honoured only during one.
/** `generation` undefined: every such turn on the thread. */
/** Revokes earlier turns' records but keeps the thread's bearers, so its engine stays warm. */
/** Also retires the thread's bearers, so nothing that still holds one is honoured again. */
function revokeAllInternalCapabilities(): void {
  computerSelectionTurns.clear();
  internalCapabilities.clear();
  sessionCredentials.clear();
  // foreignTurns stays: a foreign turn can still write while its engine is torn down, and only its own end judges it.
  activeInternalGenerationByThread.clear();
  internalGenerationByProviderTurn.clear();
}

function revokeInternalCapabilityForProviderEvent(event: RuntimeEvent): void {
  if (!event.turnId) return;
  const owner = internalGenerationByProviderTurn.complete(event.threadId, event.turnId);
  if (!owner) return;
  revokeInternalCapabilityGeneration(owner.threadId, owner.generation);
}

/** Constant-time comparisons, so the check does not leak a matching prefix length. */
function authorizedInternalCapability(header: string | string[] | undefined): InternalCapability | null {
  const got = Buffer.from(Array.isArray(header) ? "" : (header ?? ""));
  for (const [token, capability] of internalCapabilities) {
    if (!internalCapabilityIsActive(capability)) {
      internalCapabilities.delete(token);
      continue;
    }
    const expected = Buffer.from(`Bearer ${token}`);
    if (got.length === expected.length && timingSafeEqual(got, expected)) return capability;
  }
  return externalRuntimeCapability(header);
}

const MAX_WORKSPACE_BOTS = 100;
 researchAvailability.available();
// Latest direct request per thread, kept past Stop until completion or failure cleanup; unknown continuations deliberately lose proof.
const STEP_CAP_NOTE = "Continue this work item. Do only the first Left item. Do not re-read finished work. Update Left when done.";
const teamSetupDecisionText = (request: TeamSetupRequest): string =>
  `MengBot team setup decision ${request.requestId}: ${JSON.stringify(request.result)}. Report this exact result and continue the user's already requested work. Do not ask for confirmation again or repeat this setup/deletion. A denied or cancelled operation did not authorize any substitute action. Existing thread models were not changed.`;
const connectionUpdateText = (labels: readonly string[]): string =>
  `MengBot connection update: the user securely connected ${labels.join(", ")}. Continue the task that paused for this connection. Do not ask them to connect it again.`;

function reconcileParkedNode(node: HandoffView): boolean {
  if (node.status !== "waiting" || !node.cards?.length) return false;
  const messages = store.messagesFor(node.threadId);
  for (const id of node.cards) {
    const message = messages.find((item) => item.id === id);
    if (!message) continue;
    const request = message.card?.teamSetupRequest;
    if (request?.result) {
      if (!coordinator.answerNode(node.id, teamSetupDecisionText(request))) return false;
      if (!request.resumed) store.patchMessage(node.threadId, message.id, { card: { ...message.card!, teamSetupRequest: { ...request, resumed: true } } });
      return true;
    }
    if (message.card?.mcpRequest && mcpRequests.decided(node.threadId, message.id)) return mcpRequests.resume(node.threadId, message.id, (text) => coordinator.answerNode(node.id, text));
    if (isMcpSignInCard(message)) {
      const heard = mcpSignInCards.parkedAnswer(message.connector);
      if (!heard) continue;
      if (!coordinator.answerNode(node.id, heard)) return false;
      store.patchMessage(node.threadId, message.id, { connector: { ...message.connector, resumed: true } });
      return true;
    }
    if (message.connector) {
      const cards = connectorCards(node.threadId, message.connector.resumeKey);
      if (cards.some((item) => item.connector?.dismissed || item.connector?.status !== "connected")) continue;
      if (!coordinator.answerNode(node.id, connectionUpdateText(cards.map((item) => item.connector!.label)))) return false;
      for (const item of cards) store.patchMessage(node.threadId, item.id, { connector: { ...item.connector!, resumed: true, error: undefined } });
      return true;
    }
    const secret = message.secret;
    if (secret && !secret.superseded && (secret.provided || secret.dismissed)) {
      if (!coordinator.answerNode(node.id, secretCards.updateText(message.id, secret, secret.provided ? "provided" : "dismissed"))) return false;
      if (!secret.resumed) store.patchMessage(node.threadId, message.id, { secret: { ...secret, resumed: true, error: undefined } });
      return true;
    }
    const signIn = message.signIn;
    const signedIn = signIn && !signIn.superseded ? signInOutcome(signIn) : null;
    if (signIn && signedIn) {
      if (!coordinator.answerNode(node.id, signInResumePrompt(signIn.site, signedIn))) return false;
      if (!signIn.resumed) store.patchMessage(node.threadId, message.id, { signIn: { ...signIn, resumed: true, error: undefined } });
      return true;
    }
  }
  return false;
}

/** A goal run's step ends plainly: the run routes its own steps, so the runtime never runs a step a second time. */
/** Call before the Stop cancels the node, while the cards are still its own. */
function directRootPending(threadId: string): boolean {
  return coordinator.active().some((n) => !n.parentId && !n.groupId && n.threadId === threadId &&
    (n.status === "waiting" || n.status === "resume" || n.status === "queued"));
}

// A running conversation keeps its exact bot settings: another thread or a changed default must not retarget its tools.
 engineMemory.useTurnOrder(createTurnOrder({ turn: (threadId) => directRequestOwners.get(threadId), unattended: (threadId) => isUnattended(store.botByThread(threadId)?.id, threadId), running: (threadId) => coordinator.active().filter((node) => node.threadId === threadId && node.status === "running"), roomLine: (threadId) => [...(groupTurnOperations.get(store.groupByThread(threadId)?.id ?? "") ?? [])].some((operation) => operation.threadId === threadId && operation.requestMessageId !== undefined) }));  engineMemory.useWaits(waitWords);
/** Must match what startTurn admits for a direct thread. */
function requestedTaskBot(botId: string, rawThreadId: unknown): BotRecord {
  const profile = store.bot(botId);
  if (!profile) throw Object.assign(new Error("no such bot"), { status: 404 });
  if (rawThreadId !== undefined && (typeof rawThreadId !== "string" || !/^[\w-]+$/.test(rawThreadId))) {
    throw Object.assign(new Error("threadId must be a task id"), { status: 400 });
  }
  const threadId = typeof rawThreadId === "string" ? rawThreadId : profile.threadId;
  const task = store.projectBotForTask(botId, threadId);
  if (!task) throw Object.assign(new Error("no such task"), { status: 404 });
  return task;
}

async function interruptAllDirectThreads(botId: string): Promise<void> {
  const threads = store.tasks(botId).filter((task) => task.busy || directTurnDispatchClaims.has(task.threadId) || coordinator.activeDirect(task.threadId));
  // Revoke every sibling before yielding to any provider teardown.
  for (const task of threads) {
    cancelDirectTurnDispatch(botId, task.threadId);
    revokeInternalCapabilitiesForThread(task.threadId);
  }
  await Promise.all(threads.map((task) => interruptDirectThread(botId, task.threadId)));
}
function turnAttachmentKey(threadId: string, turnId?: string): string {
  return `${threadId}:${turnId ?? "active"}`;
}

function purgeTurnAttachmentsForThread(threadId: string): void {
  for (const [key, attachments] of turnAttachmentsByTurn) {
    if (!key.startsWith(`${threadId}:`)) continue;
    turnAttachmentsByTurn.delete(key);
    for (const attachment of attachments) {
      deleteAttachment(attachment.path);
    }
  }
}

const dataSheets = new DataSheetRegistry({
  broadcast: (frame) => broadcast({ ...frame }),
  dropResult: async (botId, name) => {
    if (dataEngine.unavailable() !== null) return;
    await (await dataEngine.forBot(botId)).dropResult(name);
  },
});
function dataExportRoots(bot: { id: string; cwd?: string }): string[] {
  const downloads = join(homedir(), "Downloads");
  return [...(existsSync(downloads) ? [downloads] : []), ...(bot.cwd ? [bot.cwd] : []), workspaceDir(bot.id)];
}
/** Only with a connection and for a bot allowed to use it (connected apps on; scopes and grants name highlevel). */
 const controlLeaseIdSchema = z.string().min(16).max(120).regex(/^[A-Za-z0-9_-]+$/);
function starterNotes(botId: string): Array<{ path: string; text: string }> {
  const notes: Array<{ path: string; text: string }> = [];
  const index = readMemoryFile(botId).text;
  if (index.trim()) notes.push({ path: "MEMORY.md", text: index });
  for (const topic of listMemoryTopics(botId).sort((a, b) => a.name.localeCompare(b.name))) {
    const text = readMemoryTopic(botId, topic.name);
    if (text?.trim()) notes.push({ path: `memory/${topic.name}`, text });
  }
  return notes;
}

function packageImportDeps(selection: ModelSelection): PackageImportDeps {
  return {
    store,
    routines: state.routines!,
    skills: { install: installSkill, setEnabled: setSkillEnabled, installOrg: installOrgSkill },
    memory: { writeIndex: writeMemoryFile, writeTopic: writeMemoryTopic },
    mcp: { servers: () => cfg.mcpServers ?? {}, refusal: mcpPolicyRefusal, persist: persistMcpServers },
    sections: { writeBrief: (section, text) => void writeSectionContext(section, text) },
    images: {
      save: (bytes, mime) => {
        const avatarUrl = botAvatarUrlFromStoredPath(saveImage(Buffer.from(bytes), mime).path);
        if (!avatarUrl) throw new Error("A picture in this package could not be stored");
        return avatarUrl;
      },
    },
    defaultSelection: () => selection, botLimit,
    presets: presetStore,
  };
}

 // Settled by one tiny test message through each AI it could be (server/tested-ai.ts).
/** The start-up read of every engine: routines and room handoffs wait for it; a turn waits only for its own engine's probe. */
const presetStore = createPresetStore();
  const { stopThreadForPerson, stopOnTypedCommand, restartForPerson } = createPersonStop({
  store, routines: () => state.routines, handoffs: () => handoffs, interruptDirectThread, clearUnattended,
  stopGoal: (threadId) => oneOnOneGoals.stop(threadId), markStopped: (threadId) => personStops.stop(threadId, liveTurns.running(threadId), directTurnDispatchClaims.has(threadId)), working: (botId, threadId) => threadBusy(botId, threadId) || coordinator.activeDirect(threadId), asking: (threadId) => coordinator.awaitingAnswer(threadId) || Boolean(openPersonCard(threadId)), language: threadLanguage,
}); const botNameClash = createBotNameClash({ store, people: () => teamMessages.people(), profileName: () => cfg.profile?.name });
const refusedHandoffs = createRefusedHandoffs({ bots: () => store.bots, runOf: (threadId) => (state.routines?.isActiveThread(threadId) ? state.routines.runForThread(threadId) ?? undefined : undefined), writerOf: (routineId) => cloudRoutineAuthors?.writer(routineId), askedPerson: teamOwners.routing.askedPerson, theirOwn: (threadId, person) => audienceMember(teamHost.audienceOf(threadId)) === person, inbox: () => teamMessages.inbox, language: conversationLanguage }); const { listBotSkills, readBotSkillFile } = skillsHost;       // The sleep handshake of a plan that sleeps (server/cloud-power.ts), made just before the server listens.
const { cloudHealth, cloudSigned } = createCloudSignedHost({ cloudHome: CLOUD_HOME, sessions, power: () => state.cloudPower, box: () => botBox.report(), teamAdmin: teamAdminHost(), policyChanged: nudgeCloudTeamPolicy, plan: (cancelled) => routineHolds?.plan(cancelled), planTier: (tier) => cloudPlanTier.set(tier), memberLeft: (email) => leaveTeam ? leaveTeam(email).then((result) => { botApi.manager.revokeMintedBy(personKey({ id: "", email })); teamOwners.left(email); teamMessages.inbox.forget(personKey({ id: "", email })); forgetSetupPresser(store, personKey({ id: "", email })); devsReports.forget(personKey({ id: "", email })); return result; }) : Promise.reject(new Error("not a team")), health: { store, bus, dataDir: DATA_DIR, eventsDir: EVENTS_DIR, version: serverVersion(), image: process.env.MB_CLOUD_IMAGE,
  engines: () => registry.instances().map((instance) => ({ instanceId: instance.instanceId, driverKind: instance.driverKind, snapshot: registry.knownSnapshot(instance.instanceId) })),
  connectors: () => emailHost.health(highlevelHost.health(composio.configured(cfg) ? composio.connectedServices(cfg) : null)),
  browser: () => ({ available: browserReady(undefined), installing: Boolean(state.browserEngineInstall), interrupted: browserRuntime.interruptedCount() }), firstHour: () => firstHourHooks.health(), ...(engineMemory.enabled ? { room: () => engineMemory.dayPressure() } : {}) } });
/** The bundled models.dev catalog, read lazily: its vendor costs are what the model rows price themselves from. */
const modelPriceCatalog = new ModelCatalogStore({ dataDir: DATA_DIR });

// Prices ride the model catalog: read once when the app opens and conditionally on its ETag, never per request.
void (async () => {
  try {
    const result = await modelPriceCatalog.refresh({ force: true });
    if (result === "updated" || result === "not-modified") broadcast({ kind: "config", ...configStatus() });
  } catch {
    // An offline start keeps the bundled snapshot; the rows say how old it is.
  }
})();

// Before the new-bot default is read: a saved default may name the engine.
await retryComputerEngineMove();
// Built-in Memory Eternal: bundled desktop installs get the long-term memory MCP server without manual setup.
try {
  if (ensureBuiltinMemoryEternal({ cfg, persist: persistMcpServers, resourcesPath: process.env.MB_RESOURCES_PATH, execPath: process.execPath, env: process.env, dataDir: DATA_DIR })) {
    console.log("[memory-eternal] built-in MCP server is ready");
  }
} catch (error) {
  console.warn(`[memory-eternal] built-in MCP setup failed: ${error instanceof Error ? error.message : String(error)}`);
}
mcpServersHost.boot();
if (store.needsSeed()) await Promise.race([cloudCreditStarted, new Promise(resolve => setTimeout(resolve, 15_000).unref())]);
if (store.needsSeed()) { firstEngineRead(); await refreshUnsetModelSelections(); }
else state.enginesRead = registry.readAtStart(enginesByUse([cfg.defaultModelSelection, ...store.bots.map((bot) => bot.modelSelection)]), firstEngineRead).then(async ({ engines, changed }) => {
  await refreshUnsetModelSelections(engines); if (changed) broadcast({ kind: "config", ...configStatus() });
}).catch((error) => console.warn(`[engines] reading the engines at start failed: ${error instanceof Error ? error.message : String(error)}`)).finally(() => { state.enginesRead = null; });
const startupCatalogs = registry.instances().flatMap((instance) =>
  instance.startupModelRefresh ? [instance.startupModelRefresh] : []);
for (const pending of startupCatalogs) {
  void pending.then(async () => {
    try { await refreshUnsetModelSelections(); }
    catch (error) {
      console.warn(`[engines] refreshing the new-bot default after model discovery failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    broadcast({ kind: "config", ...configStatus() });
  }, () => {});
}
applyChineseBotNames(store, DATA_DIR, appLanguage());
// The removed “由客户端托管” switch becomes an employee once, here: a place that had it on ran every turn in the
// DeepSeek Harness app, which is exactly what a DeepSeek Harness employee is now. The flag leaves the stored settings
// in the same pass, so a settings window that still remembers it cannot put it back.
try {
  const migrated = migrateClientHostedEmployee({
    ai: cfg.ai,
    bots: store.bots.map((bot) => ({ id: bot.id, name: bot.name, clientKind: bot.clientKind })),
    at: Date.now(),
    create: (employee) => store.createBot({
      name: employee.name,
      clientKind: employee.clientKind,
      clientWorkspace: employee.clientWorkspace,
      migratedFrom: employee.migratedFrom,
    }).id,
    clearFlag: () => {
      saveConfig({ ai: { ...cfg.ai, clientHosted: undefined } });
      // The stored copy is the truth from here on: the in-memory settings stop carrying the old switch too.
      Object.assign(cfg, loadConfig());
    },
  });
  if (migrated.cleared) {
    console.log(`[employees] the hosting switch is gone${migrated.created ? `: employee “${migrated.created.name}” now runs the turns` : ""}`);
    broadcast({ kind: "config", ...configStatus() });
  }
} catch (error) {
  console.error(`[employees] turning the old hosting switch into an employee failed: ${error instanceof Error ? error.message : String(error)}`);
}
// Client employees used to be named after the program (“DeepSeek Harness”). They now get a brand and a given name
// (“deepseek 小梦”); only the old default labels are touched, once, and the employee keeps its folder and threads.
try {
  const renamed = renameLegacyClientEmployees(store.bots, (id, name) => { store.patchBot(id, { name }); });
  for (const change of renamed) console.log(`[employees] renamed “${change.from}” to “${change.to}”`);
} catch (error) {
  console.error(`[employees] renaming client employees failed: ${error instanceof Error ? error.message : String(error)}`);
}
const firstHourFresh = Boolean(CLOUD_PERSONAL) && store.needsSeed(); testedAi.seed({ defaultBot: !CLOUD_TEAM, language: appLanguage(), ...(firstHourFresh ? { intro: (bot) => greetingMessage(bot, { name: cfg.profile?.name }, cfg.language) } : {}) }); moveFreeze.hold(() => { if (!CLOUD_TEAM) ensureDefaultBot(store, { dataDir: DATA_DIR, language: appLanguage() }); }, () => {}); if (CLOUD_TEAM) readTeamRolesWith((email) => sessions.list().filter((session) => session.email?.toLowerCase() === email && session.teamRole).sort((a, b) => b.createdAt - a.createdAt)[0]?.teamRole ?? null); if (CLOUD_TEAM) void mengbotOwnChat.claimAll();
hostedModels?.reconcile(store);
if (skillsLibraryEnabled(cfg)) {
  try {
    const sweep = runSkillsLibraryBootSweep({
      bots: store.bots,
      patch: (botId, assignedSkills) => {
        store.patchBot(botId, { assignedSkills });
      },
    });
    const applied = sweep.outcomes.filter((outcome) => outcome.outcome !== "skipped").length;
    if (sweep.outcomes.length) {
      console.log(`[skills-library] boot sweep: ${applied} skill(s) migrated or deduplicated, ${sweep.outcomes.length - applied} skipped`);
    }
  } catch (error) {
    console.error(`[skills-library] boot sweep failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
// Reconcile stale bot references before Electron can ACK the journal, so id reuse never attaches a bot to someone else's new account.
try {
  const committedProfileIds = new Set(browserCleanup.committedProfileIds());
  for (const bot of store.bots) {
    if (bot.browserProfile && committedProfileIds.has(bot.browserProfile)) {
      store.patchBot(bot.id, { browserProfile: undefined });
    }
  }
} catch (error) {
  state.browserCleanupReferencesReconciled = false;
  console.error(
    `browser cleanup: could not reconcile committed profile references: ${error instanceof Error ? error.message : String(error)}`,
  );
}
// Replay only after the secondary write above is durable.
if (state.browserCleanupReferencesReconciled) browserCleanup.startPending();

/** Strips provider session ids (resumeCursors) here, not at call sites, so no broadcast or paired phone ever gets them. */
const wireTrustedApprovalBot = (bot: NonNullable<ReturnType<typeof store.bot>>) => {
  const { resumeCursors: _resumeCursors, tasks, approvalGrant: _approvalGrant, lastProfileRequestId: _lastProfileRequestId, lastTeamSetupReceipt: _lastTeamSetupReceipt, packageBase: _packageBase, assignedSkills: _assignedSkills, mainThreadChoice: _mainThreadChoice, ...rest } = bot;
  const awaiting = state.threadsAwaitingTeammates();
  return { ...rest, approvalMode: approvalModeFor(rest), mainThreadId: botMainThread(bot.id), avatarUrl: rest.avatarUrl ?? null, ...(tasks ? { tasks: tasks.map((task) => wireTask(task, bot.modelSelection, awaiting)) } : {}) };
};

function previewSystemPrompt(bot: BotRecord) {
  const persona = botPersona(bot);
  const instance = registry.get(bot.modelSelection.instanceId);
  const caps = instance?.adapter.capabilities;
  const teamComputer = inheritedTeamComputer(bot);
  const previewComputer = teamComputer ? "cloud" : bot.computer;
  const computerPromptKind = resolveComputerPromptKind({
    kind: previewComputer === "vm" ? "vm" : previewComputer === "cloud"
      ? bot.cloudBackend === "vps" ? "vps" : "box" : previewComputer === "local" ? "local" : null,
    vmPrivate: localVmMode(cfg) === "per-bot",
  });
  const peers = reachablePeers(store.bots, bot);
  const coordination = chiefLevel(bot)
    ? chiefOfStaffSystemPrompt(bot.id, store.bots, true, chiefEscalationsEnabled(cfg))
    : peers.length > 0
      ? peerRosterSystemPrompt(peers, bot)
      : "";
  const agentsMounted = caps?.agentsMcp === true;
  const previewPlan = resolveSurface({
    destination: previewComputer,
    browserOn: caps?.browserMcp === true && builtInBrowserEnabled(cfg) && bot.browser !== false,
  });
  const privateWorkspace = instance && supportsWorkspaceFiles(instance.driverKind);
  const built = buildSystemPrompt(persona, bot.soul ?? "", [
    gearPart(bot.gear),
    { id: "user-profile", label: "About the user", text: userProfileSystemPrompt(teamHost.profileFor(CLOUD_TEAM ? botMainThread(bot.id) ?? "" : bot.threadId, cfg.profile)) },
    {
      id: "setup",
      label: "Setup",
      text: setupSystemPrompt(agentsMounted && setupModeActive({ soul: bot.soul, description: bot.description, text: "" }), {
        skills: skillAuthoringEnabled(cfg),
        cwd: bot.cwd,
        connectedApps: setupConnectedApps(bot, caps?.composioMcp === true,
          caps?.composioMcp === true && bot.composio !== false && composio.configured(cfg)),
      }),
    },
    { id: "shell", label: "Long-running commands", text: privateWorkspace ? longCommandsPrompt(computerPromptKind) : "" },
    { id: "computer", label: "Computer", text: computerPrompt(computerPromptKind) },
    { id: "team-computer", label: "Team computer", text: teamComputerPrompt(teamComputer) },
    { id: "plan", label: "Surface", text: previewPlan.computer === undefined ? "" : surfacePrompt({
      computer: previewPlan.computer && previewPlan.computer !== "off" && computerPromptKind ? previewPlan.computer : null,
      browser: previewPlan.computer === undefined ? false : previewPlan.browser,
    }, { note: previewPlan.note, cloudHome: Boolean(CLOUD_HOME), ownComputer: CLOUD_HOME && agentsMounted && lendingEnabled() ? sharedComputers.known(CLOUD_HOME_LENDER) : undefined }) },
    { id: "cloud-home", label: "My Cloud", text: CLOUD_HOME ? cloudHomePrompt(agentsMounted && lendingEnabled(), syncedFolders(DATA_DIR), sharedComputers.known(CLOUD_HOME_LENDER), CLOUD_PERSONAL) + firstHourHooks.prompt(bot.id, bot.threadId) : "" },
    { id: "composio", label: "Connected apps", text: caps?.composioMcp && bot.composio !== false && composio.configured(cfg) ? composioSystemPrompt(bot.connectorTools) + describeConnectorScopes(bot.connectorScopes) : "" },
    { id: "highlevel", label: "HighLevel", text: caps?.highlevelMcp === true && highlevelHost.mounts(bot) ? highlevelHost.prompt(bot) : "" }, { id: "email", label: "Email", text: caps?.highlevelMcp === true ? emailHost.prompt(bot) : "" },
    ...phones.previewParts(bot, caps?.deviceMcp === true),
    { id: "mcp", label: "MCP servers", text: caps?.customMcp ? customMcpPrompt(Object.keys(engineMcpServers(bot)), mcpServersHost.off(bot)) : "" }, { id: "to-connect", label: "Connections to make", text: cloudConnections.prompt(bot) },
    { id: "browser", label: "Browser", text: previewPlan.browser ? browserPromptFor(bot, agentsMounted) : "" },
    { id: "coordination", label: "Team", text: agentsMounted && coordination ? ` ${coordination}` : "" },
    { id: "credential", label: "Credentials", text: agentsMounted ? CREDENTIAL_PROMPT : "" },
    { id: "routine", label: "Triggers", text: agentsMounted ? TRIGGER_PROMPT : "" },
    { id: "profile", label: "Profile changes", text: agentsMounted ? PROFILE_PROMPT : "" },
    { id: "market-hiring", label: "Hiring from the market", text: agentsMounted && bot.defaultBot ? MARKET_HIRING_PROMPT : "" },
    { id: "section-context", label: "Section context", text: sectionContextSystemPrompt(bot.section) },
    { id: "team-memory", label: "Team memory", text: teamMemory.systemPrompt(bot.section) + (agentsMounted ? TEAM_MEMORY_PROMPT : "") },
    teamAvailabilityPart(agentsMounted && coordination ? peers : []),
    { id: "memory", label: "Memory", text: memorySystemPrompt(bot.id, { managedWrites: agentsMounted, fileTools: Boolean(privateWorkspace), enabled: bot.memoryEnabled !== false }) },
    { id: "skills", label: "Skills index", text: privateWorkspace ? skillsHost.skillsIndex(bot, undefined, instance) : "" },
  ], agentsMounted ? { env: agentsToolBridgeEnv(cfg, bot, instance && turnEngine(instance, providerConfigs(), registry.lastSnapshot(instance.instanceId), bot.cwd ?? undefined)) } : undefined,
  { replyStyle: bot.replyStyle, workMode: parseWorkMode(bot.workMode), nativeCodingPrompt: nativeCodingPromptForDriver(instance?.driverKind) });
  const totalBytes = built.sections.reduce((n, s) => n + s.bytes, 0);
  return {
    sections: built.sections,
    totalBytes,
    approxTokens: Math.ceil(totalBytes / 4),
    note:
      "Preview from current bot settings, not the exact prompt of a running task. Task folders, notes, recall, selected skills and available connections can change the dispatched prompt. Token count is an estimate.",
  };
}

async function botOverview(bot: BotRecord): Promise<BotOverview> {
  const connectedApps = await connectedAppsFacts(
    composio.configured(cfg),
    composio.connectorAvailability(cfg),
    () => composio.connectedServices(cfg),
  );
  const engine = registry.get(bot.modelSelection.instanceId)?.adapter.capabilities ?? null;
  const sectionPeers = reachablePeers(store.bots, bot).length;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Profile-change rows land asynchronously; flush so a client sees its own change.
  await flushProfileHistory(bot.id);
  const recent = readHistory(bot.id, 5).map((r) => ({ at: r.at, summary: r.summary }));
  return buildBotOverview({
    bot: {
      name: bot.name,
      title: bot.title,
      description: bot.description,
      soul: bot.soul,
      computer: bot.computer,
      cloudBackend: bot.cloudBackend,
      cwd: bot.cwd,
      autoApprove: bot.autoApprove,
      approvalMode: approvalModeForTurn(bot),
      approvePeerComms: bot.approvePeerComms,
      peers: bot.peers,
      composio: bot.composio,
      connectorTools: bot.connectorTools,
      browser: bot.browser,
      chiefOfStaff: bot.chiefOfStaff,
      managedSections: bot.managedSections,
    },
    routines: state.routines!.listRoutines()
      .filter((routine) => routine.botId === bot.id)
      .map((routine) => ({
        id: routine.id,
        name: routine.name,
        enabled: routine.enabled,
        schedule: routine.schedule,
        nextRunAt: routine.nextRunAt,
      })),
    runs: state.routines!.listRuns()
      .filter((run) => run.botId === bot.id)
      .map((run) => ({
        routineId: run.routineId,
        status: run.status,
        finishedAt: run.finishedAt,
        startedAt: run.startedAt,
        scheduledFor: run.scheduledFor,
      })),
    webhooks: webhooks.list()
      .filter((webhook) => webhook.botId === bot.id)
      .map((webhook) => ({ name: webhook.name, enabled: webhook.enabled })),
    skills: listBotSkills(bot).map((skill) => ({
      name: skill.name,
      description: skill.description,
      enabled: skill.enabled,
    })),
    engine,
    browserEnabled: builtInBrowserEnabled(cfg),
    cloudHome: Boolean(CLOUD_HOME),
    connectedApps,
    sectionPeers,
    timeZone,
    recent,
  });
}

/** Defense in depth against hand-edited records. Delegation uses the receiving bot's grant, never the sender's, except a Chief's (delegatedLevel). */
/** Routine requests keep their rule (direct-apply.ts) until Triggers v2 replaces the routine tools. */
function routineAppliesDirectly(botId: string, threadId: string, targetBotId: string): DirectApply | null {
  return directApply({ fullAccess: fullAccessForSource(botId, threadId), botId, targetBotId, blocked: cloudGuestDriven(threadId) || !connectorThread(botId, threadId) });
}

function peerReviewRequired(bot: BotRecord, threadId: string): boolean {
  return Boolean(bot.approvePeerComms && !fullAccessForSource(bot.id, threadId));
}

/** Custom transitions never go over loopback HTTP (a bot's shell could curl it); only Electron's private utility-process channel delivers them. */
function handleDesktopTrustedApprovalMessage(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const message = raw as Record<string, unknown>;
  const grantTarget = (bot: BotRecord) => bot.approvalGrant?.threadOnly
    ? store.projectBotForTask(bot.id, bot.approvalGrant.threadId!) : bot;
  const grantSupported = (bot: BotRecord, mode: ApprovalMode) => supportsApprovalMode(
    grantTarget(bot)?.modelSelection, mode) &&
    (!bot.approvalGrant?.allThreads || store.tasks(bot.id).every(task => supportsApprovalMode(
      task.modelSelection ?? bot.modelSelection, mode)));
  const clearGrant = (bot: BotRecord) => store.patchBot(bot.id, {
    ...(!bot.approvalGrant?.threadOnly ? { approvalMode: "ask" as const, autoApprove: false } : {}),
    approvalGrant: undefined,
  });
  const threadCanReceiveGrant = (bot: BotRecord): boolean => {
    const threadId = bot.approvalGrant?.threadId;
    if (!threadId) return true;
    const target = store.projectBotForTask(bot.id, threadId);
    return Boolean(target && (bot.approvalGrant?.threadOnly ||
      registry.cliTarget(target.modelSelection.instanceId)?.driverKind === registry.cliTarget(bot.modelSelection.instanceId)?.driverKind));
  };
  if (message.type === "approval-trusted-mode-commit") {
    const requestId = typeof message.requestId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(message.requestId)
      ? message.requestId
      : null;
    const botId = typeof message.botId === "string" && /^[\w-]{1,128}$/.test(message.botId)
      ? message.botId
      : null;
    const mode = message.mode === "full" || message.mode === "custom" ? message.mode : null;
    if (!requestId) return true;
    if (!botId || !mode) return true;
    const bot = store.bot(botId);
    if (
      bot?.approvalGrant?.requestId === requestId &&
      bot.approvalGrant.mode === mode &&
      bot.approvalGrant.phase === "committed" &&
      (bot.approvalGrant.threadOnly || bot.approvalMode === mode) &&
      threadCanReceiveGrant(bot) &&
      grantSupported(bot, mode)
    ) {
      if (bot.approvalGrant.allThreads && mode === "full") {
        store.setAllThreadApprovalMode(botId, mode);
      } else if (bot.approvalGrant.refreshPermissions && bot.approvalGrant.threadId) {
        store.refreshTaskPermissions(botId, bot.approvalGrant.threadId);
      } else if (bot.approvalGrant.threadId) {
        store.patchTask(botId, bot.approvalGrant.threadId, { approvalMode: mode, autoApprove: false });
      }
      if (bot.approvalGrant) store.patchBot(botId, { approvalGrant: undefined });
      postDesktopPrivateMessage({ type: "approval-trusted-mode-commit-result", requestId, ok: true, bot: wireBot(store.bot(botId)!) });
    } else if (bot?.approvalGrant?.requestId === requestId) {
      clearGrant(bot);
      postDesktopPrivateMessage({ type: "approval-trusted-mode-commit-result", requestId, ok: false });
    } else {
      postDesktopPrivateMessage({ type: "approval-trusted-mode-commit-result", requestId, ok: false });
    }
    return true;
  }
  if (message.type === "approval-trusted-mode-confirm") {
    const requestId = typeof message.requestId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(message.requestId)
      ? message.requestId
      : null;
    const botId = typeof message.botId === "string" && /^[\w-]{1,128}$/.test(message.botId)
      ? message.botId
      : null;
    const mode = message.mode === "full" || message.mode === "custom" ? message.mode : null;
    if (!requestId) return true;
    const confirm = (ok: boolean, error?: string) => {
      postDesktopPrivateMessage({
        type: "approval-trusted-mode-confirm-result",
        requestId,
        ok,
        ...(error ? { error } : {}),
      });
    };
    if (!botId || !mode) {
      confirm(false, "The approval confirmation was invalid");
      return true;
    }
    const bot = store.bot(botId);
    if (
      bot?.approvalGrant?.requestId === requestId &&
      bot.approvalGrant.mode === mode &&
      bot.approvalGrant.phase === "prepared" &&
      (bot.approvalGrant.threadOnly || bot.approvalMode === mode)
    ) {
      if (!grantSupported(bot, mode)) {
        clearGrant(bot);
        confirm(false, "This provider does not support the selected approval level");
        return true;
      }
      store.patchBot(botId, {
        approvalGrant: { ...bot.approvalGrant, requestId, mode, phase: "confirmed" },
      });
      confirm(true);
      return true;
    }
      // Ambiguous journal: revoke only this request, never a newer grant for the same bot.
    if (bot?.approvalGrant?.requestId === requestId) {
      clearGrant(bot);
    }
    confirm(false, "The approval confirmation no longer matches this bot");
    return true;
  }
  if (message.type === "approval-trusted-mode-activate") {
    const requestId = typeof message.requestId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(message.requestId)
      ? message.requestId
      : null;
    const botId = typeof message.botId === "string" && /^[\w-]{1,128}$/.test(message.botId)
      ? message.botId
      : null;
    const mode = message.mode === "full" || message.mode === "custom" ? message.mode : null;
    if (!requestId) return true;
    const activate = (ok: boolean, error?: string) => {
      postDesktopPrivateMessage({
        type: "approval-trusted-mode-activate-result",
        requestId,
        ok,
        ...(error ? { error } : {}),
      });
    };
    if (!botId || !mode) {
      activate(false, "The approval activation was invalid");
      return true;
    }
    const bot = store.bot(botId);
    if (
      bot?.approvalGrant?.requestId === requestId &&
      bot.approvalGrant.mode === mode &&
      bot.approvalGrant.phase === "confirmed" &&
      (bot.approvalGrant.threadOnly || bot.approvalMode === mode)
    ) {
      if (!grantSupported(bot, mode)) {
        clearGrant(bot);
        activate(false, "This provider does not support the selected approval level");
        return true;
      }
      // Still inert until Electron acknowledges this and requests finalization.
      store.patchBot(botId, { approvalGrant: { ...bot.approvalGrant, requestId, mode, phase: "activated" } });
      activate(true);
      return true;
    }
    if (bot?.approvalGrant?.requestId === requestId) {
      clearGrant(bot);
    }
    activate(false, "The approval activation no longer matches this bot");
    return true;
  }
  if (message.type === "approval-trusted-mode-finalize") {
    const requestId = typeof message.requestId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(message.requestId)
      ? message.requestId
      : null;
    const botId = typeof message.botId === "string" && /^[\w-]{1,128}$/.test(message.botId)
      ? message.botId
      : null;
    const mode = message.mode === "full" || message.mode === "custom" ? message.mode : null;
    if (!requestId) return true;
    const finalize = (ok: boolean, error?: string) => {
      postDesktopPrivateMessage({
        type: "approval-trusted-mode-finalize-result",
        requestId,
        ok,
        ...(error ? { error } : {}),
      });
    };
    if (!botId || !mode) {
      finalize(false, "The approval finalization was invalid");
      return true;
    }
    const bot = store.bot(botId);
    if (
      bot?.approvalGrant?.requestId === requestId &&
      bot.approvalGrant.mode === mode &&
      bot.approvalGrant.phase === "activated" &&
      (bot.approvalGrant.threadOnly || bot.approvalMode === mode) &&
      threadCanReceiveGrant(bot) &&
      grantSupported(bot, mode)
    ) {
      // Durable but still inert until Electron sends the commit release for this exact ACK.
      store.patchBot(botId, { approvalGrant: { ...bot.approvalGrant, requestId, mode, phase: "committed" } });
      finalize(true);
      return true;
    }
    if (bot?.approvalGrant?.requestId === requestId) {
      clearGrant(bot);
    }
    finalize(false, "The approval finalization no longer matches this bot");
    return true;
  }
  if (message.type !== "approval-trusted-mode-set") return false;
  const requestId = typeof message.requestId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(message.requestId)
    ? message.requestId
    : null;
  if (!requestId) return true;
  const respond = (result: { ok: boolean; bot?: ReturnType<typeof wireBot>; error?: string }) => {
    postDesktopPrivateMessage({
      type: "approval-trusted-mode-result",
      requestId,
      ...result,
    });
  };
  const botId = typeof message.botId === "string" && /^[\w-]{1,128}$/.test(message.botId)
    ? message.botId
    : null;
  if (!botId) {
    respond({ ok: false, error: "The bot id is invalid" });
    return true;
  }
  const mode = isApprovalMode(message.mode) ? message.mode : null;
  if (!mode) {
    respond({ ok: false, error: "The approval mode is invalid" });
    return true;
  }
  const existing = store.bot(botId);
  if (!existing) {
    respond({ ok: false, error: "No such bot" });
    return true;
  }
  const currentMode = approvalModeFor(existing);
  const threadId = message.threadId;
  if (message.allThreads !== undefined && (typeof message.allThreads !== "boolean" ||
    (message.allThreads && (threadId !== undefined || message.threadOnly === true ||
      message.modelSelection !== undefined || message.updateBotDefault !== undefined ||
      mode === "custom")))) {
    respond({ ok: false, error: "Invalid all-threads approval scope" });
    return true;
  }
  if (message.allThreads === true && mode === "ask") {
    const updated = store.setAllThreadApprovalMode(botId, "ask")!;
    void stopBotForEmergencyApprovalDowngrade(botId).then(
      () => respond({ ok: true, bot: wireBot(store.bot(botId) ?? updated) }),
      () => respond({ ok: false, error: "Approval was reset to Ask, but an active turn could not be stopped" }),
    );
    return true;
  }
  if (message.allThreads === true && (existing.approvalGrant || store.tasks(botId).some(task =>
      !supportsApprovalMode(task.modelSelection ?? existing.modelSelection, mode)))) {
    respond({ ok: false, error: "Finish this bot's approval change first. Every thread's provider must support this approval level." });
    return true;
  }
  // Edits and Auto are not elevated: one write, no two-phase grant. Only this channel may move a team off Custom.
  if (message.allThreads === true && (mode === "edits" || mode === "auto")) {
    if (!supportsApprovalMode(existing.modelSelection, mode)) {
      respond({ ok: false, error: "This provider does not support the selected approval level" });
      return true;
    }
    if (mode === "auto" && existing.computer === "local" && message.acknowledgeLocalAuto !== true &&
      [existing, ...store.tasks(botId).map(task => store.projectBotForTask(botId, task.threadId) ?? {})].some(owner => approvalModeFor(owner) !== "auto")) {
      respond({ ok: false, error: "Auto mode on this computer requires confirming the warning" });
      return true;
    }
    store.setAllThreadApprovalMode(botId, mode);
    respond({ ok: true, bot: wireTrustedApprovalBot(store.bot(botId)!) });
    return true;
  }
  if (message.threadOnly !== undefined && typeof message.threadOnly !== "boolean") {
    respond({ ok: false, error: "Invalid thread approval scope" });
    return true;
  }
  if (message.refreshPermissions !== undefined && message.refreshPermissions !== true) {
    respond({ ok: false, error: "Invalid permission refresh" });
    return true;
  }
  if (message.refreshPermissions === true) {
    const target = typeof threadId === "string" ? store.projectBotForTask(botId, threadId) : null;
    const savedMode = approvalModeFor({ ...existing, approvalGrant: undefined });
    if (message.threadOnly !== true || !target || message.allThreads === true || message.modelSelection !== undefined || message.updateBotDefault !== undefined || savedMode !== mode) {
      respond({ ok: false, error: "Choose this bot's approval level in bot settings before refreshing a thread" });
      return true;
    }
    if (existing.approvalGrant) {
      respond({ ok: false, error: "Finish this bot's pending approval change first" });
      return true;
    }
    if (!supportsApprovalMode(target.modelSelection, mode)) {
      respond({ ok: false, error: "This thread's provider does not support that approval level" });
      return true;
    }
    if (mode === "auto" && target.computer === "local" && approvalModeFor(target) !== "auto" && message.acknowledgeLocalAuto !== true) {
      respond({ ok: false, error: "Auto mode on this computer requires confirming the warning" });
      return true;
    }
    if (mode === "full" || mode === "custom") {
      store.patchBot(botId, { approvalGrant: { requestId, mode, phase: "prepared", threadId: target.threadId, threadOnly: true, refreshPermissions: true } });
    } else if (!store.refreshTaskPermissions(botId, target.threadId)) {
      respond({ ok: false, error: "That thread is no longer available" });
      return true;
    }
    respond({ ok: true, bot: wireTrustedApprovalBot(store.bot(botId)!) });
    return true;
  }
  if (message.threadOnly === true) {
    const target = typeof threadId === "string" ? store.projectBotForTask(botId, threadId) : null;
    if (!target || message.modelSelection !== undefined || message.updateBotDefault !== undefined) {
      respond({ ok: false, error: "Choose an existing thread for this approval change" });
      return true;
    }
    // An ambiguous scoped grant may be cleared, but never a different grant.
    const clearsOwnGrant = mode === "ask" && existing.approvalGrant?.threadOnly && existing.approvalGrant.threadId === threadId;
    if (existing.approvalGrant && !clearsOwnGrant) {
      respond({ ok: false, error: "Finish this bot's pending approval change first" });
      return true;
    }
    if (!supportsApprovalMode(target.modelSelection, mode)) {
      respond({ ok: false, error: "This thread's provider does not support that approval level" });
      return true;
    }
    if (mode === "auto" && target.computer === "local" && approvalModeFor(target) !== "auto" && message.acknowledgeLocalAuto !== true) {
      respond({ ok: false, error: "Auto mode on this computer requires confirming the warning" });
      return true;
    }
    if (mode === "full" || mode === "custom") {
      store.patchBot(botId, { approvalGrant: { requestId, mode, phase: "prepared", threadId: target.threadId, threadOnly: true } });
    } else {
      if (clearsOwnGrant) clearGrant(existing);
      store.patchTask(botId, target.threadId, { approvalMode: mode, autoApprove: mode === "auto", alwaysAllow: [] });
    }
    respond({ ok: true, bot: wireTrustedApprovalBot(store.bot(botId)!) });
    return true;
  }
  if (message.modelSelection !== undefined) {
    const target = typeof threadId === "string" ? store.projectBotForTask(botId, threadId) : null;
    if (mode !== "ask" || !target || typeof message.updateBotDefault !== "boolean") {
      respond({ ok: false, error: "A confirmed model switch must select a thread and Ask permissions" });
      return true;
    }
    const checked = checkedTaskModelSwitch(target, message.modelSelection, message.updateBotDefault, true, false, true);
    if (!checked.ok) { respond({ ok: false, error: checked.error }); return true; }
    try {
      store.switchTaskModel(botId, threadId as string, checked.selection, message.updateBotDefault, true,
        hostedModels?.resetTask(target.modelSelection, checked.selection));
      const fresh = { ...wireBot(store.bot(botId)!), approvalMode: approvalModeFor(store.bot(botId)!) };
      broadcast({ kind: "bot", bot: fresh });
      respond({ ok: true, bot: fresh });
    } catch {
      respond({ ok: false, error: "The model switch could not be saved. No settings were changed." });
    }
    return true;
  }
  if (threadId !== undefined) {
    const target = typeof threadId === "string" && /^[\w-]{1,128}$/.test(threadId)
      ? store.projectBotForTask(botId, threadId) : null;
    if (!target || (mode !== "full" && mode !== "custom") || currentMode !== mode || existing.approvalGrant) {
      respond({ ok: false, error: "Choose this bot's approval level in bot settings before applying it to an existing thread" });
      return true;
    }
    if (registry.cliTarget(target.modelSelection.instanceId)?.driverKind !== registry.cliTarget(existing.modelSelection.instanceId)?.driverKind) {
      respond({ ok: false, error: "Use the bot's provider on this thread before applying its approval level" });
      return true;
    }
  }
  const emergencyDowngrade = existing.busy && isEmergencyApprovalDowngrade(currentMode, mode);
  if (!supportsApprovalMode(existing.modelSelection, mode)) {
    respond({ ok: false, error: "Custom approval settings are available only for Codex bots" });
    return true;
  }
  if (
    mode === "auto" &&
    existing.computer === "local" &&
    approvalModeFor(existing) !== "auto" &&
    message.acknowledgeLocalAuto !== true
  ) {
    respond({ ok: false, error: "Auto mode on this computer requires confirming the warning" });
    return true;
  }
  const updated = store.patchBot(botId, {
    approvalMode: mode,
    autoApprove: mode === "auto",
    approvalGrant: mode === "full" || mode === "custom"
      ? { requestId, mode, phase: "prepared", ...(typeof threadId === "string" ? { threadId } : {}), ...(message.allThreads === true ? { allThreads: true } : {}) }
      : undefined,
  });
  if (!updated) {
    respond({ ok: false, error: "No such bot" });
    return true;
  }
  if (emergencyDowngrade) {
    // Fail closed: persist Ask before the first await, and answer only once the interrupt is issued so Electron cannot advance a newer selection meanwhile.
    void stopBotForEmergencyApprovalDowngrade(updated.id).then(
      () => respond({ ok: true, bot: wireBot(store.bot(updated.id) ?? updated) }),
      (error) => respond({
        ok: false,
        error: `Approval was reset to Ask, but the active turn could not be stopped: ${
          error instanceof Error ? error.message : String(error)
        }`,
      }),
    );
    return true;
  }
  respond({ ok: true, bot: wireTrustedApprovalBot(updated) });
  return true;
}

const storedAvatarExists = (avatarUrl: string): boolean =>
  attachmentExists(avatarUrl.slice("/api/attachments/".length));

const publicBotQueuedMessages = () => queuedSteerSnapshot((botId, threadId) => Boolean(store.taskByThread(botId, threadId)), waitWords.queued);

// Wider than busyBotId (setup and queued responders too), so polling clients never mistake a handoff for completion.
/** Holds a member for the thread it was handed to until that turn marks the bot busy. */
// Shared by the public and Chief room tools: authorization stays at each ingress.
function updateChannel(groupId: string, value: unknown): GroupRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Object.assign(new Error("body must be a JSON object"), { status: 400 });
  }
  const body = value as Record<string, unknown>;

  const existing = store.group(groupId);
  if (!existing) throw Object.assign(new Error("no such room"), { status: 404 });
  if (body.memberIds !== undefined && phoneSecretSubmissions.hasGroup(existing.id)) {
    throw Object.assign(new Error("this channel is securely saving a credential — try again when it finishes"), { status: 409 });
  }
  if (
    channelTaskBlocked(existing) &&
    (body.memberIds !== undefined || body.defaultResponder !== undefined || body.bulletin !== undefined || body.leadBotId !== undefined)
  ) {
    throw Object.assign(new Error("this channel is working or waiting on you — finish that turn first"), { status: 409 });
  }
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string") throw Object.assign(new Error("room name must be a string"), { status: 400 });
    const name = body.name.trim();
    if (!name) throw Object.assign(new Error("room name must not be empty"), { status: 400 });
    if (name.length > 100) throw Object.assign(new Error("room name must be at most 100 characters"), { status: 400 });
    if (!fitsOnOneLine(name)) throw Object.assign(new Error("room name must fit on one line"), { status: 400 });
    patch.name = name;
  }
  if (body.bulletin !== undefined) {
    if (typeof body.bulletin !== "string") throw Object.assign(new Error("bulletin must be a string"), { status: 400 });
    if (body.bulletin.length > 12_000) {
      throw Object.assign(new Error("bulletin must be at most 12000 characters"), { status: 400 });
    }
    patch.bulletin = body.bulletin;
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string") throw Object.assign(new Error("description must be a string"), { status: 400 });
    const trimmed = body.description.trim();
    if (!trimmed) patch.description = undefined;
    else if (/[\n\r]/.test(trimmed)) throw Object.assign(new Error("description must be a single line"), { status: 400 });
    else if (trimmed.length > 120) throw Object.assign(new Error("description must be at most 120 characters"), { status: 400 });
    else patch.description = trimmed;
  }
  if (body.unread !== undefined) {
    if (typeof body.unread !== "boolean") throw Object.assign(new Error("unread must be true or false"), { status: 400 });
    patch.unread = body.unread;
  }
  if (body.memberIds !== undefined) {
    if (existing.dm) throw Object.assign(new Error("direct-message channels cannot change members"), { status: 400 });
    const roster = checkedMemberIds(body.memberIds);
    if (!roster.ok) throw Object.assign(new Error(roster.error.replace("channel", "room")), { status: 400 });
    const audienceConflict = roomAudienceConflict(roster.memberIds, existing.memberIds);
    if (audienceConflict) throw Object.assign(new Error(audienceConflict), { status: 400 });
    const removedGoalLead = state.routines!.listRoutines().some(
      (routine) =>
        routine.enabled &&
        routine.target === "room-goal" &&
        routine.groupId === existing.id &&
        !roster.memberIds.includes(routine.botId),
    ) || state.routines!.listRuns().some(
      (run) =>
        run.target === "room-goal" &&
        run.groupId === existing.id &&
        ["queued", "running", "waiting"].includes(run.status) &&
        !roster.memberIds.includes(run.botId),
    );
    if (removedGoalLead) {
      throw Object.assign(new Error("pause or reassign this room's team-goal routine before removing its lead"), { status: 409 });
    }
    patch.memberIds = roster.memberIds;
  }
  if (body.defaultResponder !== undefined) {
    const memberIds = (patch.memberIds as string[] | undefined) ?? existing.memberIds;
    const responder = checkedGroupResponder(body.defaultResponder, memberIds);
    if (!responder) throw Object.assign(new Error("invalid default responder"), { status: 400 });
    patch.defaultResponder = responder;
  }
  if (Object.prototype.hasOwnProperty.call(body, "turnTimeoutMinutes")) {
    if (!existing.dm) {
      throw Object.assign(new Error("set the turn limit on that conversation"), { status: 400 });
    }
    const parsed = parseConversationTurnTimeout(body.turnTimeoutMinutes);
    if (!parsed.ok) throw Object.assign(new Error(parsed.error), { status: 400 });
    patch.turnTimeoutMinutes = parsed.minutes;
  }
  let resetCwdPin = false;
  if (body.cwd !== undefined) {
    if (existing.dm) throw Object.assign(new Error("direct-message channels cannot have a working folder"), { status: 400 });
    // A string pin is a real fixed folder; `null` means the room's first turn ran without a folder, so one may still be chosen once.
    if (typeof existing.pinnedCwd === "string") {
      throw Object.assign(new Error("the room's working folder is fixed after its first turn"), { status: 409 });
    }
    const checked = validateBotCwd(body.cwd);
    if (!checked.ok) throw Object.assign(new Error(checked.error), { status: 400 });
    patch.cwd = checked.cwd ?? undefined;
    if (checked.cwd && existing.pinnedCwd === null) resetCwdPin = true;
  }
  if (body.leadBotId !== undefined) {
    if (existing.dm) throw Object.assign(new Error("direct-message channels cannot have a lead"), { status: 400 });
    const members = (patch.memberIds as string[] | undefined) ?? existing.memberIds;
    if (body.leadBotId === null || body.leadBotId === "") {
      patch.leadBotId = undefined;
    } else if (typeof body.leadBotId !== "string" || !members.includes(body.leadBotId)) {
      throw Object.assign(new Error("leadBotId must be one of the room's members"), { status: 400 });
    } else {
      patch.leadBotId = body.leadBotId;
    }
  }
  // Removing a bot from the room also removes it as the room's lead.
  {
    const members = (patch.memberIds as string[] | undefined) ?? existing.memberIds;
    const lead = (patch.leadBotId as string | undefined) ?? existing.leadBotId;
    if (lead && !members.includes(lead)) patch.leadBotId = undefined;
  }
  if (body.pinnedMessageId !== undefined) {
    if (body.pinnedMessageId === null || body.pinnedMessageId === "") patch.pinnedMessageId = undefined;
    else if (typeof body.pinnedMessageId === "string" && /^[\w-]+$/.test(body.pinnedMessageId)) {
      patch.pinnedMessageId = body.pinnedMessageId;
    } else throw Object.assign(new Error("pinnedMessageId must be a message id"), { status: 400 });
  }
  if (body.section !== undefined) {
    if (body.section === null) patch.section = undefined;
    else if (typeof body.section !== "string") throw Object.assign(new Error("section must be a string"), { status: 400 });
    else {
      const trimmed = body.section.trim();
      if (!trimmed) patch.section = undefined;
      else if (trimmed.length > 60) throw Object.assign(new Error("section must be at most 60 characters"), { status: 400 });
      else patch.section = trimmed;
    }
  }
  // Admin-only, and the only way a room's floor widens; a Chief's PATCH never has it.
  const resetAudience = body.resetAudience !== undefined;
  if (resetAudience) {
    if (body.resetAudience !== true) throw Object.assign(new Error("resetAudience must be true"), { status: 400 });
    patch.audienceFloor = undefined;
  }
  const group = store.patchGroup(groupId, patch);
  if (resetCwdPin && group) store.resetGroupCwdPin(groupId);
  if (resetAudience) audienceChanged();
  if (!group) throw Object.assign(new Error("no such room"), { status: 404 });
  return group;
}

const channelTaskBlocked = (group: GroupRecord) =>
  groupIsWorking(group) ||
  store.groupTasks(group.id).some((task) =>
    store.messagesFor(task.threadId).some(
      (message) =>
        message.kind === "options" &&
        message.card?.requestId &&
        (!isPersistentQuestionCard(message.card) || runningTurnEngines.has(task.threadId)) &&
        !message.card.answered &&
        !message.card.dismissed && !message.card.expired,
    ),
  );

// Load coordination state before registering store listeners or recovering routines: recovery can emit room changes synchronously.
// Claude reuses a session's first system prompt across --resume, so assignment bodies and results must travel in the user turn.
 /** Read once, before boot recovery settles its rows: a `dispatched` follow-up's words never go to a model again. */
state.threadsAwaitingTeammates = () => coordinator.awaitingTeammateThreads();
try { groupUsageReader.refresh(); } catch {}
/** One synchronous step, so threads woken by the same release cannot all read the member as free. */
function roomThreadIds(group: GroupRecord): string[] {
  return [...new Set([group.threadId, ...(group.dm ? [] : store.groupTasks(group.id).map((task) => task.threadId))])];
}

async function interruptHeldMember(groupId: string, botId: string): Promise<void> {
  const group = store.group(groupId);
  const bot = store.bot(botId);
  if (!group || !bot) return;
  for (const threadId of roomThreadIds(group)) {
    if (groupSpeakers.get(threadId)?.botId !== botId) continue;
    heldInterrupts.add(`${threadId}:${botId}`);
    await runningTurnInstance(bot, threadId)?.adapter.interruptTurn(threadId).catch(() => {});
    closeOpenApprovals(threadId);
  }
}

/** Applied at accept, before the message queues behind a busy room, so a stop reaches a member working now. */
function applyRoomHoldsFromMessage(groupId: string, text: string, mentions?: readonly string[]): void {
  const group = store.group(groupId);
  if (!group || group.dm) return;
  const members = group.memberIds
    .map((id) => store.bot(id))
    .filter((bot): bot is BotRecord => Boolean(bot) && !bot!.hidden);
  const mentioned = mentionedBots(text, members, mentions).map((bot) => bot.id);
  const change = applyHoldDirective(group.holds, classifyHoldDirective(text, mentioned), members.map((bot) => bot.id), Date.now());
  if (!change.held.length && !change.released.length) return;
  store.patchGroup(groupId, { holds: change.holds });
  for (const botId of change.held) void interruptHeldMember(groupId, botId);
}

function setRoomHold(groupId: string, botId: string, held: boolean): GroupRecord | null {
  const group = store.group(groupId);
  if (!group || group.dm || !group.memberIds.includes(botId)) return null;
  const directive = held
    ? { hold: [botId], holdAll: false, release: [], releaseAll: false }
    : { hold: [], holdAll: false, release: [botId], releaseAll: false };
  const change = applyHoldDirective(group.holds, directive, group.memberIds, Date.now());
  if (change.held.length || change.released.length) store.patchGroup(groupId, { holds: change.holds });
  if (held) void interruptHeldMember(groupId, botId);
  return store.group(groupId) ?? null;
}

// A bot or room frame carries its open thread's newest page only when that thread changed since its last frame; clients swap transcripts on exactly those.
const sentThreads = new Map<string, string>();
for (const record of [...store.bots, ...store.groups]) sentThreads.set(record.id, record.threadId);
function pageIfThreadChanged(id: string, threadId: string) {
  if (sentThreads.get(id) === threadId) return {};
  sentThreads.set(id, threadId);
  return messagePage(threadId, DEFAULT_PAGE);
}
store.onChange((change) => {
  if (change.type !== "message" && change.type !== "message.patch" && change.type !== "thread" && change.type !== "sections") forgetVisibility();
  if (change.type === "group.deleted") personRooms.reads?.forgetRoom(change.groupId);
  switch (change.type) {
    case "sections":
      broadcast({ kind: "sections", sections: store.sections });
      break;
    case "message":
      broadcast({ kind: "message", threadId: change.threadId, message: slimMessage(change.message) });
      break;
    case "message.patch":
      broadcast({ kind: "message.patch", threadId: change.threadId, message: slimMessage(change.message) });
      break;
    case "thread":
      broadcast({ kind: "thread", threadId: change.threadId, activeLeafId: change.activeLeafId });
      break;
    case "thread.deleted":
      directRequestOwners.delete(change.threadId);
      stoppedTurns.delete(change.threadId);
      turnStops.forget(change.threadId);
      repeats.settle(change.threadId);
      state.routines?.forgetRoutineRequestReceiptsForThread(change.threadId);
      // A deleted destination must not strand an approval: keep each run's snapshot.
      for (const run of state.routines?.listRuns() ?? []) {
        if (run.resultsThreadId === change.threadId || run.sourceThreadId === change.threadId) {
          syncRoutineRunToSource(run);
        }
      }
      broadcast({ kind: "bot.queued", queues: publicBotQueuedMessages() });
      break;
    case "bot": {
      const bot = store.bot(change.botId);
      if (bot) broadcast({ kind: "bot", bot: { ...wireBot(bot), ...pageIfThreadChanged(bot.id, bot.threadId) } });
      if (bot) for (const group of store.groups.filter((candidate) => candidate.memberIds.includes(bot.id))) settleRoomFloor(group);
      break;
    }
    case "bots.order":
      broadcast({ kind: "bots.order", botIds: store.bots.map((bot) => bot.id) });
      break;
    case "bot.deleted":
      sentThreads.delete(change.botId);
      try { commandAllowlist.clear(change.botId); mcpServersHost.botDeleted(change.botId); }
      catch { console.error("[command-allowlist] Could not remove deleted bot's saved rules."); }
      broadcast({ kind: "bot.deleted", botId: change.botId });
      break;
    case "group": {
      const group = store.group(change.groupId);
      if (group) broadcast({ kind: "group", group: { ...publicGroupState(group), ...pageIfThreadChanged(group.id, group.threadId) } });
      if (group) settleRoomFloor(group);
      break;
    }
    case "group.deleted":
      sentThreads.delete(change.groupId);
      broadcast({ kind: "group.deleted", groupId: change.groupId });
      break;
  }
});

function guardedRequestSnapshot(botId: string, threadId: string, sendId: string) {
  if (!store.taskByThread(botId, threadId)) throw requestConflict("No such conversation for this bot");
  const activeLeafId = store.activeLeaf(threadId);
  const messages = guardedRequestPath(store.messagesFor(threadId), activeLeafId, sendId);
  const messageId = messages[0].id;
  const owner = directRequestOwners.get(threadId);
  const busy = threadBusy(botId, threadId);
  const waiting = messages.some(requestNeedsInput) || directRootPending(threadId);
  const latestTerminal = messages.findLast(message => message.role === "bot" && message.kind === "text" && message.turnTerminal);
  const latestTurn = messages.findLast(message => message.turnId);
  const latestOutcome = messages.findLast(message => message.turnSucceeded !== undefined);
  // A restart keeps proven annotations, not an execution lease: unproven output or another live owner always requires the workspace.
  const untracked = messages[0].requestCancelled || (owner && (owner.messageId !== messageId || owner.stopped)) ||
    (busy && !owner) || messages.slice(1).some(message =>
      (message.turnId || (message.role === "bot" && message.kind === "text")) && message.requestMessageId !== messageId) ||
    (!busy && !waiting && (messages[0].requestPending !== false || !latestTerminal?.turnSucceeded || latestTurn?.turnId !== latestTerminal.turnId ||
      latestOutcome?.turnSucceeded !== true || (owner && owner.turnId !== latestTerminal.turnId)));
  const snapshot = {
    messageId, activeLeafId,
    phase: untracked ? "untracked" : waiting ? "waiting" : busy ? "working" : "settled",
    activeTurnId: busy ? owner?.turnId ?? null : null,
    executionId: owner?.generation ?? null,
    messages: messages.map(slimMessage),
  };
  if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > 1024 * 1024) {
    throw Object.assign(new Error("Open this request in the workspace; its transcript exceeds the response limit"), { status: 413 });
  }
  return snapshot;
}

/** A durable completion fence, not a replay queue: a Chief's earlier handoff must not become a final after a crash. */
function audienceChanged(): void {
  state.audienceChangedAt = state.lastSeq;
  browserLive.recheck();
  for (const client of sseClients) {
    if (client.viewer.kind === "member") client.close();
  }
}
// Before any revocation callback: Cloud boot can revoke sessions before routes are registered.
const desktopViewer = createDesktopViewer({
  upgrades,
  target: (id) => {
    if (id.startsWith("vps/")) {
      const botId = id.slice(4);
      if (store.bot(botId)?.cloudBackend !== "vps") return;
      return { key: id, resolve: async () => {
        const connection = vps.vpsDesktopConnection(botId);
        if (!connection) throw Object.assign(new Error("VPS viewer is not open"), { status: 409 });
        return connection;
      } };
    }
    const targets = [SHARED_LOCAL_VM_TARGET, ...store.bots.map(bot => perBotLocalVmTarget(bot.id)),
      ...Array.from({ length: localVmMaxInstances(cfg) }, (_, seat) => poolLocalVmTarget(seat))];
    const target = targets.find(target => viewerTargetId(target) === id);
    return target && localDesktopTarget(target, {
      status: target => containerComputerStatus(undefined, undefined, target, { probeDesktop: false }),
      touch: target => localVmIdleFor(target).touch(),
    });
  },
  live: auth => auth.kind === "loopback" || sessions.isLive(auth.session.id),
  // A control lease opens only the computer it holds, and only when that is the desktop being viewed.
  lease: (id, botId, controlLeaseId, threadId) => {
    const bot = store.bot(botId);
    if (!bot || viewerTargetId(localVmTargetForStatus(bot.id, threadId)) !== id) return;
    const key = botComputerControlKey(bot);
    const holds = () => computerControl.ownsLease(key, controlLeaseId);
    return holds() ? holds : undefined;
  },
});
function closeSessionStreams(sessionId: string): void {
  browserLive.closeForOwner(sessionId);
  desktopViewer.closeForOwner(sessionId);
  for (const client of sseClients) {
    if (client.sessionId === sessionId) client.close();
  }
}
sessions.onSessionRevoked((sessionId) => {
  providerAuthSessions.revokeOwner(sessionId);
  mcpOAuth.revokeOwner(sessionId);
  closeSessionStreams(sessionId);
  // A revoked owner device no longer vouches for its lines (cloudOwnerPerson).
  ownerOnlyCache.clear();
});

function noteSomeoneElsesLine(threadId: string): void {
  const generation = activeInternalGenerationByThread.get(threadId);
  if (!generation || foreignTurns.has(generation)) return;
  const bot = store.botByThread(threadId);
  if (bot && cloudHomeLendingRefusal(cloudLendingTurn({ botId: bot.id, threadId, generation })) !== null) {
    noteForeignTurn(bot.id, threadId, generation);
  }
}
if (lendingMemory) {
  store.onChange((change) => {
    if (change.type === "message" && change.message.role === "user") noteSomeoneElsesLine(change.threadId);
    else if (change.type === "bot.deleted") lendingMemory!.forget(change.botId);
  });
}

/** A stream id makes the cursor safe across restarts, since sequence numbers restart at 1. It rides
 * in the SSE `id:` field, so a browser EventSource resumes through Last-Event-ID with no client code. */
const configuredSseHeartbeatMs = Number(process.env.MB_SSE_HEARTBEAT_MS);
const SSE_HEARTBEAT_MS =
  Number.isFinite(configuredSseHeartbeatMs) && configuredSseHeartbeatMs > 0
    ? configuredSseHeartbeatMs
    : 15_000;
function cursorSeq(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const [stream, seq] = value.split(":");
  if (stream !== STREAM_ID) return null;
  const parsed = Number(seq);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/** `adminOnly` frames are withheld from client sessions, live and on replay; a `person`'s frames reach only their streams. */
/** A Team Cloud's config frame is each person's own: it carries their profile as "you". */
/** `clientFrame` is the frame this client would get unnarrowed: an admin's is the admin frame, narrowed on a Team Cloud.
 * `ownGroups` keeps each person's room for one frame. */
onSteeredQueueChange(() => broadcast({ kind: "bot.queued", queues: publicBotQueuedMessages() }));

// Keyed by threadId: provider item and request ids are unique only within a thread.
// Only native, live permission metadata becomes a remembered grant, never an imported transcript or display summary.
function commandRememberRefusal(auth: RequestAuth, threadId: string, requestId: string, behavior: string): string | null {
  if (!canManageCommandAllowlist(auth)) return "Only the owner or an admin can save bot-wide command permissions.";
  if (behavior !== "allow" || !pendingCommandRules.has(`${threadId}:${requestId}`)) {
    return "This live request does not contain a command that can be saved. Allow it once instead.";
  }
  return null;
}

/** `unavailable` is fail-closed: the action never ran. */
function requestBehavior(value: unknown): "allow" | "deny" | "answer" | null {
  return value === "allow" || value === "deny" || value === "answer" ? value : null;
}

const lastReply = new Map<string, string>();
const stoppedTurns = new Map<string, string | undefined>(), personStops = new PersonStops();
// The turn each thread runs, from its start to its end, and nothing once the thread is idle: what Stop and the rescue check.
const sessionModelByThread = new Map<string, string>();
const nativeReviewNoticed = new Set<string>();
const providerLabel = (provider: string): string => {
  const bare = provider.replace(/Agent$/, "");
  return bare.charAt(0).toUpperCase() + bare.slice(1);
};

// Rewritten by every dispatch, so a quiet turn never silences the next one.
  // Providers report cumulative-within-turn numbers; the final value folds into the task's tally at settle.
watchdog.start();

bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  turnStops.note(event);
  if (event.type === "request.opened") watchdog.setWaitingOnHuman(event.threadId, true);
  else if (event.type === "request.resolved") watchdog.setWaitingOnHuman(event.threadId, false);
  else if (event.type === "turn.wait_started") watchdog.setWaitingOnComputer(event.threadId, true);
  else if (event.type === "turn.wait_ended") watchdog.setWaitingOnComputer(event.threadId, false);
  else if (event.type === "turn.completed") {
    watchdog.settle(event.threadId);
    revokeInternalCapabilityForProviderEvent(event);
    if (event.turnId && store.botByThread(event.threadId)) {
      const reply = event.ok ? store.messagesFor(event.threadId).findLast(message =>
        message.role === "bot" && message.kind === "text" && message.turnId === event.turnId)?.text : undefined;
      const text = event.ok ? reply || event.stopReason || "The bot finished without a text reply"
        : stoppedTurnText(event.threadId, event.turnId, undefined, event.stopReason);
      const handoffPath = event.ok ? undefined : turnStops.read(event.threadId, event.turnId)?.handoffPath;
      const outcome: DirectTurnOutcome = { ok: event.ok, text: unansweredApprovals.annotate(event.threadId, event.turnId, text.slice(0, 12_000), event.ok),
        ...(event.usage ? { usage: { input: event.usage.input, output: event.usage.output } } : {}),
        // P0 ended a spent tool budget with a delivery instead of a failure; that verdict is what the metrics keep.
        ...(event.stopReason === "delivery" ? { delivered: true } : {}),
        ...(handoffPath ? { cap: { note: STEP_CAP_NOTE, handoffPath } } : {}) };
      const owner = directFollowupTurns.complete(event.threadId, event.turnId, outcome);
      if (owner) {
        settleDirectCoordination(owner.generation, outcome);
        settleDirectFollowup(owner.generation);
      }
    }
  } else if (event.type !== "session.exited") {
    watchdog.observe(event);
    coordinator.progress(event.threadId);
  }
});

// Registered before the fold, so the rows are stashed when it writes the digest; session.exited too, since a dead turn may still have written.
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  if (event.type === "turn.completed" || event.type === "session.exited") {
    runningTurnEngines.delete(event.threadId);
    const rows = endMemoryTurn(event.threadId);
    if (rows.length && (store.botByThread(event.threadId) || store.groupByThread(event.threadId))) {
      memoryRowsByThread.set(event.threadId, rows);
    } else memoryRowsByThread.delete(event.threadId);
  }
});

const personPreference = createPersonPreference<InternalCapability>({ team: Boolean(CLOUD_TEAM), aboutMe: aboutMeFacts, requester: actingPeople.requester, userStarted: (turn) => turnOrigin(turn).kind === "user", personName: teamHost.personName });
const setupSuggestions = setupSuggestionsFor({ store, config: () => cfg, shared: sharedMembership, languageCode: () => appLanguage() ?? Intl.DateTimeFormat().resolvedOptions().locale, engine: (bot) => registry.get(bot.modelSelection.instanceId)?.adapter.capabilities, browserOn: () => builtInBrowserEnabled(cfg),
  withinBudget: () => { try { assertWithinBudget(cfg, DATA_DIR); return true; } catch { return false; } }, writer: (botId) => sideJobs.text("setup-suggestions", botId), apps: { configured: () => composio.configured(cfg), mode: () => composio.connectionMode(cfg), connected: () => composio.connectedServices(cfg) }, log: (line) => console.log(line) });

bus.subscribe((event: RuntimeEvent) => {
  if (!CLOUD_HOME || event.type !== "turn.completed" || shouldIgnoreProviderEvent(event)) return;
  const turnBot = store.botByThread(event.threadId);
  if (turnBot) noteSyncBotTurn(turnBot.id, event.threadId);
  const patch = firstCloudTurnPatch({
    cloudHome: true, recorded: cfg.onboarding?.firstTurnAt, ok: event.ok,
    known: Boolean(store.botByThread(event.threadId) ?? store.groupByThread(event.threadId)),
  });
  if (!patch) return;
  try {
    adminActorScope.exit(() => saveConfig(patch));
    Object.assign(cfg, loadConfig());
    broadcast({ kind: "config", ...configStatus() });
  } catch (error) {
    console.warn(`cloud home: could not record the first finished turn (${error instanceof Error ? error.message : "unknown"})`);
  }
});

// Prompt-cache keep-warm (server/cache-keepwarm.ts; design from Cache Tax,
// MIT, Karan Bansal): an idle Claude thread with a big context gets one
// forked, tool-less cache read per idle stretch while its window is open,
// instead of a full re-write on the next message.
const keepWarmTargets = new Map<string, KeepWarmTarget>();
const keepWarmContext = new Map<string, number>();
function keepWarmBotFor(threadId: string): BotRecord | null {
  return store.botByThread(threadId) ?? (groupSpeakers.get(threadId) ? store.bot(groupSpeakers.get(threadId)!.botId) : null);
}
/** A keep-warm ping's or a warm summary's own model call, booked to the bot. */
state.cacheKeepWarmStatus = (threadId) => cacheKeepWarm.status(threadId);
// Warm summaries (server/host/warm-summary-host.ts): a long conversation is summarized while it is idle, not at its next turn.
onThreadSeen((threadId) => warmSummaries.sawThread(threadId));
onConfigSaved((before, after) => {
  if (JSON.stringify(before.cacheKeepWarm ?? null) !== JSON.stringify(after.cacheKeepWarm ?? null)) setImmediate(() => cacheKeepWarm.refresh());
});
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  try {
    if (event.type === "thread.token-usage.updated") {
      if (event.contextTokens !== undefined) keepWarmContext.set(event.threadId, event.contextTokens);
    } else if (event.type === "turn.started") {
      keepWarmContext.delete(event.threadId);
      const bot = keepWarmBotFor(event.threadId);
      if (bot && event.providerInstanceId) keepWarmTargets.set(event.threadId, { threadId: event.threadId, botId: bot.id, instanceId: event.providerInstanceId });
      cacheKeepWarm.noteTurnStarted(event.threadId); warmSummaries.turnStarted(event.threadId);
    } else if (event.type === "turn.completed") {
      const target = keepWarmTargets.get(event.threadId);
      const contextTokens = keepWarmContext.get(event.threadId);
      keepWarmTargets.delete(event.threadId);
      keepWarmContext.delete(event.threadId);
      if (!target || state.routines?.runForThread(event.threadId)) return;
      cacheKeepWarm.noteTurnCompleted(target, { ok: event.ok, stopReason: event.stopReason, contextTokens }); warmSummaries.turnCompleted(target, { ok: event.ok, contextTokens });
    }
  } catch (error) {
    console.warn(`cache keep-warm: ${(error as Error).message}`);
  }
});

/** A bot's memory reaches every chat it has, so a room fewer people can see never feeds it. */
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  if (event.type !== "turn.completed" || !event.turnId || !event.ok) return;
  try {
    const room = store.groupByThread(event.threadId);
    if (room) {
      if (!roomMemoryCaptureEnabled(cfg) || isInternalTurn(event.threadId) || state.routines?.runForThread(event.threadId)
        || goalTurns.count(event.threadId)) return;
      const reply = store.activePath(event.threadId).findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === event.turnId);
      const member = reply?.from ? store.bot(reply.from.botId) : undefined;
      if (!roomCaptureAllowed(room, member) || isUnattended(member.id, event.threadId)) return;
      const turn = captureRoomTurnFor(event.threadId, member.id, event.turnId);
      if (turn) memoryUpkeep.noteTurn(teamHost.layer(member.id, event.threadId), event.threadId, turn);
      return;
    }
    const bot = store.botByThread(event.threadId);
    if (!bot || !upkeepEnabled(bot) || isInternalTurn(event.threadId)
      || isUnattended(bot.id, event.threadId) || state.routines?.runForThread(event.threadId)) return;
    if (CLOUD_PERSONAL && !cloudOwnerOnlyThread(event.threadId)) return;
    const turn = captureTurnFor(event.threadId, event.turnId);
    if (turn) memoryUpkeep.noteTurn(teamHost.layer(bot.id, event.threadId), event.threadId, teamHost.ownTurn(event.threadId) ? { ...turn, owner: true } : turn);
  } catch (error) {
    console.warn(`memory upkeep: could not queue a turn for capture: ${(error as Error).message}`);
  }
});

// Built-in memory-eternal auto-capture: DSH's memory plugin captures at its own session end, but MengBot's bots
// reach memory-eternal only through MCP/web; this hook feeds each finished owner<->bot exchange to the vendored
// memory-eternal standalone capture pipeline (raw card by default, LLM distillation only when configured).
const memoryEternalAutoCapture = createMemoryEternalCapture({ log: (line) => console.warn(line) });
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  if (event.type !== "turn.completed" || !event.turnId || !event.ok) return;
  try {
    // Respect a memory-eternal MCP entry the person removed or disabled in MengBot's app settings.
    const mcpEntry = cfg.mcpServers?.[MEMORY_ETERNAL_SERVER_NAME];
    if (mcpEntry === undefined || mcpEntry === null) return;
    if (typeof mcpEntry === "object" && !Array.isArray(mcpEntry) && (mcpEntry as { enabled?: unknown }).enabled === false) return;
    if (store.groupByThread(event.threadId)) return;
    const bot = store.botByThread(event.threadId);
    if (!bot || isInternalTurn(event.threadId) || isUnattended(bot.id, event.threadId) || state.routines?.runForThread(event.threadId)) return;
    if (CLOUD_PERSONAL && !cloudOwnerOnlyThread(event.threadId)) return;
    const turn = captureTurnFor(event.threadId, event.turnId);
    if (!turn || !turn.owner || !turn.person.trim() || !turn.bot.trim()) return;
    memoryEternalAutoCapture.queueCapture(event.threadId, bot.name, formatCaptureText(bot.name, turn.person, turn.bot));
  } catch (error) {
    console.warn(`memory-eternal auto-capture: could not queue a turn: ${(error as Error).message}`);
  }
});

bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  if (event.type !== "turn.completed" || !event.turnId) return;
  try {
    const messages = store.activePath(event.threadId);
    const reply = messages.findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === event.turnId);
    const room = store.groupByThread(event.threadId);
    const bot = room ? (reply?.from ? store.bot(reply.from.botId) : undefined) : store.botByThread(event.threadId);
    if (!bot) return;
    const counts = event.ok && Boolean(reply?.text?.trim()) && !isInternalTurn(event.threadId)
      && !isUnattended(bot.id, event.threadId) && !state.routines?.runForThread(event.threadId)
      && !(CLOUD_HOME && !cloudOwnerOnlyThread(event.threadId));
    if (counts) skillReview.noteTurn(bot.id, event.threadId, turnToolSteps(messages, event.turnId, bot.id, Boolean(room)));
    skillReview.botSettled(bot.id);
  } catch (error) {
    console.warn(`skill review: could not count a turn: ${(error as Error).message}`);
  }
});

bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  if (event.type !== "turn.completed" || !event.turnId) return;
  try {
    const messages = store.messagesFor(event.threadId);
    const reply = messages.findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === event.turnId);
    const bot = store.botByThread(event.threadId) ?? (reply?.from ? store.bot(reply.from.botId) : undefined);
    if (!bot || bot.memoryEnabled === false) return;
    const tools = messages
      .filter((message) => message.kind === "activity" && message.turnId === event.turnId && message.tool?.name)
      .map((message) => message.tool!.name);
    const line = turnOutcomeLine({ ok: event.ok, reply: reply?.text, stopReason: turnStops.failureCause(event), tools });
    if (!line) return;
    // A room fewer people can see than this bot leaves no line: session_search would hand it to anyone who sees the bot.
    const room = store.groupByThread(event.threadId);
    if (room && !roomFeedsBot(room, bot)) return;
    if (cloudGuestDriven(event.threadId) || (CLOUD_PERSONAL && (room || !cloudOwnerOnlyThread(event.threadId)))) return;
    // Lands after this turn's journal diff, so it is journaled here as the turn's own.
    const now = new Date(), layer = teamHost.layer(bot.id, event.threadId);
    const writeLine = () => journalTurnWrite(layer, memoryLogPath(now), event.threadId, () => appendMemoryLog(layer, line, {
      now,
      source: memorySourceLabel({
        room,
        task: store.taskByThread(bot.id, event.threadId),
        threadId: event.threadId,
      }),
    }));
    if (lendingMemory) lendingMemory!.trustedWrite(bot.id, writeLine); else writeLine();
  } catch {}
});
// `pin` keeps a sibling thread's snapshot in the same folder from reclaiming the commit mid-turn.
// Not every driver stamps every item with a turnId (some ACP agents), so unstamped rows go to the thread's live turn.
const DIGESTS_AFTER_COMPACTION = 2;
function ingestEngineHook(capability: InternalCapability, body: unknown): { ok: boolean; ignored?: string; context?: string; hookSpecificOutput?: unknown } {
  const event = body && typeof body === "object" ? (body as { event?: unknown; payload?: unknown }) : {};
  const name = typeof event.event === "string" ? event.event : "";
  const payload = event.payload && typeof event.payload === "object" ? (event.payload as Record<string, unknown>) : {};
  const threadId = capability.threadId;
  const chip = (text: string) => store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: text, ok: true } });
  if (name === "PreCompact" || (name === "SessionStart" && payload.source === "compact")) roomSessions.distrust(threadId, capability.botId);
  if (name === "PreCompact") {
    const trigger = payload.trigger === "manual" ? "manual" : "auto";
    chip(`context compaction started (${trigger})`);
    return { ok: true };
  }
  if (name === "SessionStart") {
    if (payload.source !== "compact") return { ok: true, ignored: `SessionStart ${String(payload.source ?? "")}` };
    const bot = store.bot(capability.botId);
    const digests = store.activePath(threadId).filter((m) => m.kind === "digest" && m.digest).slice(-DIGESTS_AFTER_COMPACTION);
    chip(`context compacted — re-sent the last ${digests.length} digest${digests.length === 1 ? "" : "s"}`);
    if (!digests.length) return { ok: true };
    const context = digests.map((m) => digestPromptLine(m.digest!, m.from?.name ?? store.bot(m.digest!.botId)?.name ?? bot?.name ?? "the bot")).join("\n");
    return { ok: true, context };
  }
  if (name === "Stop") return { ok: true };
  if (name === "PostToolUseFailure") return shellTimeoutHookResult(payload);
  if (name !== "PostToolUse") return { ok: true, ignored: name || "unknown" };
  const toolUseId = typeof payload.tool_use_id === "string" ? payload.tool_use_id : "";
  if (!toolUseId) return { ok: true, ignored: "PostToolUse without tool_use_id" };
  if (!Object.hasOwn(payload, "tool_response")) return { ok: true, ignored: "hook did not include a tool response" };
  const response = payload.tool_response;
  const text = typeof response === "string" ? response : JSON.stringify(response ?? null, null, 2);
  const turnId = liveTurnByThread.get(threadId);
  const row = store.activePath(threadId).findLast((m) => m.kind === "activity" && m.turnId === turnId && m.tool?.itemId === toolUseId);
  if (!turnId || !row?.tool) return { ok: true, ignored: "tool not observed in this turn" };
  const key = `${threadId}:${turnId}:${toolUseId}`;
  if (!commandReceipt("hook.ingest", key)) {
    const dir = join(TOOL_RESULTS_DIR, threadId.replace(/[^\w.-]/g, "_"));
    const redacted = redactSecretsInText(text);
    const fullResult = spillToolResult(dir, key, redacted, TOOL_RESULT_SPILL_MAX);
    store.patchMessage(threadId, row.id, { tool: { ...row.tool, fullResult } }, { kind: "hook.ingest", key });
  }
  return { ok: true };
}

// Unattended turns never inherit Auto. Marks expire instead of clearing on turn.completed, which the delegation drain reads after the fold; stale means "ask a human".
/** Work an outside event started (a webhook, an app, another bot): it never uses the person's own computer unasked. */
 const browserSeats = createBrowserSeats({ resources: turnResources, claim: claimTurnResource, active: (owner) => activeInternalGenerationByThread.get(owner.threadId) === owner.generation, working: (session) => browserRuntime.working(session), holderOf: holderOfTurn, language: threadLanguage, callWaitMs: COMPUTER_CALL_WAIT_MS, actWithinMs: COMPUTER_CALL_ACT_WITHIN_MS, ...(Number(process.env.MB_BROWSER_IDLE_HANDOVER_MS) > 0 ? { idleHandoverMs: Number(process.env.MB_BROWSER_IDLE_HANDOVER_MS) } : {}),
  row: (threadId, name, threadRef) => { store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name, ok: true }, ...(threadRef ? { threadRef } : {}) }); },
  waitStarted: (threadId, resource, position, holder) => bus.publish({ ...waitEventBase(threadId), type: "turn.wait_started", resource, position, ...(holder ? { holder } : {}) }),
  waitEnded: (threadId, resource, outcome, waitedMs, holder) => bus.publish({ ...waitEventBase(threadId), type: "turn.wait_ended", resource, outcome, waitedMs, ...(holder ? { holder } : {}) }) });
/** An old desktop waiting for its update is still the bot's place, so it counts as seen: Auto never takes it for absent. */
/** A turn that needs its desktop waits out the one-time update with one plain line, rather than fail or move elsewhere. */
const vpsJoinRequests = new Map<string, Promise<void>>();
const orphanBoatLifecycleBusyIds = new Set<string>();
/** Waits here up to COMPUTER_CALL_WAIT_MS; a call that waited through a person's hold, or whose turn ended, is never performed. */
async function computerCallGate(internalCapability: InternalCapability, signal?: AbortSignal, call?: ReturnType<typeof yourComputerCallFrom>): Promise<ControlState> {
  const { botId, threadId, generation } = internalCapability;
  const askedAt = Date.now();
  const deadline = askedAt + COMPUTER_CALL_WAIT_MS;
  let personHeld = false;
  for (;;) {
    const snapshot = botComputerControlSnapshot(botId, internalCapability.teamComputerId);
    const helpOpen = snapshot.helpReason !== null;
    const slot = autoVmClaims.get(threadId);
    const lazyClaim = slot && slot.owner.generation === generation ? slot : undefined;
    let held: ControlState;
    if (snapshot.held && snapshot.heldSinceMs !== null && Date.now() - snapshot.heldSinceMs >= COMPUTER_WAIT_MAX_MS) {
      return { held: true, helpOpen, blockedReason: computerPersonAwayText(COMPUTER_WAIT_MAX_MS) };
    } else if (snapshot.held) {
      personHeld = true;
      held = { held: true, helpOpen, reason: "person" };
    } else if (lazyClaim?.failed) {
      // A rejected lazy claim refuses every screen call for the rest of the generation: never forward onto a desktop this turn never claimed.
      return {
        held: true, helpOpen: false,
        blockedReason: `This turn could not claim ${lazyClaim.label ?? "this computer"}${lazyClaim.failure ? ` (${lazyClaim.failure})` : ""}. This call was not performed. Do not retry computer work in this turn; tell the person what you could not do.`,
      };
    } else if (lazyClaim?.lazy && !lazyClaim.claimed) {
      startAutoVmClaim(autoVmClaims, threadId, generation, call);
      if (lazyClaim.begin && Date.now() < deadline && !signal?.aborted) {
        await settledWithin(lazyClaim.begin, deadline - Date.now(), signal);
        if (lazyClaim.claimed || lazyClaim.failed) continue;
        if (lazyClaim.retryReason) return { held: true, helpOpen: false, blockedReason: lazyClaimRetryText(lazyClaim) };
      }
      held = { held: true, helpOpen: false, blockedReason: yourComputerWaiting(threadId, generation) ?? lazyClaim.pendingReason ?? CONTROL_BUSY };
    } else {
      const computer = turnComputerResources.get(threadId);
      if (computer && computer.owner.generation === generation && !claimTurnResource(computer.owner, computer.resource)) {
        held = { held: true, helpOpen: false, blockedReason: CONTROL_BUSY };
      } else if (!internalCapabilityIsActive(internalCapability)) {
        // A call from a turn that is over never reaches the screen.
        return { held: true, helpOpen, blockedReason: "This turn no longer has this computer, so this call was not performed." };
      } else if (personHeld) {
        return { held: true, helpOpen, blockedReason: CONTROL_HANDED_BACK };
      } else {
        return Date.now() - askedAt > COMPUTER_CALL_ACT_WITHIN_MS ? { held: true, helpOpen, blockedReason: CONTROL_WAITED } : { held: false, helpOpen };
      }
    }
    if (Date.now() >= deadline || signal?.aborted || !internalCapabilityIsActive(internalCapability)) return held;
    await settledWithin(null, Math.min(COMPUTER_CALL_POLL_MS, deadline - Date.now()), signal);
  }
}

function assertTeamComputerChangeIdle(before: BotRecord, after: BotRecord): void {
  const previous = inheritedTeamComputer(before);
  const next = inheritedTeamComputer(after);
  if (previous?.id === next?.id) return;
  if (botHasActiveTurn(before.id) || state.routines?.activeRunForBot(before.id) || botComputerControlSnapshot(before.id).held ||
      [previous, next].some(computer => computer && (teamComputerInUse(computer) || boatLifecycleBusyBots.has(teamComputerOwner(computer.id))))) {
    throw Object.assign(new Error("Stop the affected team's work and release computer control before changing its computer access"), { status: 409 });
  }
}

async function teamComputersPayload(): Promise<TeamComputersPayload> {
  const entries = teamComputers.list();
  const inventory = await boat.listManagedBoats(cfg, managedBoatOwners());
  return {
    configured: inventory.configured,
    ...(inventory.problem ? { problem: inventory.problem } : {}),
    computers: entries.map(entry => {
      const machine = inventory.instances.find(instance => instance.ownerBotId === teamComputerOwner(entry.id));
      return {
        id: entry.id, name: entry.name, section: entry.section,
        held: computerControl.snapshot(teamComputerOwner(entry.id)).held,
        state: boatLifecycleBusyBots.has(teamComputerOwner(entry.id)) ? "working" : machine?.state ?? (inventory.available ? "missing" : "unavailable"),
        ...(entry.problem || inventory.problem ? { problem: entry.problem || inventory.problem! } : {}),
      };
    }),
  };
}

/** Assignment authorizes waking, never replacing a missing paid machine. */
/** The turn runs from the start; only its first screen call takes the team's computer. */
/** The agent process holds only a turn-scoped capability naming this Boat, never a Boat credential. */
/** `askNow`: read at the first screen call (an Auto pin below Full access, checked live), so the person is asked once then. */
/** Checked and started at dispatch, unlike the Boat: the VPS bridge execs into the container as soon as the engine launches and dies if it is not up. */
function claimedBoatId(capability: InternalCapability): string | undefined {
  const slot = autoVmClaims.get(capability.threadId);
  return slot?.owner.generation === capability.generation && slot.claimed ? slot.boxId : undefined;
}

/** The Cloud place is the consent boundary to create or wake a Boat (which un-pauses billing); Auto never reaches here. */
function providerOperationConflict(provider: RemoteComputerProvider): string | null {
  if (provider === "vps" && activeVpsThreads.size > 0) {
    return "stop the active VPS turn before changing the SSH config alias";
  }
  if (managedBoatOwners().some((owner) => owner.inUse)) {
    return `stop active bot work and computer control before changing ${provider === "box" ? "the Boat account" : "the VPS connection"}`;
  }
  if (boatLifecycleBusyBots.size > 0 || computerPreviews.size > 0) {
    return "wait for cloud computer actions to finish before changing provider settings";
  }
  if (provider === "box") {
    if (boatInventoryRequestsBusyIds.size > 0 || orphanBoatLifecycleBusyIds.size > 0) {
      return "wait for cloud computer actions to finish before changing the Boat account";
    }
    const deletingBoatIds = new Set(boatDeletionSnapshot().map((entry) => entry.boxId));
    if (boatCreateRecoverySnapshot().some(
      (entry) => !entry.resolved && (!entry.boxId || !deletingBoatIds.has(entry.boxId)),
    )) {
      return "finish reconciling pending cloud computer creation before changing the Boat account";
    }
  } else if (vps.vpsLifecycleBusy()) {
    return "wait for VPS computer actions to finish before changing the SSH config alias";
  }
  return null;
}

/** `chosen`: the place the person set, so the browser's tools are handed the same way on every turn. */
/** A query never grants lifecycle authority. */
async function computerPreviewSurface(bot: BotRecord, threadId?: string) {
  const plan = turnSurfacePlan(bot, undefined, threadId);
  if (plan.computer !== undefined) return plan.computer === "off" && plan.browser ? "browser" : plan.computer;
  const instance = registry.get(bot.modelSelection.instanceId);
  if (bot.cloudBackend === "vps") {
    const remote = await vps.vpsComputerStatus(vpsConfigForBot(cfg, bot), bot.id);
    if (remote.ready || vpsDesktopOutdated(remote)) return "cloud";
  }
  const target = localVmTargetForStatus(bot.id, threadId);
  if (!CLOUD_HOME && instance?.adapter.capabilities.computerMcp && localVmSeen.has(target.key)) {
    const vm = await containerComputerStatus(undefined, undefined, target).catch(() => null);
    if (vm && (autoLocalVmAttachable(vm) || localVmUpdates.observe(target, vm))) return "vm";
  }
  if (!CLOUD_HOME && shouldMountLocalComputer({ requested: undefined, hostPlatform: process.platform,
    providerSupportsLocal: instance?.adapter.capabilities.localComputerMcp === true }) && desktopComputer.connection()) return "local";
  if (bot.cloudBackend === "vps") return "cloud";
  return plan.browser ? "browser" : "off";
}

/** Read-only: starting a configured computer waits until a chat tool selects it and the old turn releases its tools. */
async function selectableComputers(bot: BotRecord) {
  const instance = registry.get(bot.modelSelection.instanceId);
  const caps = instance?.adapter.capabilities;
  const off = bot.computer === "off";
  const toolsLeaveOut = computerToolsRefusal(bot.toolScope, "works-on", bot.name)?.message;
  const surfaces = (["cloud", "vm", "local", "browser"] as const).filter(surface => !CLOUD_HOME || cloudHomeOffersPlace(surface));
  let ownDesktopAwaitsUpdate = false;
  return withoutHostWhileUpdating(await Promise.all(surfaces.map(async surface => {
    let ready = false;
    let canStart = false;
    let canCreate = false;
    let reason = CLOUD_HOME && surface === "cloud"
      ? "The cloud desktop is not set up or running. Open the Screen panel to set it up."
      : "This computer is not configured or running. Open the Screen panel to set it up.";
    try {
      if (off) reason = "Computer access is Off in this bot's settings.";
      else if (toolsLeaveOut && surface !== "browser") reason = toolsLeaveOut;
      else if (surface === "cloud") {
        if (bot.cloudBackend === "vps") {
          const status = canWorkOnCloud(cloudEngine(instance)) ? await vps.vpsComputerStatus(vpsConfigForBot(cfg, bot), bot.id) : null;
          ready = status?.ready === true;
          canStart = Boolean(status?.daemonUp && status.managed && status.container === "stopped" &&
            status.image && status.imageMatches && status.network === "private" && status.mounts === "none" && status.security === "hardened");
          canCreate = Boolean(status?.configured && status.daemonUp && status.container === "missing");
          ownDesktopAwaitsUpdate ||= vpsDesktopOutdated(status);
          reason = status?.problem ? `${status.problem}${vpsDesktopOutdated(status) ? `. ${VPS_OUTDATED_HINT}` : ""}` : reason;
        } else if (boat.boatConfigured(cfg) && canWorkOnCloud(cloudEngine(instance))) {
          const status = await boat.boatStatus(cfg, bot.id);
          const lifecycle = boat.boatTurnLifecycleAction(status.box?.state ?? null);
          ready = lifecycle === "attach";
          canStart = lifecycle === "wake";
          canCreate = lifecycle === "provision";
        } else {
          reason = (cloudPlaceRefusal(cloudEngine(instance, bot.modelSelection.model), "works-on", bot.name)
            ?? boatNotConfigured(bot, "works-on")).message;
        }
      } else if (surface === "vm" && caps?.computerMcp) {
        const target = localVmTargetForStatus(bot.id);
        const status = await containerComputerStatus(undefined, undefined, target);
        ready = status.ready;
        canCreate = !ready && autoLocalVmAttachable(status);
        if (ready || canCreate) noteLocalVmSeen(target, status);
        const updating = localVmUpdates.observe(target, status);
        ownDesktopAwaitsUpdate ||= updating;
        reason = (updating ? LOCAL_VM_UPDATING_PROBLEM : status.problem) ?? reason;
      } else if (surface === "local") {
        ready = shouldMountLocalComputer({ requested: "local", hostPlatform: process.platform,
          providerSupportsLocal: caps?.localComputerMcp === true }) && Boolean(desktopComputer.connection());
      } else if (surface === "browser") {
        ready = browserSelectable(bot);
        reason = "The built-in browser is disabled, not installed, or unsupported by this model.";
      }
    } catch (error) { reason = error instanceof Error ? error.message : String(error); }
    const kind = surface === "local" ? "thisComputer" : surface === "vm" ? "localVm" : surface === "cloud" ? (bot.cloudBackend === "vps" ? "vps" : "box") : undefined;
    const managed = kind && managedPolicy.computerRefusal(kind);
    if (managed) return { surface, label: surfaceLabel(surface), available: false, ready: false, canStart: false, canCreate: false, reason: managed };
    const available = ready || canStart || canCreate;
    return { surface, label: surfaceLabel(surface), available, ready, canStart, canCreate, ...(!available ? { reason } : {}) };
  })), ownDesktopAwaitsUpdate);
}

function browserSelectable(bot: BotRecord): boolean {
  return registry.get(bot.modelSelection.instanceId)?.adapter.capabilities.browserMcp === true && builtInBrowserEnabled(cfg)
    && bot.browser !== false && bot.computer !== "off" && browserReady(bot.browserProfile);
}

/** Continues this request on `surface` once its turn ends; false when this turn cannot switch, or already switches elsewhere. */
function selectTurnPlace(turn: { botId: string; threadId: string; generation: string }, surface: Surface): boolean {
  const source = computerSelectionTurns.get(turn.threadId);
  const bot = store.projectBotForTask(turn.botId, turn.threadId);
  if (!source || source.generation !== turn.generation || !bot || bot.computer === "off") return false;
  if (source.selected) return source.selected === surface;
  source.selected = surface;
  source.previousSurface = store.taskByThread(bot.id, bot.threadId)?.surface;
  return true;
}

function continueComputerSelection(threadId: string, generation: string | undefined, succeeded: boolean): boolean {
  const selection = computerSelectionTurns.get(threadId);
  if (!selection || selection.generation !== generation) return false;
  if (!succeeded || !selection.selected || hasQueuedSteeredMessages(selection.botId, threadId)) {
    computerSelectionTurns.delete(threadId);
    return false;
  }
  const surface = selection.selected;
  setImmediate(() => {
    // Stop, deletion, a new user send, or any replacement generation wins.
    if (computerSelectionTurns.get(threadId) !== selection || directTurnGenerationByThread.get(threadId) !== generation) return;
    computerSelectionTurns.delete(threadId);
    const bot = store.projectBotForTask(selection.botId, threadId);
    if (!bot || bot.computer === "off" || threadBusy(bot.id, threadId)) return;
    if (store.taskByThread(bot.id, threadId)?.surface !== selection.previousSurface) return;
    if (hasQueuedSteeredMessages(bot.id, threadId)) { drainQueuedSends(); return; }
    if (store.activePath(threadId).findLast(message => message.role === "user" && message.kind === "text")?.id !== selection.source.id) return;
    store.patchTask(bot.id, threadId, { surface, surfaceSource: "auto" });
    const text = `The computer selection is now ${surfaceLabel(surface)}. Continue the user's original request using the tools mounted for this turn; verify the result before claiming success.\n\n${selection.text}`;
    void startTurn(bot.id, text, { threadId, userMessage: selection.source, computerSelectionContinuation: true, dataContext: selection.dataContext }).catch(error => {
      if (store.taskByThread(bot.id, threadId)) store.appendMessage(threadId, { role: "bot", kind: "activity",
        tool: { name: `Could not continue on ${surfaceLabel(surface)}: ${error instanceof Error ? error.message : String(error)}`, ok: false } });
    });
  });
  return true;
}

/** An interrupt or steer must reach the engine actually running, whatever the bot's settings say now. */
/** Claimed synchronously before the provider mutation; startTurn checks the same set, so a turn and an irreversible lifecycle action cannot pass each other. */
function claimManagedBoatMutation(instance: boat.ManagedBoatInventoryInstance): () => void {
  const ownerBotId = instance.ownerBotId;
  const teamComputer = teamComputers.list().find(computer => teamComputerOwner(computer.id) === ownerBotId);
  if (teamComputer) return claimTeamComputerLifecycle(teamComputer);
  if (!ownerBotId) {
    if (orphanBoatLifecycleBusyIds.has(instance.boxId)) {
      throw Object.assign(new Error("this cloud computer is being changed — wait for it to finish"), { status: 409 });
    }
    orphanBoatLifecycleBusyIds.add(instance.boxId);
    return () => orphanBoatLifecycleBusyIds.delete(instance.boxId);
  }
  const owner = managedBoatOwners().find((candidate) => candidate.botId === ownerBotId);
  if (owner?.inUse) {
    throw Object.assign(new Error("this cloud computer is in use — stop its bot's work first"), { status: 409 });
  }
  return claimBotComputerLifecycle(ownerBotId);
}

/** One synchronous lane: whichever lifecycle operation starts first excludes the other. */
function claimManagedVpsMutation(containerName: string): () => void {
  const owner = store.bots.find((candidate) => vps.vpsContainerName(candidate.id) === containerName);
  if (!owner) return () => {};
  const ownerState = managedBoatOwners().find((candidate) => candidate.botId === owner.id);
  if (ownerState?.inUse) {
    throw Object.assign(new Error("this VPS computer is in use — stop its bot's work first"), { status: 409 });
  }
  return claimBotComputerLifecycle(owner.id);
}

/** Records no affinity: a status probe must not steer a later turn's seat. */
function localVmTargetForStatus(botId: string, threadId?: string): LocalVmTarget {
  if (localVmMode(cfg) !== "pool") return localVmTargetForBot(botId);
  // Prefer the live target: an in-flight turn keeps its seat after its affinity TTL decays.
  const activeTarget = threadId ? localVmThreadTargets.get(threadId) : undefined;
  if (activeTarget) return activeTarget;
  return poolLocalVmTarget((threadId ? localVmSeatPool.affinitySeat(threadId) : null) ?? 0);
}

void recoverLocalVms({
  mode: localVmMode(cfg), seats: localVmMaxInstances(cfg), bots: store.bots, seen: localVmSeen,
  status: (target) => containerComputerStatus(undefined, undefined, target).catch(() => null),
  note: noteLocalVmSeen, armIdle: (target) => localVmIdleFor(target).touch(),
}).then(() => localVmUpdates.sweep()).catch(() => {});

async function localVmInventoryPayload() {
  const runtime = await containerRuntimeStatus();
  if (!runtime.runtime || !runtime.daemonUp) {
    return {
      instances: [],
      maxInstances: localVmMaxInstances(cfg),
      available: false,
      problem: runtime.runtime ? `Start ${runtime.runtime} first` : "Install a supported container runtime first",
    };
  }
  const existing = await discoverExistingPerBotLocalVms(store.bots, runtime.runtime);
  const statuses = await Promise.all(existing.map(({ target }) =>
    containerComputerStatus(undefined, undefined, target),
  ));
  const instances = existing.flatMap(({ bot, target }, index) => {
    const status = statuses[index];
    if (!status) return [];
    noteLocalVmSeen(target, status);
    const inUse = localVmActiveThreads.has(target.key) ||
      localVmLeaseFor(target).current(localVmOwnerBusy) !== null;
    const entry = localVmInventoryEntry(bot, localVmUpdates.describe(target, status), inUse);
    return entry ? [entry] : [];
  });
  return { instances, maxInstances: localVmMaxInstances(cfg), available: true, problem: null };
}

bus.subscribe((event: RuntimeEvent) => { if (!shouldIgnoreProviderEvent(event)) usageTrace.observe(event); });
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  // 厂商+模型 健康信号：turn.completed 的成功/失败按当前 bot 的模型落账，供熔断/失败率降权用。
  modelHealth.observeRuntimeEvent(
    event,
    (e) => store.botByThread(e.threadId)?.modelSelection,
    (instanceId) => registry.lastSnapshot(instanceId)?.billing,
  );
});
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  const localVmTarget = localVmThreadTargets.get(event.threadId);
  if (localVmTarget) {
    localVmLeaseFor(localVmTarget).touch(event.threadId);
    localVmIdleFor(localVmTarget).touch();
  }
  if (event.type === "turn.completed" && !store.botByThread(event.threadId)) {
    releaseLocalVmThread(event.threadId);
  }
  const ambiguousCoordinatorText = !event.turnId && goalTurns.count(event.threadId) > 1;
  const goalCoordinatorTurn = goalTurns.forEvent(event);
  const completedTurnId = event.type === "turn.completed"
    ? groupGoalCompletionTurnId(event.turnId, goalCoordinatorTurn?.turnId)
    : event.turnId;
  if (goalCoordinatorTurn?.discard && retiredProviderTurns.has(event.turnId)) {
    goalTurns.remove(event.threadId, goalCoordinatorTurn);
    return;
  }
  // Buffer the whole provider turn: a model can split the private envelope across items, so item-by-item sanitizing would leak it.
  if (
    event.type === "item.completed" &&
    event.itemType === "assistant_text" &&
    (goalCoordinatorTurn || ambiguousCoordinatorText)
  ) {
    if (goalCoordinatorTurn && !goalCoordinatorTurn.discard) goalCoordinatorTurn.assistantItems.push(event.text);
    return;
  }
  // A goal coordinator's artifacts are private too; never leak one into the public room.
  if (
    event.type === "item.completed" &&
    event.itemType === "assistant_image" &&
    (goalCoordinatorTurn || ambiguousCoordinatorText)
  ) return;
  if (
    event.type === "content.delta" &&
    event.streamKind === "assistant_text" &&
    (goalCoordinatorTurn || ambiguousCoordinatorText)
  ) return;
  const coordinatorVisibleText = goalCoordinatorTurn && !goalCoordinatorTurn.discard && event.type === "turn.completed"
    ? parseGroupGoalDecision(goalCoordinatorTurn.assistantItems.join("\n")).visibleText
    : "";
  if (goalCoordinatorTurn && event.type === "turn.completed") {
    goalTurns.remove(event.threadId, goalCoordinatorTurn);
  }
  if (coordinatorVisibleText) {
    const publicAssistantEvent: RuntimeEvent = {
      ...event,
      eventId: `${event.eventId}-goal-text`,
      type: "item.completed",
      itemType: "assistant_text",
      text: coordinatorVisibleText,
    };
    broadcast({ kind: "runtime", event: publicAssistantEvent });
  }
  const privateImageEvent = event.type === "item.completed" && event.itemType === "assistant_image";
  if (!privateImageEvent) {
    // Exact executable input is internal; the bus's persistence redactor does not scrub the live event.
    const publicEvent = event.type === "request.opened" ? { ...event, command: undefined, commandLine: undefined, reads: undefined } : event;
    broadcast({ kind: "runtime", event: publicEvent });
  }
  const routineRun = privateImageEvent ? null : (state.routines?.handleRuntimeEvent(event) ?? null);
  const replayed = savedSteps.dispatch.answering(event); limitClock.noteRuntimeEvent(replayed ? undefined : runningTurnEngines.get(event.threadId)?.instanceId, event);
  const ownerBot = store.botByThread(event.threadId); // A quick route's model is the one this turn ran on, so its holds and its working turns are that model's.
  const bot = ownerBot ? botForThread(ownerBot.id, event.threadId) ?? undefined : undefined; if (bot && !replayed) limitTakeover.noteRuntimeEvent(bot.id, { ...bot.modelSelection, model: quickFallback.routedModel(event.threadId) ?? bot.modelSelection.model }, event);
  const group = bot ? undefined : store.groupByThread(event.threadId);
  if (!bot && !group) return;
  const speaker = group ? groupSpeakers.get(event.threadId) : undefined;

  const pushMessage = (m: Omit<Message, "id" | "at">) => {
    const owner = bot ? directRequestOwners.get(event.threadId) : undefined;
    const proven = owner?.messageId && !owner.stopped && owner.generation === directTurnGenerationByThread.get(event.threadId) &&
      owner.turnId && (!event.turnId || event.turnId === owner.turnId);
    const routed = group && m.role === "bot" && m.kind === "text" ? routedRoomReplies.get(event.threadId) : undefined;
    const routedBy = routed && speaker && routed.botId === speaker.botId ? routed.routedBy : undefined;
    if (routedBy) routedRoomReplies.delete(event.threadId);
    const message = store.appendMessage(event.threadId, group && m.role === "bot" ? { ...m, from: speaker, ...(routedBy ? { routedBy } : {}) }
      : proven ? { ...m, requestMessageId: owner.messageId } : m);
    return message;
  };
  // A client abort sometimes arrives as assistant text or runtime.error: one stopped row, no half reply (a person's Stop keeps what was said). One turn can emit both.
  const pushStoppedTurn = (turnId: string | undefined) => {
    const byPerson = personStops.stopped(event.threadId, turnId);
    if (!byPerson) lastReply.delete(event.threadId);
    stoppedTurns.set(event.threadId, turnId ?? liveTurnByThread.get(event.threadId));
    const row = stoppedTurnRow(store.messagesFor(event.threadId), turnId, byPerson);
    if (row) pushMessage(row);
  };
  const pushAssistantText = (text: string, turnId: string | undefined) => {
    const spoken = assistantTranscript(text);
    if (spoken.kind === "stopped") {
      pushStoppedTurn(turnId);
      return;
    }
    pushMessage({ role: "bot", kind: "text", text: spoken.text, turnId });
    lastReply.set(event.threadId, spoken.text);
  };
  const landParkedFiles = (stopped: boolean) => {
    const key = turnAttachmentKey(event.threadId, event.turnId);
    const { land, discard } = settleParkedFiles(turnAttachmentsByTurn.get(key) ?? [], stopped, redactSecretsInText);
    turnAttachmentsByTurn.delete(key);
    for (const file of discard) deleteAttachment(file.path);
    if (!land.length) return;
    const response = store.messagesFor(event.threadId).findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === completedTurnId);
    if (response) store.patchMessage(event.threadId, response.id, { attachments: [...(response.attachments ?? []), ...land] });
    else pushMessage({ role: "bot", kind: "text", text: "", attachments: land, turnId: completedTurnId });
  };

  if (coordinatorVisibleText) pushAssistantText(coordinatorVisibleText, completedTurnId);
  if (bot) handoffs.onEvent(event); else roomSessions.onEvent(event);

  if (event.turnId) liveTurnByThread.set(event.threadId, event.turnId);
  const requestOwner = bot ? directRequestOwners.get(event.threadId) : undefined;
  if (requestOwner && event.turnId && !requestOwner.turnId && event.type === "turn.started" &&
      directTurnDispatchClaims.get(event.threadId)?.id === requestOwner.generation) requestOwner.turnId = event.turnId;
  const liveTurnId = event.turnId ?? liveTurnByThread.get(event.threadId);
  switch (event.type) {
    case "turn.started":
      turnStartedAt.set(event.threadId, Date.now());
      // A stop that never saw its turn.completed must not pass for this turn.
      stoppedTurns.delete(event.threadId); personStops.turnStarted(event.threadId, event.turnId);
      break;
    case "session.started":
      if (bot && event.sessionId && event.providerInstanceId) {
        store.setResumeCursor(bot.id, event.providerInstanceId, event.sessionId, event.threadId);
      }
      if (typeof event.model === "string" && event.model) sessionModelByThread.set(event.threadId, event.model); if (bot && event.mcpFailed?.length) mcpServersHost.health.engineFailed(bot.id, event.mcpFailed); const reconnecting = event.mcpFailed?.length && (bot ?? speaker) ? retryBrokeredMcp({ botId: bot?.id ?? speaker!.botId, threadId: event.threadId }, event.mcpFailed) : []; if (reconnecting.length) pushMessage({ role: "bot", kind: "activity", tool: { name: mcpReconnectLine(reconnecting, threadLanguage(event.threadId)), ok: false } });
      break;
    case "item.completed":
      if (event.itemType === "assistant_text") {
        pushAssistantText(event.text, event.turnId);
      } else if (event.itemType === "assistant_image") {
        try {
          const decoded = decodeGeneratedImage(event.data);
          const saved = saveImage(decoded.bytes, decoded.mime);
          const key = turnAttachmentKey(event.threadId, event.turnId);
          const current = turnAttachmentsByTurn.get(key) ?? [];
          current.push({ kind: "image", path: saved.path, mime: saved.mime });
          turnAttachmentsByTurn.set(key, current);
        } catch (error) {
          pushMessage({
            role: "bot",
            kind: "activity",
            tool: {
              name: `generated image could not be attached — ${error instanceof Error ? error.message : "invalid image"}`.slice(0, 160),
              ok: false,
            },
          });
        }
      } else if (event.itemType === "tool" && event.itemId) {
        const itemKey = `${event.threadId}:${event.itemId}`;
        const messageId = toolMessageByItem.get(itemKey);
        let toolName = "tool";
        if (messageId) {
          // The whole tool object is replaced, so carry `spoken` across.
          const existing = store.messagesFor(event.threadId).find((m) => m.id === messageId)?.tool;
          toolName = existing?.name ?? "tool";
          store.patchMessage(event.threadId, messageId, {
            tool: { ...existing, name: toolName, ok: event.ok, output: event.output === undefined ? undefined : scrubHeldSecrets(event.output) },
          });
          toolMessageByItem.delete(itemKey);
        }
        // Only computer tools change the screen, and each capture competes with the agent for the Boat's command endpoint.
        if (bot) {
          const touches = screenTouchingTool(toolName);
          const surface = screenSurfaceForTool(toolName);
          if (touches || /computer|screenshot|click|type_text|press_key|scroll|open_url|wait_for|browser_/i.test(toolName)) {
            pokeScreenPoller(event.threadId, touches, surface);
          }
        }
      }
      break;
    case "item.started":
      if (event.itemType === "tool") {
        const name = bridgedToolTitle(event.threadId, event.title ?? "tool", event.input);
        const message = pushMessage({
          role: "bot",
          kind: "activity",
          tool: { name, spoken: narrateTool(name) ?? undefined, ...(event.step ? { step: event.step } : {}), summary: event.summary, input: event.input === undefined ? undefined : scrubHeldSecrets(event.input), itemId: event.itemId ?? event.eventId, ...teamConnections.toolWhose(event.threadId, activeInternalGenerationByThread.get(event.threadId), name, event.input) },
          turnId: liveTurnId,
        });
        if (event.itemId) toolMessageByItem.set(`${event.threadId}:${event.itemId}`, message.id);
      }
      break;
    case "request.opened": {
      // A structured ask is a question whatever channel carried it, and no approval mode answers a question for the person (at Full access one nobody is there for is not asked).
      const permission = event.requestType === "permission" && !event.questions?.length;
      // The provider's own mode already ran; only Full access, an exact saved command or an exact remembered MCP read tool answers here.
      const asker = bot ?? (speaker ? store.bot(speaker.botId) : undefined);
      if (asker && proactive.fence.answers(event, asker, pushMessage)) break;
      const unattended = permission && asker && event.requestId ? isUnattended(asker.id, event.threadId) : false;
      // No command the owner saved answers for a guest-driven turn.
      const guestDriven = cloudGuestDriven(event.threadId) || botApiThread(event.threadId);
      const ownApprovalMode = (who: BotRecord) => liveApprovalMode(who, event.threadId, isInternalTurn(event.threadId));
      const effectiveApprovalMode = !asker || guestDriven ? "ask"
        : group && speaker?.botId === asker.id ? roomTurnLevels.forRequest(event.threadId, asker.id, () => ownApprovalMode(asker))
          : ownApprovalMode(asker);
      const notAsked = !permission && asker && event.requestId ? questionRouting.notAsked({ botId: asker.id, threadId: event.threadId, level: effectiveApprovalMode, question: event.summary }) : undefined;
      if (notAsked !== undefined && asker && event.requestId) { void answerRequest(event.threadId, event.providerInstanceId ?? asker.modelSelection.instanceId, event.requestId, "answer", notAsked); pushMessage({ role: "bot", kind: "activity", tool: { name: serverLine(personLanguages.forLine(teamHost.privateTo(event.threadId) ?? undefined), "server.questions.notAsked", { question: event.summary.slice(0, 160) }), ok: true } }); break; }
      // Shell descriptors are distinct from computer/MCP permissions: a local desktop must not disable an exact shell grant.
      const command = permission && asker && event.requestId && !event.requiresExplicitApproval && event.command && !guestDriven
        ? commandAllowlistCandidate({ ...event.command, providerInstanceId: event.providerInstanceId ?? asker.modelSelection.instanceId })
        : null;
      // Bound to provider and server config, so a switch or edit invalidates the grant; built-in or spoofed server names never get a durable key.
      const providerInstanceId = asker ? event.providerInstanceId ?? asker.modelSelection.instanceId : "";
      const providerTool = permission && asker && event.requestId && !event.requiresExplicitApproval && !guestDriven
        ? providerMcpTool(event.tool)
        : null;
      const configuredMcp = providerTool && asker ? engineMcpServers(asker)[providerTool.server] : undefined;
      const toolAllowKey = configuredMcp === undefined
        ? null
        : providerToolAllowKey(providerInstanceId, event.tool, configuredMcp);
      const verdict = permission && asker && event.requestId
        ? heldAtSafetyFloor(event, autoVerdict(effectiveApprovalMode, event.tool, {
          requiresExplicitApproval: event.requiresExplicitApproval,
          commandAllowed: Boolean(command && commandAllowlist.matches(asker.id, command)),
          toolAllowed: Boolean(toolAllowKey && asker.alwaysAllow?.includes(toolAllowKey)), ownFilesRead: !guestDriven && readsOwnFiles(DATA_DIR, asker.id, event), // never in a guest's turn: the folder holds its owner's memory
        }))
        : null;
      // Claude accepts --permission-mode auto for any model but silently starts in Manual where auto is unavailable (Haiku 4.5, Sonnet 4.5, an org that disabled it).
      if (
        permission &&
        asker &&
        event.nativeReview === "inactive" &&
        effectiveApprovalMode === "auto" &&
        !nativeReviewNoticed.has(event.threadId)
      ) {
        nativeReviewNoticed.add(event.threadId);
        const model = sessionModelByThread.get(event.threadId);
        pushMessage({
          role: "bot",
          kind: "activity",
          tool: {
            name: `Approve for me: ${providerLabel(event.provider)}'s automatic reviewer is not available${model ? ` for ${model}` : ""}, so this bot asks before each action. Choose a model it supports, or Full access, to stop the prompts.`,
            ok: true,
          },
        });
      }
      if (verdict?.approve && asker && event.requestId) {
        const settled = verdict.approve;
        const instanceId = event.providerInstanceId ?? asker.modelSelection.instanceId; const running = runningTurnEngines.get(event.threadId);
        const instance = running?.instanceId === instanceId ? running : registry.get(instanceId);
        const requestId = event.requestId;
        const { tool, summary } = event;
        const sourceGeneration = directTurnGenerationByThread.get(event.threadId);
        const sourceSpeaker = groupSpeakers.get(event.threadId);
        const isCurrent = () => !shouldIgnoreProviderEvent(event) && (
          (sourceGeneration !== undefined && directTurnGenerationByThread.get(event.threadId) === sourceGeneration) ||
          (sourceSpeaker !== undefined && groupSpeakers.get(event.threadId) === sourceSpeaker)
        );
        // Security: a never-list command is denied in place of any automatic allow.
        if (denyAtSafetyFloor({ event, requestId, bot: asker, adapter: instance?.adapter, isCurrent, say: pushMessage,
          release: () => watchdog.setWaitingOnHuman(event.threadId, false) })) break;
        // The chip is written only AFTER the provider takes the answer.
        void (async () => {
          const outcome = await deliverFullAccessApproval(instance?.adapter, event.threadId, requestId, event.turnId, isCurrent);
          if (!isCurrent()) return;
          if (outcome !== "allowed-once") {
            watchdog.setWaitingOnHuman(event.threadId, false);
            if (outcome !== "unavailable") pushMessage({ role: "bot", kind: "activity", tool: undeliveredApprovalTool(outcome, verdict.source) });
            return;
          }
          pushMessage({
            role: "bot",
            kind: "activity",
            tool: { name: `${settled}: ${summary.slice(0, 120)}`, ok: true },
          });
          // Log only once the provider has actually taken the answer.
          appendDecision(DATA_DIR, {
            threadId: event.threadId,
            requestId,
            botId: asker.id,
            botName: asker.name,
            tool,
            summary,
            decision: "auto-approved",
            source: verdict.source,
            rule: verdict.source === "tool-allowlist" ? toolAllowKey ?? undefined : undefined,
          });
        })().catch(() => {
          // Never crash or manufacture a new permission request after the provider took our answer.
          console.error("[approval] Could not record the provider approval result.");
        });
        break;
      }
      const heldContext = { source: verdict?.source, permission };
      const questions = event.questions?.length ? event.questions : undefined;
      const message = pushMessage({
        role: "bot",
        kind: "options",
        card: {
          title:
            permission && event.approvalScope === "local-computer"
              ? "Local computer approval"
              : permission
                ? "Approval needed"
                : "Your bot has a question",
          subtitle: event.summary,
          options: event.choices?.length ? event.choices : permission ? ["Allow", "Deny"] : [],
          requestId: event.requestId,
          requestType: permission ? "permission" : "question",
          tool: permission ? event.tool : undefined,
          questionRequest: questions
            ? { version: 1, questions, ...(event.origin === "output" ? { origin: "output" as const } : {}) }
            : undefined,
          commandAllowlist: command ?? undefined,
          allowKey: toolAllowKey ?? undefined,
          // Never on a guest's turn: an "always" would outlive it.
          allowSession: permission && event.allowSession && !event.requiresExplicitApproval && !guestDriven ? true : undefined,
          held: approvalHeldReason(heldContext) ?? (permission && guestDriven && routineRun ? confinedWhy(event.threadId) : undefined),
          heldCode: approvalHeldNote(heldContext),
          approvalScope: event.approvalScope,
        },
      });
      if (event.requestId) { askMessageByRequest.set(`${event.threadId}:${event.requestId}`, message.id); if (!permission && asker) askCards.askedAgain(event.threadId, event.requestId, asker.id); }
      if (command && asker && event.requestId) pendingCommandRules.set(`${event.threadId}:${event.requestId}`, { botId: asker.id, candidate: command });
      appendDecision(DATA_DIR, {
        threadId: event.threadId,
        requestId: event.requestId,
        botId: asker?.id,
        botName: asker?.name,
        tool: event.tool,
        summary: event.summary,
        decision: "card-shown",
        source: !permission ? "question" : verdict ? verdict.source : "no-grant",
        origin: !permission && event.origin === "output" ? "output" : undefined,
        unattended: unattended || undefined,
      });
      if (asker) {
        const card = store.messagesFor(event.threadId).find((candidate) => candidate.id === message.id)?.card;
        if (card && !card.answered) {
          if (bot) store.setTaskActivity(bot.id, event.threadId, "waiting-on-you");
          else if (asker.busy) store.setActivity(asker.id, "waiting-on-you");
          if (event.requestId) askCards.showWaitingOnPersonChip(event.threadId, event.requestId, asker, permission ? "approval" : "answer");
          const notificationBot = (routineRun && routineSourceOwner(routineRun)?.bot) || asker;
          notify(buildNotification(
            permission ? "approval" : "question",
            notificationBot,
            (routineRun && routineSourceThread(routineRun)) || event.threadId,
            routineRun?.attention ? `${routineRun.routineName}: ${routineRun.attention}` : event.summary,
          ), routineRun ? { routine: true } : undefined);
        }
      }
      break;
    }
    case "request.resolved": {
      if (event.requestId) pendingCommandRules.delete(`${event.threadId}:${event.requestId}`);
      if (event.requestId) askCards.settleWaitingOnPersonChips(event.threadId, event);
      const waiting = bot ?? (speaker ? store.bot(speaker.botId) : undefined);
      if (bot && turnWaitedOnPerson(store.taskByThread(bot.id, event.threadId))) {
        store.setTaskActivity(bot.id, event.threadId, "working");
      } else if (!bot && turnWaitedOnPerson(waiting)) store.setActivity(waiting.id, "working");
      const messageId = event.requestId ? askMessageByRequest.get(`${event.threadId}:${event.requestId}`) : null;
      if (messageId) {
        const existing = store.messagesFor(event.threadId).find((m) => m.id === messageId);
        if (existing?.card && !existing.card.answered) {
          if (existing.card.requestType === "permission") {
            if (event.source === "timeout") unansweredApprovals.record(event.threadId, event.turnId, existing.card.tool, existing.card.subtitle);
            else if (event.source !== "system" && event.source !== "unavailable") unansweredApprovals.answered(event.threadId, event.turnId, existing.card.tool, existing.card.subtitle);
          }
          if (shouldSettleRequestCard(existing.card, event.source)) {
            store.patchMessage(event.threadId, messageId, {
              card: {
                ...existing.card,
                answered: event.behavior,
                dismissed: isPersistentQuestionCard(existing.card) ? false : event.source !== "user",
                ...(event.source === "timeout" && !isPersistentQuestionCard(existing.card) ? { expired: true } : {}),
              },
            });
          }
        }
        if (event.requestId) askMessageByRequest.delete(`${event.threadId}:${event.requestId}`);
      }
      break;
    }
    case "turn.retrying":
      pushMessage({
        role: "bot",
        kind: "activity",
        tool: { name: `retrying — attempt ${event.attempt + 1}/${RETRY_MAX_ATTEMPTS} in ${Math.round(event.delayMs / 1000)}s — ${event.reason}`, ok: true },
      });
      break;
    case "runtime.notice":
      pushMessage({ role: "bot", kind: "activity", tool: { name: `notice: ${event.message.slice(0, 400)}`, ok: true } });
      break;
    case "runtime.error":
      // A turn the person stopped ends quietly, whatever error the stop cut it short with.
      if (errorTranscript(event.message).kind === "stopped" || personStops.stopped(event.threadId, event.turnId)) {
        pushStoppedTurn(event.turnId);
        break;
      }
      landParkedFiles(false); // above the failure row, which stays the last, retryable line
      pushMessage({ role: "bot", kind: "activity", tool: failedTurnTool(event.message, event) });
      if (event.setup && bot) {
        store.setTaskActivity(bot.id, event.threadId, "dead");
      } else if (event.terminal && bot) {
        // The process died mid-turn: a terminal error settles the turn even though its turn.completed never lands.
        settleDeadTurn(event.threadId, event.turnId);
      }
      break;
    case "session.exited":
      // A session ended without a turn.completed (the process died): release its busy flag and claim at once.
      settleDeadTurn(event.threadId, event.turnId);
      break;
    case "cap.exhausted":
      // The step cap handed the turn off: it has ended even before its turn.completed lands. The handoff path was
      // already noted in the subscription above, so a later turn.completed still resumes from it.
      settleDeadTurn(event.threadId, event.turnId);
      break;
    case "thread.token-usage.updated":
      turnUsage.set(event.threadId, { input: event.input, output: event.output, cachedInput: event.cachedInput });
      if (event.contextTokens !== undefined || event.contextWindow !== undefined) {
        turnContext.set(event.threadId, { tokens: event.contextTokens, window: event.contextWindow });
      }
      break;
    case "turn.completed": {
      askCards.settleWaitingOnPersonChips(event.threadId);
      const internal = isInternalTurn(event.threadId);
      clearInternalTurn(event.threadId);
      const reviewAnswer = reviewAnswerThreads.delete(event.threadId);
      const stoppedTurnId = stoppedTurns.get(event.threadId);
      const clientStopped = personStops.stopped(event.threadId, completedTurnId) || (stoppedTurns.has(event.threadId)
        && (stoppedTurnId === undefined || completedTurnId === undefined || stoppedTurnId === completedTurnId));
      const stopped = event.stopReason === "interrupted" || clientStopped;
      landParkedFiles(!event.ok && stopped);
      if (completedTurnId) {
        const terminal = store.markTerminalAssistantMessage(event.threadId, completedTurnId);
        if (terminal) store.patchMessage(event.threadId, terminal.id, { turnSucceeded: event.ok });
        if (bot && event.ok) store.suggestTaskLink(bot.id, event.threadId, store.activePath(event.threadId)
          .filter((message) => message.role === "bot" && message.kind === "text" && message.turnId === completedTurnId)
          .map((message) => message.text ?? "").join("\n"));
      }
      const reply = lastReply.get(event.threadId) ?? "";
      if (personStops.stopped(event.threadId, completedTurnId)) pushStoppedTurn(completedTurnId);
      personStops.turnEnded(event.threadId, completedTurnId);
      lastReply.delete(event.threadId);
      stoppedTurns.delete(event.threadId);
      // Claude settles a lazy-claim interrupt as exit_before_result, not "interrupted": this generation's marker keeps it from reporting a second incident.
      const lazyClaimAlreadyReported = event.stopReason === "exit_before_result" &&
        turnResourceOwners.get(event.threadId)?.lazyClaimFailureReported === true;
      const computerParked = event.stopReason === "exit_before_result" &&
        turnResourceOwners.get(event.threadId)?.computerParkedOn !== undefined;
      const capContinues = !event.ok && turnStops.read(event.threadId, completedTurnId)?.handoffPath !== undefined;
      // Judged now: an assignment reports its own failure, and has ended by the time the thread settles.
      const failed = !event.ok && !stopped && !lazyClaimAlreadyReported && !computerParked && !capContinues && !routineRun && !activeRoutineRunForThread(event.threadId);
      const broken = failed && !coordinator.assignerOf(event.threadId) ? bot ?? (speaker ? store.bot(speaker.botId) : undefined) : undefined;
      const failureDetail = turnStops.failureCause(event) ?? "the run ended without a result";
      // Filed once the thread has settled, so the Chief's retry finds it free. A turn the person stopped is cancelled, whatever its engine said.
      const facts = { ...turnStops.read(event.threadId, event.turnId)?.flags, stopReason: directRequestOwners.get(event.threadId)?.stopped ? "cancelled" : event.stopReason };
      const held = facts.limit ?? (signedOutStop(facts.stopReason, failureDetail) ? "signed-out" as const : undefined); // a limit or a sign-out: one incident a stretch, the person told by its own notice
      const fileIncident = () => { if (broken && (!held || limitTakeover.firstIncident(broken.id, broken.modelSelection, held, facts.limitResetsAt))) reportIncident({ kind: "failed", bot: broken, threadId: event.threadId, detail: failureDetail, facts, notified: Boolean(held) }); };
      if (failed && bot) void quotaSwitch.turnFailed(bot, event, internal);
      else if (bot && event.ok) quotaSwitch.turnSucceeded(bot, event.threadId);
      const question = bot && event.ok && !stopped && completedTurnId && !routineRun && chiefEscalationsEnabled(cfg) ? needsInputQuestion(store.activePath(event.threadId)
        .findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === completedTurnId)?.text ?? "") : undefined;
      if (bot && question !== undefined) reportEscalation({ kind: "needs-input", bot, threadId: event.threadId, gate: NEEDS_INPUT_GATE, reason: question, alreadyNotified: false });
      if (bot && event.ok && !stopped && completedTurnId && !routineRun && !coordinator.assignerOf(event.threadId)) askCards.ownQuestion(bot.id, event.threadId, completedTurnId);
      const lastReported = turnUsage.get(event.threadId);
      turnUsage.delete(event.threadId);
      const lastContext = turnContext.get(event.threadId);
      turnContext.delete(event.threadId);
      if (bot) {
        const resourceOwner = turnResourceOwners.get(event.threadId);
        const generation = directTurnGenerationByThread.get(event.threadId);
        const isCurrent = () => directTurnGenerationByThread.get(event.threadId) === generation &&
          Boolean(store.taskByThread(bot.id, event.threadId));
        const settleDirectTurn = (resumeQueued = false) => {
          settlingTurns.delete(event.threadId);
          // A stale capture must never release a replacement generation's VM or busy state.
          const ownsResources = resourceOwner &&
            turnResourceOwners.get(event.threadId)?.generation === resourceOwner.generation;
          if (ownsResources) {
            vpsThreadEnded(bot.id, event.threadId);
            releaseLocalVmThread(event.threadId);
          }
          releaseTurnResources(resourceOwner);
          if (!isCurrent()) return;
          if (store.taskByThread(bot.id, event.threadId)?.activity !== "dead") {
            store.setTaskActivity(bot.id, event.threadId, resourceOwner?.computerParkedOn !== undefined ? "parked.computer" : "idle");
          }
          directTurnBots.delete(event.threadId);
          if (continueComputerSelection(event.threadId, generation, event.ok)) return;
          // An asynchronous screenshot finishes after the bus subscribers that normally drain have run.
          if (resumeQueued) {
            drainQueuedSends();
          }
          settleTrackedRequest(event.threadId);
        };
        const tokens = event.usage ?? lastReported;
        const routedModel = quickFallback.routedModel(event.threadId);
        const contextModel = routedModel ?? store.taskByThread(bot.id, event.threadId)?.modelSelection?.model ?? bot.modelSelection.model;
        store.addTaskUsage(bot.id, event.threadId, {
          input: tokens?.input,
          output: tokens?.output,
          cachedInput: tokens?.cachedInput,
          costUsd: event.cost ?? null,
          context: { tokens: lastContext?.tokens, window: lastContext?.window ?? modelContextWindow(contextModel) },
        });
        const settledTask = store.taskByThread(bot.id, event.threadId);
        const selection = settledTask?.modelSelection ?? bot.modelSelection;
        // A provider that omitted a context measurement must not reuse a stale reading from another model or a pre-compaction session.
        const measuredSelection = directTurnBots.get(event.threadId)?.modelSelection ?? selection;
        store.patchTask(bot.id, event.threadId, { lastContextModel: Number.isFinite(lastContext?.tokens) && (lastContext?.tokens ?? 0) > 0
          ? `${measuredSelection.instanceId}:${routedModel ?? measuredSelection.model}` : undefined });
        const promptBytes = turnPromptBytes.get(event.threadId);
        turnPromptBytes.delete(event.threadId);
        bookTurnUsage({
          botId: bot.id,
          botName: bot.name,
          threadId: event.threadId,
          instanceId: selection.instanceId,
          driverKind: registry.get(selection.instanceId)?.driverKind ?? "unknown",
          model: routedModel ?? selection.model,
          input: tokens?.input ?? 0,
          output: tokens?.output ?? 0,
          ...(typeof tokens?.cachedInput === "number" ? { cachedInput: tokens.cachedInput } : {}),
          ...(promptBytes ? { promptBytes } : {}),
          costUsd: event.cost ?? null,
          trigger: routineRun
            ? { kind: "routine", routineId: routineRun.routineId, label: routineRun.routineName, runId: routineRun.id }
            : internal
              ? { kind: "bot", ...(settledTask?.openedBy?.botId ? { botId: settledTask.openedBy.botId } : {}) }
              : turnTriggers.get(event.threadId) ?? { kind: "owner" },
        });
        const digestSettled = completedTurnId ? scheduleTurnDigest({
            botId: bot.id,
            botName: bot.name,
            threadId: event.threadId,
            turnId: completedTurnId,
            succeeded: event.ok,
            driverKind: registry.get(selection.instanceId)?.driverKind,
            instanceId: selection.instanceId,
            reply,
            isCurrent,
            ...(tokens ? { usage: { input: tokens.input ?? 0, output: tokens.output ?? 0, ...(typeof tokens.cachedInput === "number" ? { cachedInput: tokens.cachedInput } : {}), costUsd: event.cost ?? null } } : {}),
          }) : Promise.resolve();
        if (resourceOwner) settlingResourceOwners.set(resourceOwner.threadId, resourceOwner.generation);
        settlingTurns.add(event.threadId);
        liveTurnByThread.delete(event.threadId);
        const routineReportThread = routineRun ? routineSourceThread(routineRun) : null;
        if (!routineReportThread && (!internal || reviewAnswer)) store.patchTask(bot.id, event.threadId, { unread: true });
        if (routineRun && routineReportThread !== event.threadId) automationReports.runSettled(routineRun, completedTurnId);
        else if ((!routineRun || routineRun.status === "completed") && (!internal || reviewAnswer) && !computerSelectionTurns.get(event.threadId)?.selected && doneNotice.atTurnEnd({ botId: bot.id, threadId: event.threadId, review: reviewAnswer, ok: event.ok, routine: Boolean(routineRun) }) === "notify" && !personWaits.atTurnEnd(event.threadId, reply)) {
          notify(buildNotification("done", bot, event.threadId, routineRun ? reply || routineRun.output || routineRun.routineName : reply, {
            avatarUrl: bot.avatarUrl,
            ...(clientExecutionOf(registry.get(selection.instanceId)?.driverKind) ? { client: clientExecutionOf(registry.get(selection.instanceId)?.driverKind)!.client } : {}),
          }), routineRun ? { routine: true } : undefined);
        }
        if (screenPollers.has(event.threadId)) {
          // Keep the thread busy until the final END-state capture: an accepted follow-up must not take the desktop first.
          const settleLeafId = store.activePath(event.threadId).at(-1)?.id;
          let timeout: ReturnType<typeof setTimeout>;
          const screenSettled = Promise.race([
            finalScreenFrame(bot.id, event.threadId),
            new Promise<null>((resolve) => { timeout = setTimeout(() => resolve(null), SCREEN_SETTLE_TIMEOUT_MS); }),
          ]).then((frame) => {
            if (frame && isCurrent()) {
              store.insertMessageAfter(event.threadId, settleLeafId, { role: "bot", kind: "screen", png: frame.png, mime: frame.mime });
            }
          }).catch(() => {}).finally(() => {
            clearTimeout(timeout);
          });
          void Promise.all([screenSettled, digestSettled]).finally(() => settleDirectTurn(true)).finally(fileIncident);
        } else {
          void digestSettled.finally(() => settleDirectTurn(true)).finally(fileIncident);
        }
      } else if (group && speaker) {
        const tokens = event.usage ?? lastReported;
        const speakingBot = store.bot(speaker.botId);
        const selection = speakingBot?.modelSelection;
        roomMemberContexts.record(event.threadId, speaker.botId, compactionReading(registry.get(event.providerInstanceId ?? selection?.instanceId ?? "")?.adapter.capabilities, lastContext), selection?.model, selection && registry.get(selection.instanceId)?.models);
        const promptBytes = turnPromptBytes.get(event.threadId);
        turnPromptBytes.delete(event.threadId);
        bookTurnUsage({
          botId: speaker.botId, botName: speaker.name,
          threadId: event.threadId,
          instanceId: selection?.instanceId ?? "unknown",
          driverKind: (selection && registry.get(selection.instanceId)?.driverKind) ?? "unknown",
          model: selection?.model ?? "unknown",
          input: tokens?.input ?? 0,
          output: tokens?.output ?? 0,
          ...(typeof tokens?.cachedInput === "number" ? { cachedInput: tokens.cachedInput } : {}),
          ...(promptBytes ? { promptBytes } : {}),
          costUsd: event.cost ?? null,
          trigger: routineRun
            ? { kind: "routine", routineId: routineRun.routineId, label: routineRun.routineName, runId: routineRun.id }
            : turnTriggers.get(event.threadId) ?? { kind: "owner" },
        });
        void flushUsageLedger(DATA_DIR).then(() => {
          groupUsageReader.refresh();
          const current = store.group(group.id);
          if (current) broadcast({ kind: "group", group: publicGroupState(current) });
        }).catch(() => {});
        if (completedTurnId) {
          void scheduleTurnDigest({
            botId: speaker.botId, botName: speaker.name,
            threadId: event.threadId, turnId: completedTurnId,
            driverKind: selection && registry.get(selection.instanceId)?.driverKind,
            reply, from: speaker,
            isCurrent: () => store.groupByThread(event.threadId)?.id === group.id,
            usage: { input: tokens?.input ?? 0, output: tokens?.output ?? 0, costUsd: event.cost ?? null },
          });
        }
        liveTurnByThread.delete(event.threadId);
        if (event.ok && !stopped && speakingBot) notify(buildMentionNotification(store, speakingBot, group, { threadId: event.threadId, turnId: completedTurnId, reply, profileName: CLOUD_TEAM ? undefined : cfg.profile?.name }));
      }
      if (speaker) {
        releaseTurnResources(turnResourceOwners.get(event.threadId));
        groupSpeakers.delete(event.threadId);
        const remaining = group ? activeGroupSpeaker(group.id) : undefined;
        if (group) store.patchGroup(group.id, { busyBotId: remaining?.botId ?? null, unread: true });
        const speakingBot = store.bot(speaker.botId);
        if (speakingBot?.busy) store.setActivity(speakingBot.id, "idle");
      }
      if (!bot) fileIncident();
      break;
    }
  }
});

/** Read before the runtime settles the run's turn (the fold runs ahead of settleDirectCoordination), so its children tell. */
function runtimeWorkPending(threadId: string): boolean {
  if (coordinator.outstandingFor(threadId).length > 0) return true;
  return coordinator.active().some(root => !root.parentId && !root.groupId && root.threadId === threadId
    && (root.status === "waiting" || root.status === "resume"
      || ((root.status === "source" || root.status === "running")
        && coordinator.children(root.id).some(child => child.reply !== "none" && child.createdAt >= (root.startedAt ?? 0)))));
}

// Provider sessions only know their own turns' messages, so a harness-appended result marks the task for one replay; the unique suffix keeps a newer marker through a racing replay.
bus.subscribe((event: RuntimeEvent) => { if (!shouldIgnoreProviderEvent(event)) repeats.onEvent(event); });
const personFirst = createPersonFirst({ firstMs: Number(process.env.MB_PERSON_FIRST_MS) || undefined, waiting: (threadId) => watchdog.waiting(threadId) || activeRoutineRunForThread(threadId) !== null,
  stop: async (threadId, line) => { const bot = store.botByThread(threadId); if (!bot) return; store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: line, ok: true } }); turnStops.stopping(threadId, liveTurnByThread.get(threadId), line); await interruptDirectThread(bot.id, threadId, line); } });
bus.subscribe((event: RuntimeEvent) => { if (!shouldIgnoreProviderEvent(event)) personFirst.onEvent(event); });
// A first reply that never comes gets one notice with a way out (server/first-reply-rescue.ts), on listeners of their own.
const firstReplyRescue = createFirstReplyRescue({ store, botForThread, speaker: (threadId) => groupSpeakers.get(threadId), runningEngine: (threadId) => runningTurnEngines.get(threadId)?.instanceId,
  engineName: (instanceId) => engineName(instanceId), quiet: (threadId) => isInternalTurn(threadId) || activeRoutineRunForThread(threadId) !== null,
  live: (threadId, turnId) => liveTurns.running(threadId) === turnId, requests: directRequestOwners });
bus.subscribe((event: RuntimeEvent) => { if (!shouldIgnoreProviderEvent(event)) liveTurns.onEvent(event); }); bus.subscribe((event: RuntimeEvent) => { if (!shouldIgnoreProviderEvent(event)) firstReplyRescue.onEvent(event); });

// Registered after the main fold, so busy is already false here; not gated on event.ok, since queued messages are the user's own words.
bus.subscribe((event: RuntimeEvent) => {
  if (shouldIgnoreProviderEvent(event)) return;
  if (event.type !== "turn.completed") return;
  drainQueuedSends();
});

// One drain at a time: the coordinator's changed hook can re-enter it, which would append the same held line twice.

class DirectSendRefused extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.error === "string" ? body.error : "send refused");
    this.status = status;
    this.body = body;
  }
}

function directSendRefusal(botId: string, threadId: string): DirectSendRefused | null {
  try {
    assertWithinBudget(cfg, DATA_DIR);
  } catch (error) {
    return new DirectSendRefused(409, { error: error instanceof Error ? error.message : String(error), code: "spend_cap" });
  }
  if (!store.taskByThread(botId, threadId)) {
    return new DirectSendRefused(409, { error: "the bot switched tasks before it could receive the message" });
  }
  return null;
}

async function acceptDirectSend(
  input: DirectSendInput,
  guardedStart?: (currentAtStart: BotRecord) => Promise<DirectSendReceipt>,
): Promise<DirectSendReceipt> {
  const { botId, threadId, text, sendId, replyTo, sender, trigger, via, callId, dataContext, personPresent, app, followUp, mentions, modelOverride } = input;
  const refused = directSendRefusal(botId, threadId);
  if (refused) throw refused;
  return sendSequencer.run(
    sendId ? `bot:${botId}:${threadId}:${sendId}` : undefined,
    sendFingerprint(text, replyTo?.id),
    async (): Promise<DirectSendReceipt> => {
      if (sendId) {
        if (cancelledChatFollowup("bot", botId, threadId, sendId)) {
          throw Object.assign(new Error("this queued sendId was cancelled; send a new message to try again"), { status: 409 });
        }
        const accepted = acceptedSendMatch(store.messagesFor(threadId), sendId, text, replyTo?.id);
        if (accepted.kind === "conflict") {
          throw Object.assign(new Error("sendId already belongs to another message"), { status: 409 });
        }
        if (accepted.kind === "match") {
          const canonical = {
            ok: true as const,
            threadId,
            message: accepted.message,
          };
          return accepted.message.steered
            ? { ...canonical, steered: true as const }
            : canonical;
        }
        const queued = queuedSteeredMessage(botId, threadId, sendId);
        if (queued) {
          if (queued.text !== text || queued.replyToId !== replyTo?.id) {
            throw Object.assign(new Error("sendId already belongs to another message"), { status: 409 });
          }
          return { ok: true as const, queued: true as const, queueId: queued.id, threadId, reason: queued.reason, why: waitWords.queued(threadId, queued.reason) };
        }
      }

      // Provider discovery yields, probes afresh for an engine installed or signed in since, and reads a thread's own model's engines at start before it may give way; the transcript reservation after these checks must stay synchronous.
      // A live action-brain turn is pinned to one explicit instance/model below: the bot's and task's saved
      // selections are not this turn's route, so waiting for their provider discovery only adds latency before
      // the action model can start. The pinned instance was already checked ready by actionBrainTurnDecision.
      if (!modelOverride) {
        const ownModel = store.taskByThread(botId, threadId)?.modelSelection, ownModelRead = ownModel && registry.engineRead(ownModel.instanceId, store.bot(botId)?.modelSelection.instanceId);
        if (ownModelRead) await ownModelRead;
        const profile = store.bot(botId);
        if (profile && ((!profile.modelSelection.instanceId && !profile.modelSelection.model) ||
          creditMoves?.due(profile, threadId, registry.instances().flatMap(instance => threadEngine(instance.instanceId) ?? [])))) {
          if (state.enginesRead) await state.enginesRead;
          registry.forgetSnapshots(); await refreshUnsetModelSelections();
        }
      }
      const currentAtStart = store.projectBotForTask(botId, threadId);
      if (!currentAtStart) throw Object.assign(new Error("no such bot"), { status: 404 });
      if (!store.taskByThread(currentAtStart.id, threadId)) {
        throw Object.assign(new Error("the target task no longer exists"), { status: 409 });
      }

      if (guardedStart) return guardedStart(currentAtStart);

      const typedStop = await stopOnTypedCommand({ botId, threadId, text, trigger, personPresent, fromApp: Boolean(app), busy: currentAtStart.busy === true, row: { replyToId: replyTo?.id, sendId, sender, ...spokenLineFields(via, callId) } });
      if (typedStop) return typedStop;
      if (currentAtStart.busy) {
        const personsOwn = personPresent && !app && (trigger.kind === "user" || trigger.kind === "owner"), queuedPrompt = (app?.context ?? "") + personPrompt(threadId, sender, promptWithReply(promptWithDataContext(text, dataContext), replyTo, userNameFor(threadId)));
        const instance = runningTurnInstance(currentAtStart, threadId);
        let steered: SteerOutcome = "refused";
        const steerInput = extractTurnImages(text);
        const carriesImages = steerInput.images.length > 0;
        const steerTarget = handoffs.current(threadId);
        const busyAdmission = admit("direct-busy", {
          carriesImages,
          engineCanSteerImages: engineSteersImages(instance),
          pendingComputerSelection: Boolean(computerSelectionTurns.get(threadId)?.selected),
          engineCanSteer: Boolean(instance?.adapter.capabilities.queueing && instance.adapter.steer),
          followUp,
        });
        // A chosen wait (queue, or restart's Stop) is never cut short by person-first.
        const chose = busyAdmission.action === "queue" ? busyAdmission.chose : undefined;
        if (busyAdmission.action === "steer" && instance?.adapter.steer) {
          const prompt = (app?.context ?? "") + personPrompt(threadId, sender, promptWithReply(promptWithDataContext(steerInput.text, dataContext), replyTo, userNameFor(threadId)));
          steered = await (steerInput.images.length > 0
            ? instance.adapter.steer(threadId, prompt, steerInput.images)
            : instance.adapter.steer(threadId, prompt))
            .catch((): SteerOutcome => "indeterminate");
        }
        // steer() awaits the adapter: re-check ownership before appending, or a late acknowledgement writes into a task the bot no longer owns.
        const current = store.projectBotForTask(botId, threadId);
        if (!current) throw Object.assign(new Error("no such bot"), { status: 404 });
        if (!store.taskByThread(botId, threadId)) {
          throw Object.assign(new Error("the target task no longer exists"), { status: 409 });
        }
        const delivered = steered !== "refused";
        if (delivered) {
          if (steered === "steered" && !current.busy) {
            throw Object.assign(
              new Error("the running turn ended before the steered message could be recorded"),
              { status: 409 },
            );
          }
          // "indeterminate" is recorded too: the words may already be in a turn, and a resend could run them twice.
          if (personPresent) clearUnattended(threadId);
          const message = store.appendMessage(threadId, {
            role: "user",
            kind: "text",
            text,
            replyToId: replyTo?.id,
            sendId,
            ...(dataContext ? { dataContext } : {}), ...(app?.fromApp ? { fromApp: app.fromApp } : {}),
            steered: true,
            sender,
            ...spokenLineFields(via, callId),
          });
          store.setTaskAskedAt(botId, threadId, message.at);
          handoffs.steered(threadId, steerTarget, instance?.instanceId, message.id);
          signInSettle.answerInChat(botId, threadId);
          if (personsOwn) personFirst.wait(threadId, { requeue: (note) => void queueSteeredMessage(current.id, threadId, text, { prompt: note ? `${queuedPrompt}\n\n${note}` : queuedPrompt, rowId: message.id, first: true, queuedAt: message.at, replyToId: replyTo?.id, dataContext, sender, trigger, via, callId, mentions }) });
          return { ok: true as const, steered: true as const, threadId, message };
        }
        if (!current.busy) {
          return startOrQueueDirectMessage(botId, threadId, text, replyTo, sendId, sender, trigger, via, callId, dataContext, app, mentions, modelOverride);
        }
        // An action-brain override is never parked for a later ordinary-model turn. A successful steer above keeps
        // the running turn (with its own model) exactly as before; only an otherwise-queued override is refused.
        if (modelOverride) throw Object.assign(new Error("行动大脑暂时不能接手：机器人当前正忙且运行中的回合无法接收插话。没有改用其他模型执行；请稍后重试。"), { status: 409, code: "action_brain_busy" });
        const queued = queueSteeredMessage(current.id, threadId, text, {
          replyToId: replyTo?.id,
          sendId,
          dataContext, fromApp: app?.fromApp, mentions,
          prompt: queuedPrompt,
          sender,
          trigger,
          via,
          callId,
          first: personsOwn || chose === "restart",
        });
        if (personsOwn && !chose) personFirst.wait(threadId, {});
        if (chose === "restart") await restartForPerson(botId, threadId, trigger);
        return { ok: true as const, queued: true as const, queueId: queued.id, threadId };
      }
      return startOrQueueDirectMessage(botId, threadId, text, replyTo, sendId, sender, trigger, via, callId, dataContext, app, mentions, modelOverride);
    },
  );
}

const MAX_THREADS_OPENED_PER_TURN = 5;

/** Its provenance survives the queue: the bot's own request never passes for a human one authorizing more fan-out. */
async function startOrQueueOpenedThread(
  botId: string,
  threadId: string,
  text: string,
  unattended: boolean,
  origin: WorkOrigin,
): Promise<{ state: "running" } | { state: "queued"; position: number } | { state: "failed"; error: string }> {
  const peerAsk = { botId, name: store.bot(botId)!.name, unattended: unattended || undefined };
  const decision = admit("opened-thread", {}, {
    atCapacity: botAtThreadCapacity(botId, undefined, true),
    groupTurn: Boolean(activeGroupTurnForBot(botId)),
  });
  if (decision.action === "queue") {
    queueSteeredMessage(botId, threadId, text, {
      reason: decision.reason,
      unattended,
      peerAsk,
      origin,
    });
    return { state: "queued", position: queuedThreadPosition(botId, threadId) ?? 1 };
  }
  try {
    await startTurn(botId, text, { threadId, unattended, peerAsk, origin });
    return { state: "running" };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    store.appendMessage(threadId, {
      role: "bot",
      kind: "activity",
      tool: failedTurnTool(`this thread could not start — ${why}`),
    });
    return { state: "failed", error: why };
  }
}

/** The preview shares the Boat's single command endpoint with the agent: a slow interval, a floor between captures, never two in flight. */
const SCREEN_SETTLE_TIMEOUT_MS = 10_000;

function threadTitleGate(bot: Pick<BotRecord, "modelSelection">): { ok: true; instance: ProviderInstance } | { ok: false; refusal: string } {
  if (!llmThreadTitlesEnabled(cfg)) return { ok: false, refusal: "generated thread titles are turned off on this server" };
  if (hostedModels && !hostedModels.allows(bot.modelSelection)) return { ok: false, refusal: hostedModels.error() };
  const instance = registry.get(bot.modelSelection.instanceId);
  if (!instance?.generateText) return { ok: false, refusal: "this bot's model can't generate a title — rename the thread instead" };
  const refusal = policyModelRefusal(instance);
  if (refusal) return { ok: false, refusal };
  try {
    assertWithinBudget(cfg, DATA_DIR);
  } catch (error) {
    return { ok: false, refusal: error instanceof Error ? error.message : String(error) };
  }
  return { ok: true, instance };
}

const titleRegenerations = new Set<string>();

/** The turn's start saves its thread's bookkeeping (title, last asked, read) once, when its synchronous part returns. */
function syncRoutineRunToSource(run: RoutineRun): string | null {
  const source = routineSourceOwner(run);
  if (!source) {
    const execution = run.threadId ? store.taskByThread(run.botId, run.threadId) : null;
    if (execution?.routineRunId === run.id) {
      store.patchTask(run.botId, execution.threadId, {
        routineRunId: undefined,
        ...(["waiting", "completed", "failed", "missed"].includes(run.status) ? { unread: true } : {}),
      });
    }
    return null;
  }
  const sourceThreadId = source.threadId;
  const existing = store.messagesFor(sourceThreadId).find((message) => message.kind === "routine.run" && message.routineRun?.runId === run.id);
  // A bot's run speaks in its own lines; a room goal, a run that began before those existed, and one with no chat of its bot to speak in that works elsewhere keep a card.
  const card = existing || run.target === "room-goal" || (run.threadId !== sourceThreadId && !automationReports.speaksFor(run)) ? routineRunCard(run) : null;
  const statusChanged = card !== null && existing?.routineRun?.status !== run.status;
  if (existing && card) {
    store.patchMessage(sourceThreadId, existing.id, { text: routineRunFallbackText(card, threadLanguage(sourceThreadId)), routineRun: card });
  } else if (card) {
    const message: Omit<Message, "id" | "at"> = { role: "bot", kind: "routine.run", text: routineRunFallbackText(card, threadLanguage(sourceThreadId)), routineRun: card };
    if (source.group) {
      message.from = { botId: source.bot.id, name: source.bot.name, color: source.bot.color };
    }
    store.appendMessage(sourceThreadId, message);
  }

  // Mark only the fresh execution: on its first running update, before dispatch adds any transcript.
  if (run.target === "bot" && run.threadId && run.threadId !== sourceThreadId) {
    const execution = store.taskByThread(run.botId, run.threadId);
    const freshExecution = execution && run.status === "running" && !execution.routineRunId &&
      store.messagesFor(run.threadId).length === 0;
    if (execution && freshExecution) {
      store.patchTask(run.botId, run.threadId, { routineRunId: run.id, unread: false });
    } else if (execution?.routineRunId === run.id && execution.unread) {
      store.patchTask(run.botId, run.threadId, { unread: false });
    }
  }

  if (statusChanged && ["waiting", "completed", "failed", "missed"].includes(run.status)) {
    if (source.group) store.patchGroup(source.group.id, { unread: true });
    else store.patchTask(source.bot.id, sourceThreadId, { unread: true });
  }
  return sourceThreadId;
}

async function interruptRoutineGroupGoal(
  groupId: string | undefined,
  threadId: string,
  outcome?: { status: "stopped" | "limit-reached"; detail: string },
): Promise<void> {
  if (!groupId) {
    oneOnOneGoals.stop(threadId, outcome);
    const owner = store.botByThread(threadId);
    if (owner) await interruptDirectThread(owner.id, threadId);
    return;
  }
  const speaker = groupSpeakers.get(threadId);
  const bot = speaker ? store.bot(speaker.botId) : undefined;
  cancelGroupTurnOperations(groupId, threadId, outcome);
  revokeInternalCapabilitiesForThread(threadId);
  await (bot ? runningTurnInstance(bot, threadId) : null)
    ?.adapter.interruptTurn(threadId)
    .catch(() => {});
  closeOpenApprovals(threadId);
}

/** Cancellation flags flip synchronously; the awaited work only drains capabilities and interrupts started processes. */
async function stopBotForEmergencyApprovalDowngrade(botId: string): Promise<void> {
  const bot = store.bot(botId);
  if (!bot) return;
  for (const task of store.tasks(botId)) {
    if (task.approvalMode === "full" || task.approvalMode === "custom") {
      store.patchTask(botId, task.threadId, { approvalMode: "ask", autoApprove: false, alwaysAllow: [] });
    }
  }
  const directStop = interruptAllDirectThreads(botId);

  const routineRun = state.routines?.activeBotRunForBot(bot.id);
  if (routineRun) {
    if (routineRun.threadId) revokeInternalCapabilitiesForThread(routineRun.threadId);
    cancelDirectTurnDispatch(bot.id, routineRun.threadId);
    await state.routines!.cancelRun(routineRun.id);
    if (routineRun.threadId) closeOpenApprovals(routineRun.threadId);
    await directStop;
    return;
  }

  const groupTurn = activeGroupTurnForBot(bot.id);
  if (groupTurn) {
    revokeInternalCapabilitiesForThread(groupTurn.threadId);
    cancelGroupTurnOperations(groupTurn.group.id, groupTurn.threadId);
    const results = await Promise.allSettled([
      directStop,
      runningTurnInstance(bot, groupTurn.threadId)?.adapter.interruptTurn(groupTurn.threadId),
    ]);
    closeOpenApprovals(groupTurn.threadId);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failure) throw failure.reason;
    return;
  }

  await directStop;
}

 const automationDestinations = createAutomationDestinations({ store, mainThread: botMainThread, runs: () => state.routines?.listRuns() ?? [],
  cloud: CLOUD_HOME ? { owner: CLOUD_OWNER_KEY!, opener: routineOpener, reportFromOthers: cloudReportFromOthers, opened: (threadId, person) => threadStarters.set(threadId, person), outside: (threadId) => outsideLineage.mark(threadId) } : null });
state.routines = new RoutineManager({
  emit: broadcast, limitResetAt: (engine) => limitClock.resetAt(engine), checks: proactive.checks,
  limitBackup: (botId, scope) => { const bot = store.bot(botId); return quotaSwitchEnabled() ? Boolean(bot && limitTakeover.backups(botId, bot.modelSelection, scope, approvalModeFor(bot)).length) : Boolean(bot && startupBackups(bot, cfg.automaticRecovery).length); },
  launchId: DESKTOP_MANAGED && /^[\w-]{1,100}$/.test(process.env.MB_DESKTOP_LAUNCH_ID ?? "")
    ? process.env.MB_DESKTOP_LAUNCH_ID : undefined,
  skipStartupRuns: Boolean(CLOUD_HOME) && wokeFromSleep(DATA_DIR), // a Cloud home waking from a sleep it was stopped for
  hasPendingDelegations: runtimeWorkPending, refusedHandoff: refusedHandoffs.take, handedOffWorkLive: (threadId) => coordinator.outstandingFor(threadId).length > 0,
  routineTurn: (threadId) => directRequestOwners.get(threadId)?.automation !== undefined,
  botState: unattendedDispatchState,
  goalState: (groupId, coordinatorBotId) => {
    if (!groupId) return unattendedDispatchState(coordinatorBotId);
    const group = store.group(groupId);
    const coordinator = store.bot(coordinatorBotId);
    if (
      !group ||
      group.dm ||
      roomSetupPending(group) ||
      !coordinator ||
      coordinator.hidden ||
      !group.memberIds.includes(coordinator.id)
    ) {
      return "missing";
    }
    return groupIsWorking(group) || coordinator.busy ? "busy" : "ready";
  },
  createTask: (botId, title, run) => {
    const task = store.createTask(botId, title, false);
    // On a Cloud home the routine's writer opens a run's conversation; a webhook run is the owner's, but its payload never reaches the lent Mac.
    if (task && CLOUD_HOME && run) {
      threadStarters.set(task.threadId, run.triggerSource === "webhook" ? CLOUD_OWNER_KEY! : routineOpener(run.routineId));
    }
    if (task && run?.triggerSource === "webhook") outsideLineage.mark(task.threadId);
    return task;
  },
  joinConversation: (run) => {
    if (run.eventSource === "wait") return waitRunChat(run, directChatOf, Boolean(CLOUD_HOME));
    const continues = state.routines?.listRoutines().some((routine) => routine.id === run.routineId && routine.schedule.type === "limit_reset");
    if (!continues || run.target !== "bot") return null;
    const source = routineSourceOwner(run);
    if (!source || source.group || source.bot.id !== run.botId) return null;
    return source.threadId;
  },
  createGoalTask: (groupId, title) => store.createGroupTask(groupId, title, false),
  isResultsThread: (botId, threadId) => {
    const bot = store.bot(botId);
    const task = store.taskByThread(botId, threadId);
    return Boolean(bot && !bot.hidden && task && !task.routineRunId);
  },
  resolveResultsThread: (routine, forceNew) => automationDestinations.routine(routine, forceNew),
  eventResultsThread: (event) => automationDestinations.event(event),
  frozenResultsThread: (botId, threadId) => wasOldestThread(store.tasks(botId), threadId) && !cloudGuestOpened(threadId),
  discardResultsThread: (botId, threadId) => {
    const task = store.taskByThread(botId, threadId);
    if (task && !task.busy && !task.routineRunId && store.messagesFor(threadId).length === 0) {
      store.deleteTask(botId, threadId);
      handoffs.forget(threadId);
    }
  },
  startTurn: async (botId, threadId, prompt, runOn, triggerSource, onDispatchError) => {
    if (!state.companyShutdown) await startTurn(botId, prompt, { threadId, runOn, automationSource: triggerSource, onDispatchError });
  },
  startGoal: async (groupId, threadId, prompt, coordinatorBotId, runId, _onDispatchError) => {
    if (!groupId) {
      oneOnOneGoals.start(coordinatorBotId, threadId, prompt, { runId });
      return;
    }
    startGroupTurn(groupId, prompt, undefined, undefined, "goal", undefined, {
      threadId,
      goalCoordinatorBotId: coordinatorBotId,
      goalRunId: runId,
    });
  },
  interruptTurn: async (botId, threadId) => {
    const bot = botForThread(botId, threadId);
    cancelDirectTurnDispatch(botId, threadId);
    revokeInternalCapabilitiesForThread(threadId);
    stopParkedCards(threadId);
    coordinator.stopAwaitingDirect(threadId);
    try {
      await runningTurnInstance(bot, threadId)?.adapter.interruptTurn(threadId);
    } finally {
      closeOpenApprovals(threadId);
    }
  },
  interruptGoal: interruptRoutineGroupGoal,
  onRunChanged: (run) => { cloudHealth?.noteRoutineRun(run); syncRoutineRunToSource(run); },
  onRunCut: (run) => run.groupId ? coordinator.cancelRoom(run.groupId, run.threadId!, ROUTINE_RESTARTED) : coordinator.cancelDirect(run.threadId!, ROUTINE_RESTARTED),
  onRunFailed: (run, alert) => {
    cloudHealth?.noteRoutineRun(run);
    const bot = store.bot(run.botId);
    if (!bot || alert === null || run.deliver === "brief") return;
    const said = alert?.detail ?? run.error, detail = said ? `${run.routineName}: ${said}` : run.routineName;
    automationReports.runFailed(run, said ?? "");
    const notificationBot = routineSourceOwner(run)?.bot ?? bot;
    notify(buildNotification("routine-failed", notificationBot, routineSourceThread(run) ?? run.threadId ?? bot.threadId, detail));
    reportIncident({ kind: "routine-failed", bot, threadId: run.threadId ?? bot.threadId, detail });
  },
  onRunDeferred: (run, alert) => {
    const bot = store.bot(run.botId);
    if (!bot) return;
    const minutes = run.deferredAt != null && run.deferredNoticeAt != null ? Math.max(1, Math.round((run.deferredNoticeAt - run.deferredAt) / 60_000)) : null;
    const detail = `${redactSecretsInText(run.routineName)}: ${alert?.detail ?? `target busy${minutes != null ? ` for ${minutes} minutes` : ""}`}`;
    notify(buildNotification("routine-deferred", routineSourceOwner(run)?.bot ?? bot, routineSourceThread(run) ?? bot.threadId, detail));
  },
});
phones.adoptRoutines(); routineHolds?.attach(state.routines); outsideLineage.settle(state.routines.listRuns(), automationDestinations.eventChat);
// Settle Cloud ownership before anything is served and before any routine can run.
if (CLOUD_HOME && CLOUD_OWNER_KEY && cloudRoutineAuthors) {
  setCloudHome(settleCloudHome({ file: join(DATA_DIR, "cloud-owner.json"), machineId: CLOUD_HOME.machineId, ownerKey: CLOUD_OWNER_KEY, nobodyKey: CLOUD_NOBODY_KEY,
    sessions, personKey, starters: threadStarters, authors: cloudRoutineAuthors, routines: () => state.routines, store, linePersonKey, asSchedule,
    ...(state.restoredAtStart ? { restoredNow: state.restoredAtStart } : {}), ...(state.workspaceRestore.restored && state.workspaceRestore.id ? { lastRestore: state.workspaceRestore.id } : {}),
    settled: (ownership) => { state.cloudEarlierOwners = ownership; }, provenPerson: cloudProvenOwnerPerson, threadStarters: cloudThreadStarters, cardAnswerer: cloudCardAnswerer,
    ownersOrNone: (key) => [CLOUD_OWNER_KEY, CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY].includes(key) || cloudOwnerDevice(key),
    reportFromOthers: cloudReportFromOthers, ownersRoutine: cloudOwnersRoutine, log: (line) => console.log(line) }));
  sessions.onSessionIssued((session) => { if (!session.scopes.includes("admin")) state.cloudHome?.share(); });
  ownerOnlyCache.clear();
}
// Only now: an earlier owner key is the owner's once settled.
state.routines.clearFrozenResultsThreads(); proactive.ensureWatch(); startFirstHour({ hooks: firstHourHooks, fresh: firstHourFresh, store, bus, cfg, dataDir: DATA_DIR, proactive, briefOn: () => proactive.briefOn(), ensureBrief: () => { proactive.ensureWatch(); }, composio, sessions, phones: () => phones.paired(), routines: () => state.routines, mainThread: botMainThread, threadBusy, startTurn, notify, wrote: markTaskContextExternallyUpdated, stale: shouldIgnoreProviderEvent, welcomeDone: () => { adminActorScope.exit(() => saveConfig(welcomeDonePatch(cfg.onboarding))); Object.assign(cfg, loadConfig()); broadcast({ kind: "config", ...configStatus() }); } });
state.orgLibrary = new OrgLibrary({
  dataDir: DATA_DIR,
  store,
  routines: state.routines!,
  skills: { list: listSkills, stamps: skillPackageStamps, setEnabled: setSkillEnabled, installOrg: installOrgSkill, read: readSkillFile, remove: removeSkill },
  presets: presetStore, sections: { read: (section) => readSectionContext(section)?.text ?? "", write: (section, text) => void writeSectionContext(section, text) },
  postState: (message) => utilityParentPort?.postMessage(message),
});
{
  // Set by the port listener above, which TypeScript cannot see run first.
  const early = state.pendingOrgLibraryRelay as { library: unknown } | null;
  if (early) state.orgLibrary.applyRelay(early.library);
  state.pendingOrgLibraryRelay = null;
}
// Separate durable stores: after a crash between the two writes, the correlated RoutineRun's terminal state wins.
const groupGoalRecoveryAt = Date.now();
store.reconcileInterruptedGroupGoals((runId, threadId) => {
  const run = recoveredRoutineGoalRuns().get(runId);
  if (!run || run.threadId !== threadId) return null;
  const status = run.goalStatus ?? (
    run.status === "completed"
      ? "completed"
      : run.status === "cancelled"
        ? "stopped"
        : "failed"
  );
  const detail = run.output ?? run.error ?? (
    status === "completed"
      ? "The scheduled team goal completed before MengBot restarted."
      : status === "stopped"
        ? "The scheduled team goal was stopped."
        : "MengBot restarted before this scheduled team goal finished."
  );
  return { status, detail, finishedAt: run.finishedAt ?? groupGoalRecoveryAt };
});
state.calendarCalls = new CalendarCallManager({
  botExists: (botId) => Boolean(store.bot(botId)),
  onDue: deliverCalendarCall,
});
 store.onChange((change) => { if (change.type === "bot" && store.bot(change.botId)?.busy) botWaits.noteBotBusy(change.botId); });
const recoveryOwners = state.routines.routineRequestReceiptOwners();
if (recoveryOwners.length > 0) {
  const recoveryThreads = [...new Set(recoveryOwners.map((owner) => owner.threadId))];
  state.routines.reconcileRoutineRequestReceipts(
    recoveryThreads.flatMap((threadId) =>
      store.messagesFor(threadId).flatMap((message) => {
        const request = message.card?.routineRequest;
        return request && !message.card?.answered && !message.card?.dismissed
          ? [{ requestId: request.requestId, messageId: message.id, botId: request.botId, threadId: request.threadId }]
          : [];
      }),
    ),
  );
}

const routineRequests = new RoutineRequestService({
  store,
  routines: state.routines, engines: { name: engineName, resetAt: (engine) => limitClock.resetAt(engine), botEngine: (botId) => store.bot(botId)?.modelSelection.instanceId },
  autoApply: routineAppliesDirectly,
  cloudReady: cloudRoutineReadiness,
  canPersist: proposalPersistence,
  // The card can sit open indefinitely, so the target is re-authorized at confirm, not just at proposal.
  validateTarget: (proposerBotId, target) => {
    const proposer = store.bot(proposerBotId);
    const targetBot = store.bot(target.botId);
    if (!targetBot) return `@${target.name} no longer exists, so this routine request cannot be confirmed for it`;
    if (!proposer || !canManage(proposer, targetBot)) {
      return `@${target.name} is no longer in this department, so this routine request cannot be confirmed for it`;
    }
    return null;
  },
});
const memberOwnBot = createMemberOwnBot({ store: () => store, routines: () => state.routines, activeGroupTurnForBot, cancelGroupTurnOperations, revokeInternalCapabilitiesForThread, interruptAllDirectThreads,
  interruptTurn: (bot, threadId) => runningTurnInstance(bot, threadId)?.adapter.interruptTurn(threadId), closeOpenApprovals, deleteBot: (botId) => deleteBotWithLifecycle(botId) });

async function deleteBotWithLifecycle(botId: string, revalidate: () => void = () => {}, setupRequest?: TeamSetupRequest) {
  const deletionResponse = (status: number, body: { error?: string; ok?: boolean; notice?: string }) => ({ status, body });
      revalidate();
      const bot = store.bot(botId);
      if (!bot) return deletionResponse( 404, { error: "no such bot" }); if (bot.defaultBot) return deletionResponse(409, { error: defaultBotRefusal(bot.name) });
      if (computerProviderConfigTransitions.size > 0) {
        return deletionResponse( 409, { error: "computer provider settings are being updated — wait before deleting this bot" });
      }
      if (state.localVmModeChangeBusy) {
        return deletionResponse(409, { error: "Local VM settings are being updated — wait before deleting this bot" });
      }
      if (boatLifecycleBusyBots.has(bot.id)) {
        return deletionResponse( 409, { error: "wait for this bot's cloud computer action to finish before deleting the bot" });
      }
      const activeRoutine = state.routines!.activeRunForBot(bot.id);
      if (activeRoutine) {
        return deletionResponse( 409, {
          error: "stop this bot's active routine before deleting the bot",
        });
      }
      const activeGroup = activeGroupTurnForBot(bot.id);
      if (activeGroup) {
        return deletionResponse( 409, {
          error: `stop this bot's work in channel ${activeGroup.group.name} before deleting the bot`,
        });
      }
      if ((boat.boatConfigured(cfg) || vpsSshAliasForBot(cfg, bot)) && (bot.busy || hasDirectDispatch(bot.id))) {
        return deletionResponse( 409, { error: "stop this bot's work before checking and deleting its cloud computer" });
      }
      const botBoatRecovery = boatCreateRecoverySnapshot().filter((entry) => entry.botId === bot.id);
      const botBoatDeletions = boatDeletionSnapshot().filter((entry) => entry.ownerBotId === bot.id);
      if (botBoatRecovery.some((entry) => !entry.resolved)) {
        return deletionResponse( 409, {
          error: "finish reconciling this bot's pending cloud computer creation before deleting it — check boat.dev, then retry Boat setup",
        });
      }
      // Claim the bot, its channels and its computer lifecycle before the first await, so a save cannot begin halfway through teardown.
      const releaseComputerLifecycle = claimBotComputerLifecycle(bot.id);
      const releasePhoneSecretMutation = claimPhoneSecretBotDeletion(bot.id);
      if (!releasePhoneSecretMutation) {
        releaseComputerLifecycle();
        return deletionResponse( 409, { error: "this bot or one of its channels is securely saving a credential" });
      }
      let claimedLocalVmTarget: LocalVmTarget | null = null;
      try {
        let localVmCleanup: { target: LocalVmTarget; removeContainer: boolean } | null = null;
        if (localVmMode(cfg) === "per-bot") {
          const target = perBotLocalVmTarget(bot.id);
          if (localVmActiveThreads.has(target.key) || localVmLifecycleBusy.has(target.key)) {
            return deletionResponse( 409, { error: "stop this bot's Local VM turn or setup action before deleting the bot" });
          }
          if (localVmLeaseFor(target).current(localVmOwnerBusy)) {
            return deletionResponse(409, { error: "stop this bot's Local VM turn before deleting the bot" });
          }
          // Hold the target from preflight through deletion, so nothing recreates the container in between.
          localVmLifecycleBusy.add(target.key);
          claimedLocalVmTarget = target;
          const vm = await containerComputerStatus(undefined, undefined, target);
          if (!vm.daemonUp && existsSync(target.workspaceDir)) {
            return deletionResponse( 409, {
              error: "start the container runtime so MengBot can remove this bot's Local VM while deleting it",
            });
          }
          if (vm.container !== "missing" && !vm.managed) {
            return deletionResponse(409, {
              error: `The container named ${vm.container_name} was not created by MengBot. Remove it manually before deleting this bot`,
            });
          }
          localVmCleanup = {
            target,
            removeContainer: vm.container !== "missing",
          };
        }

        const vpsInventory = await vps.listManagedVpsComputers(vpsConfigForBot(cfg, bot), managedBoatOwners());
        // A server that cannot answer never keeps the bot: it is deleted, and the answer says what may be left there.
        const vpsLeftOn = vpsInventory.configured && !vpsInventory.available ? vpsSshAliasForBot(cfg, bot) : null;
        const ownedVpsComputers = vpsInventory.instances.filter((instance) => instance.ownerBotId === bot.id);

        if ((botBoatRecovery.length > 0 || botBoatDeletions.length > 0) && !boat.boatConfigured(cfg)) {
          return deletionResponse(409, {
            error: "Reconnect the Boat account that owns this bot's remembered cloud computer, then retry deletion",
          });
        }
        const cloudInventory = await boat.listManagedBoats(cfg, managedBoatOwners());
        if (cloudInventory.configured && !cloudInventory.available) {
          return deletionResponse( 503, {
            error: `${cloudInventory.problem ?? "cloud computer inventory is unavailable"}. The bot was kept so its computer can be retried safely`,
          });
        }
        const ownedBoatComputers = cloudInventory.instances.filter((instance) => instance.ownerBotId === bot.id);

        // Revalidate and record the browser cleanup intent before the first irreversible provider mutation.
        revalidate();
        const browserCleanupRequest = browserCleanup.prepare("bot", bot.id);
        try {
          for (const instance of ownedBoatComputers) {
            const removed = await boat.deleteManagedBoat(cfg, managedBoatOwners(), instance.boxId, instance.name);
            if (removed.pending) {
              throw Object.assign(
                new Error("The cloud computer deletion has started but is still finishing. The bot was kept; retry in a moment"),
                { status: 409 },
              );
            }
          }
          for (const instance of ownedVpsComputers) {
            await vps.removeManagedVpsComputer(vpsConfigForBot(cfg, bot), managedBoatOwners(), instance.name, instance.name);
          }
          if (localVmCleanup) {
            if (localVmCleanup.removeContainer) {
              await containerComputerAction("remove", undefined, undefined, localVmCleanup.target);
            }
            await removeDirectory(localVmCleanup.target.workspaceDir, { recursive: true, force: true });
            localVmSeen.delete(localVmCleanup.target.key);
            localVmIdles.get(localVmCleanup.target.key)?.cancel();
            localVmIdles.delete(localVmCleanup.target.key);
            localVmLeases.forget(localVmCleanup.target.key);
          }
          // Invalidate every bot-callable bearer before the first asynchronous teardown step.
          for (const task of store.tasks(bot.id)) revokeInternalCapabilitiesForThread(task.threadId);
          await interruptAllDirectThreads(bot.id);
          for (const task of store.tasks(bot.id)) {
            purgeTurnAttachmentsForThread(task.threadId);
            clearTurnDigestState(task.threadId);
            settleDirectFollowup(directTurnGenerationByThread.get(task.threadId), { ok: false, text: "The bot was deleted while it was working" });
            directTurnGenerationByThread.delete(task.threadId);
            directTurnBots.delete(task.threadId);
          }
          stopScreenPoller(bot.id);
          activeVpsThreads.delete(bot.id);
          lastReply.delete(bot.threadId);
          cancelPeerApprovalsFor(bot.id);
          computerControl.forget(bot.id);
          computerControlRevision.delete(bot.id);
          const target = perBotLocalVmTarget(bot.id);
          localVmIdles.get(target.key)?.cancel();
          localVmIdles.delete(target.key);
          // Re-check the reviewed receipt at the final durable mutation, so a concurrent profile edit cannot be erased under a stale approval.
          revalidate();
          store.deleteBot(bot.id, setupRequest);
          skillReview.dropBot(bot.id);
          memoryUpkeep.forgetBot(bot.id);
          state.calendarCalls!.removeBot(bot.id);
          browserLive.closeForBot(bot.id);
          cacheKeepWarm.cancelBot(bot.id); warmSummaries.forgetBot(bot.id);
          await forgetTemporaryBrowser(bot.id);
          dataSheets.delete(bot.id);
          if (dataEngine.unavailable() === null) await dataEngine.deleteBot(bot.id).catch((error) => console.warn(`data: could not delete ${bot.id}'s database`, error));
        } catch (error) {
          if (browserCleanupRequest) {
            if (store.bot(bot.id)) browserCleanup.abort(browserCleanupRequest);
            else browserCleanup.commit(browserCleanupRequest);
          }
          throw error;
        }
        if (browserCleanupRequest) {
          const committedCleanup = browserCleanup.commit(browserCleanupRequest);
          const acknowledged = await browserCleanup.ensure(committedCleanup);
          requireBrowserCleanupAcknowledged(acknowledged, `Browser data for ${bot.name}`);
        }
        return deletionResponse(200, { ok: true, ...(vpsLeftOn ? { notice: vpsLeftBehindNotice("Deleted", vpsLeftOn, vps.vpsContainerName(bot.id)) } : {}) });
      } finally {
        if (claimedLocalVmTarget) localVmLifecycleBusy.delete(claimedLocalVmTarget.key);
        releaseComputerLifecycle();
        releasePhoneSecretMutation();
      }
}

const driverCapabilitiesFor = (instanceId: string) => {
  const instance = registry.get(instanceId);
  return instance ? { driverKind: instance.driverKind, agentsMcp: instance.adapter.capabilities.agentsMcp === true } : undefined;
};
const chiefPeerTargetRule = (noun: string) => (proposerBotId: string, targetBotId: string): string | null => {
  const proposer = store.bot(proposerBotId);
  const target = store.bot(targetBotId);
  if (!target) return "that bot no longer exists";
  if (!proposer || !chiefLevel(proposer)) return "only a section's Chief of Staff can change another bot's " + noun;
  if (!canManage(proposer, target)) return "that bot is not in a department this Chief manages";
  return null;
};
const validateModelProposal = (selection: ModelSelection, current?: BotRecord): string | null => {
  const checked = checkedModelSelection(selection, undefined, true);
  if (!checked.ok) return checked.error; if (registry.get(selection.instanceId)?.models.options.some((option) => option.id === selection.model && option.orgBlocked)) return "This account's organization turned that model off. Propose another one.";
  if (current?.approvalGrant) return "Wait for the approval-level confirmation before changing this bot's model";
  if (current) {
    const mode = approvalModeFor(current);
    if (!supportsApprovalMode(selection, mode) || engineSwitchNeedsAsk(mode, current.modelSelection, selection)) {
      return `@${current.name}'s existing permissions are incompatible with that provider. Change its permissions in bot settings, then propose the model change again.`;
    }
  }
  return null;
};
const outsideWrites = createOutsideWrites({ store, notify, language: (threadId) => threadLanguage(threadId), decide: (row) => appendDecision(DATA_DIR, row),
  writeMemory: (botId, threadId, change) => { const written = botMemoryUpdate(teamHost.layer(botId, threadId), change, { source: memorySourceLabel({ room: store.groupByThread(threadId), task: store.taskByThread(teamHost.baseBotId(botId), threadId), threadId }), aboutMe: null, prefer: null }); return written.ok ? null : written.error; } });
const outboundRequests = new OutboundRequestService();
const outboundCounts = new OutboundCounts(join(DATA_DIR, "outbound-counts.json"));
const outboundHold = createOutboundHold({ store, dataDir: DATA_DIR, outboundRequests, outboundCounts, holdMs: OUTBOUND_HOLD_MS, connectorThread, activeGroupTurnForBot, notify });

function resolveAndSendTrust(res: ServerResponse, threadId: string, requestId: string, behavior: "allow" | "deny" | "answer"): boolean {
  const remembered = teamMemoryRequests.resolve(threadId, requestId, behavior) ?? outsideWrites.resolve(threadId, requestId, behavior);
  if (remembered) {
    json(res, 200, remembered);
    return true;
  }
  const outboundCard = store.messagesFor(threadId).find(
    (message) => message.card?.requestId === requestId && message.card.outboundRequest,
  );
  if (outboundCard?.card?.outboundRequest) {
    const outboundBot = outboundCard.from?.botId ? store.bot(outboundCard.from.botId) : store.botByThread(threadId);
    const result = outboundRequests.resolve({ threadId, requestId, behavior });
    if (!result.claimed) {
      if (!outboundCard.card.answered) {
        store.patchMessage(threadId, outboundCard.id, { card: { ...outboundCard.card, answered: "unavailable", dismissed: true } });
      }
      json(res, 200, { ok: true, outcome: "unavailable" });
      return true;
    }
    if (result.state === "already_settled") {
      json(res, 200, { ok: true, outcome: result.behavior === "allow" ? "allowed-once" : "rejected", alreadySettled: true });
      return true;
    }
    store.patchMessage(threadId, outboundCard.id, {
      card: { ...outboundCard.card, answered: result.state === "allowed" ? "allow" : "deny" },
    });
    appendDecision(DATA_DIR, {
      threadId, requestId, botId: outboundBot?.id, botName: outboundBot?.name,
      tool: outboundCard.card.tool, summary: outboundCard.card.subtitle,
      decision: result.state === "allowed" ? "user-approved" : "user-denied", source: "user",
    });
    json(res, 200, { ok: true, outcome: result.state === "allowed" ? "allowed-once" : "rejected" });
    return true;
  }
  return false;
}

const profileRequests = new ProfileRequestService({
  store,
  autoApply: appliesDirectly,
  canPersist: proposalPersistence,
  validateTarget: chiefPeerTargetRule("profile"),
});
const modelRequests = new ModelRequestService({
  store,
  autoApply: appliesDirectly,
  canPersist: proposalPersistence,
  validateTarget: chiefPeerTargetRule("default model"),
  validateModel: validateModelProposal,
  driverCapabilities: driverCapabilitiesFor,
});
const teamSetupTeams = () => [...new Set(["", ...readSections(), ...store.bots.map((bot) => sectionKey(bot.section)), ...store.groups.map((group) => sectionKey(group.section))])];
const teamSetupRequests = new TeamSetupRequestService({
  store, teams: teamSetupTeams, hasTeamAuthority, canPersist: proposalPersistence, maxBots: MAX_WORKSPACE_BOTS, botLimit,
  autoApply: appliesDirectly,
  validateChange: (before, fields) => assertTeamComputerChangeIdle(before, { ...before, ...fields }),
  ownsThread: (botId, threadId) => Boolean(connectorThread(botId, threadId)),
  targetBusy: (botId, sourceThreadId) => {
    if (!sourceThreadId) return Boolean(store.bot(botId)?.busy || hasDirectDispatch(botId) || activeGroupTurnForBot(botId) || state.routines?.activeRunForBot(botId));
    const group = activeGroupTurnForBot(botId);
    const run = state.routines?.activeRunForBot(botId);
    return store.tasks(botId).some(task => task.threadId !== sourceThreadId && threadBusy(botId, task.threadId)) ||
      [...directTurnDispatchClaims].some(([threadId, claim]) => threadId !== sourceThreadId && claim.botId === botId) ||
      Boolean(group && group.threadId !== sourceThreadId) || Boolean(run && run.threadId !== sourceThreadId);
  },
  validateModel: validateModelProposal,
  driverCapabilities: driverCapabilitiesFor,
  deleteBot: async (botId, revalidate, request) => {
    const result = await deleteBotWithLifecycle(botId, revalidate, request);
    if (result.status >= 400) throw new TeamSetupError(result.body.error ?? "The bot could not be deleted", result.status);
  },
});

async function resolveAndSendTeamSetup(res: ServerResponse, args: { botId: string; threadId: string; requestId: string; behavior: string }, ownerReview: boolean): Promise<boolean> {
  const card = store.messagesFor(args.threadId).find((item) => item.card?.requestId === args.requestId && item.card.teamSetupRequest)?.card;
  if (!card) return false;
  if (args.behavior === "allow" && !ownerReview) { json(res, 403, { error: "Approve team setup or deletion from the desktop app or a paired Full-access device. In a local browser, wait until every bot is idle." }); return true; }
  if (args.behavior === "allow" && !card.answered && !card.dismissed && !card.expired) {
    for (const operation of card.teamSetupRequest!.operations) {
      const before = store.bot(operation.botId);
      if (before && operation.action === "update") assertTeamComputerChangeIdle(before, { ...before, ...operation.fields });
    }
  }
  const resolved = await teamSetupRequests.resolve(args);
  if (!resolved) return false;
  if (!resolved.duplicate) {
    appendDecision(DATA_DIR, { threadId: args.threadId, requestId: args.requestId, botId: args.botId, tool: card.tool,
      summary: card.subtitle, decision: resolved.result.state === "applied" ? "user-approved" : "user-denied", source: "user" });
  }
  const current = store.messagesFor(args.threadId).find((item) => item.id === resolved.messageId);
  if (current?.card?.teamSetupRequest?.result && !current.card.teamSetupRequest.resumed) {
    if (answerCardNode(args.threadId, current.id, teamSetupDecisionText(resolved.request))) {
      store.patchMessage(args.threadId, current.id, { card: { ...current.card, teamSetupRequest: { ...current.card.teamSetupRequest, resumed: true } } });
    }
  }
  json(res, 200, { ok: true, outcome: resolved.result.state === "applied" ? "allowed-once" : "rejected", result: resolved.result, alreadySettled: resolved.duplicate });
  return true;
}

/** Routine changes apply on their own since Triggers v2; a card left open from before is expired, never confirmed. */
function resolveAndSendProfile(
  res: ServerResponse,
  args: { botId: string; botName?: string; threadId: string; requestId: string; behavior: string },
): boolean {
  const card = store.messagesFor(args.threadId).find(
    (message) => message.card?.requestId === args.requestId && message.card.profileRequest,
  )?.card;
  if (!card) return false;
  const result = profileRequests.resolve(args);
  if (!result.claimed) return false;
  if (result.state === "applied" || result.state === "denied") {
    appendDecision(DATA_DIR, {
      threadId: args.threadId, requestId: args.requestId, botId: args.botId, botName: args.botName,
      tool: "update_profile", summary: card.subtitle,
      decision: result.state === "applied" ? "user-approved" : "user-denied", source: "user",
    });
  }
  if (result.state === "applied") {
    const target = store.bot(result.targetBotId);
    if (target) broadcast({ kind: "bot", bot: wireBot(target) });
    json(res, 200, {
      ok: true, outcome: "allowed-once", profileFields: result.fields,
      ...(result.settlementPending ? { settlementPending: true, message: result.message } : {}),
    });
    return true;
  }
  if (result.state === "invalid") { json(res, result.status, { error: result.error }); return true; }
  if (result.state === "already_settled") {
    json(res, 200, { ok: true, outcome: result.behavior === "allow" ? "allowed-once" : "rejected", alreadySettled: true });
    return true;
  }
  json(res, 200, { ok: true, outcome: "rejected" });
  return true;
}

function resolveAndSendModel(
  res: ServerResponse,
  args: { botId: string; botName?: string; threadId: string; requestId: string; behavior: string },
): boolean {
  const card = store.messagesFor(args.threadId).find(
    (message) => message.card?.requestId === args.requestId && message.card.modelRequest,
  )?.card;
  if (!card) return false;
  const result = modelRequests.resolve(args);
  if (!result.claimed) return false;
  if (result.state === "applied" || result.state === "denied") {
    appendDecision(DATA_DIR, {
      threadId: args.threadId, requestId: args.requestId, botId: args.botId, botName: args.botName,
      tool: "update_model", summary: card.subtitle,
      decision: result.state === "applied" ? "user-approved" : "user-denied", source: "user",
    });
  }
  if (result.state === "applied") {
    const target = store.bot(result.targetBotId);
    if (target) broadcast({ kind: "bot", bot: wireBot(target) });
    json(res, 200, {
      ok: true, outcome: "allowed-once",
      ...(result.settlementPending ? { settlementPending: true, message: result.message } : {}),
    });
    return true;
  }
  if (result.state === "invalid") { json(res, result.status, { error: result.error }); return true; }
  if (result.state === "already_settled") {
    json(res, 200, { ok: true, outcome: result.behavior === "allow" ? "allowed-once" : "rejected", alreadySettled: true });
    return true;
  }
  json(res, 200, { ok: true, outcome: "rejected" });
  return true;
}

type UndoResult =
  | { claimed: false }
  | { claimed: true; state: "already_undone" | "undone" }
  | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };

function undoSkillCard(botId: string, threadId: string, messageId: string): UndoResult {
  const message = store.messagesFor(threadId).find((candidate) => candidate.id === messageId);
  const card = message?.card;
  const request = card?.skillRequest;
  if (!message || !card || !request) return { claimed: false };
  if (card.undone) return { claimed: true, state: "already_undone" };
  if (!card.autoApplied || card.answered !== "allow") {
    return { claimed: true, state: "invalid", error: "Only a change that applied on its own can be undone here.", status: 409 };
  }
  if (request.botId !== botId || request.threadId !== threadId) {
    return { claimed: true, state: "invalid", error: "this skill request belongs to a different bot", status: 403 };
  }
  if (request.shared) return skillsHost.undoReceipt(botId, threadId, message, { ...request, shared: request.shared });
  const undone = undoSkillWrite(botId, {
    stagedId: request.stagedId,
    name: request.name,
    action: request.action,
    ...(request.previous ? { previous: { skillMd: request.previous.preview, source: request.previous.source, references: request.previous.references ?? [] } } : {}),
  });
  if ("stale" in undone) return { claimed: true, state: "invalid", error: UNDO_STALE, status: 409, stale: true };
  if ("error" in undone) return { claimed: true, state: "invalid", error: undone.error, status: 409 };
  store.patchMessage(threadId, message.id, { card: { ...card, undone: true } });
  return { claimed: true, state: "undone" };
}

async function undoAppliedChange(res: ServerResponse, threadId: string, requestId: string): Promise<void> {
  const message = store.messagesFor(threadId).find((candidate) => candidate.card?.requestId === requestId);
  const card = message?.card;
  if (!message || !card) return json(res, 404, { error: "this change is no longer in the conversation" });
  // The proposing bot comes from the conversation, never from the card payload.
  const botId = message.from?.botId ?? store.botByThread(threadId)?.id;
  if (!botId) return json(res, 400, { error: "this change has no valid owner" });
  let result: UndoResult = { claimed: false };
  if (card.routineRequest) {
    const undone = routineRequests.undo({ botId, threadId, requestId });
    if (undone.claimed && undone.state === "undone" && cloudRoutineAuthors) {
      if (undone.action === "create") cloudRoutineAuthors.remove(undone.routineId);
      else if (undone.action === "update") {
        if (undone.ownersBefore) cloudOwnersRoutine(undone.routineId);
        else cloudRoutineAuthors.forget(undone.routineId);
      } else if (undone.action === "delete" && undone.restoredId) {
        if (undone.ownersBefore) cloudOwnersRoutine(undone.restoredId);
        else cloudRoutineAuthors.wrote(undone.restoredId, cloudRoutineAuthors.writer(undone.routineId) === CLOUD_OUTSIDE_KEY ? CLOUD_OUTSIDE_KEY : CLOUD_NOBODY_KEY);
      }
    }
    result = undone;
  } else if (card.webhookRequest || card.appTriggerRequest) {
    result = card.webhookRequest ? webhookRequests.undo({ botId, threadId, requestId }) : await appTriggers.undo({ botId, threadId, requestId });
  } else if (card.waitRequest) {
    result = card.undone ? { claimed: true, state: "already_undone" } : cancelWaitFromCard(botWaits, store, { botId, threadId, messageId: message.id, waitId: card.waitRequest.waitId }) ? { claimed: true, state: "undone" } : { claimed: true, state: "invalid", error: "This wait has already ended.", status: 409 };
  } else if (card.profileRequest || card.modelRequest) {
    const undone = (card.profileRequest ? profileRequests : modelRequests).undo({ botId, threadId, requestId });
    if (undone.claimed && undone.state === "undone") {
      const target = store.bot(undone.targetBotId);
      if (target) broadcast({ kind: "bot", bot: wireBot(target) });
    }
    result = undone;
  } else if (card.skillRequest) {
    result = undoSkillCard(botId, threadId, message.id);
  } else if (card.teamMemoryRequest) {
    result = teamMemoryRequests.undo(threadId, requestId);
  } else if (card.teamSetupRequest) {
    result = await teamSetupRequests.undo({ botId, threadId, requestId });
  }
  if (!result.claimed) return json(res, 409, { error: "Only a change that applied on its own can be undone here." });
  if (result.state === "invalid") {
    return json(res, result.status, { error: result.error, ...(result.stale ? { code: "changed-since" } : {}) });
  }
  if (result.state === "undone") {
    appendDecision(DATA_DIR, {
      threadId, requestId, botId, botName: store.bot(botId)?.name,
      tool: card.tool, summary: card.subtitle, decision: "user-undone", source: "user",
    });
  }
  json(res, 200, { ok: true, undone: true, ...(result.state === "already_undone" ? { alreadyUndone: true } : {}) });
}

const webhookRequests = new WebhookRequestService({ store, webhooks, botName: (botId) => store.bot(botId)?.name ?? "the bot" }); const botApi = createBotApiHost({ store, startTurn, threadBusy, canStart: canAdmitDirectTurn, canConfine: (botId) => registry.get(store.bot(botId)?.modelSelection.instanceId ?? "")?.adapter.capabilities.guestTurns === "confined", discard: (botId, threadId) => { store.deleteTask(botId, threadId); }, included: () => !cloudPlanTier.starter(), opened: (threadId) => { if (CLOUD_OWNER_KEY) threadStarters.set(threadId, CLOUD_OWNER_KEY); }, hooksBaseUrl: () => webhookIngressStatus().baseUrl, manageRefusal: (auth, botId) => auth.scopes.includes("admin") || (CLOUD_TEAM && levelOf(auth, botId) === "edit") ? null : refusalFor(store.bot(botId)?.name ?? "this bot", "edit"), claimRequest: () => { state.cloudPower?.arrived("/hooks", {}); moveFreeze.assertTurns(); return workspaceMaintenance.request(); }, record: (auth, row) => appendAdminAction(DATA_DIR, { ...row, actor: decisionActorFor(auth) }) });
tieAutomationsToBots(store, { routines: state.routines!, webhooks, apps: appTriggers.manager, waits: botWaits });
ROUTES.push(appTriggers.routes); ROUTES.unshift(createMoveFreezeRoutes({ freeze: moveFreeze, automationsOff: () => switchAutomationsOff({ routines: () => state.routines, calls: () => state.calendarCalls, webhooks: () => webhooks, appEvents: () => appTriggers.manager, waits: () => botWaits }), restart: () => { state.restartRequested = true; gracefulShutdown(); }, busy: createMoveWaits({ bots: () => store.bots, rooms: () => store.groups, answering: (id) => watchdog.answering(id), turn: botHasActiveTurn, runs: () => state.routines?.listRuns() ?? [], roomWorking: (id) => { const group = store.group(id); return Boolean(group && groupIsWorking(group)); }, handoffs: () => coordinator.active(), exists: (node) => !(!node.parentId && node.groupId ? roomRootProblem(node) : roomHandoffProblem(node)), signingIn: () => providerAuthSessions.active }) }));
ROUTES.push(createLimitResetRoutes({ clock: limitClock, routines: state.routines!, requests: routineRequests, engineName, threadEngine: (botId, threadId) => turnSelection(botId, threadId)?.instanceId,
  threadTitle: (botId, threadId) => store.bot(botId) && !store.bot(botId)!.hidden ? store.taskByThread(botId, threadId)?.title ?? null : null,
  created: (id, auth) => cloudRoutineAuthors?.wrote(id, auth.kind === "session" ? actorKey(auth) : CLOUD_NOBODY_KEY) }));

try {
  state.webhookIngress = await listenWebhookIngress(webhooks, {
    port: WEBHOOK_PORT, publicBaseUrl: WEBHOOK_PUBLIC_URL,
    claimRequest: () => { state.cloudPower?.arrived("/hooks", {}); moveFreeze.assertTurns(); return workspaceMaintenance.request(); }, door: botApi.door,
  });
  const advertised = WEBHOOK_PUBLIC_URL ? ` (advertised as ${state.webhookIngress.baseUrl})` : "";
  console.log(`mengbot webhook receiver on http://${state.webhookIngress.host}:${state.webhookIngress.port}${advertised}`);
} catch (error) {
  state.webhookIngressError = error instanceof Error ? error.message : String(error);
  console.error(`mengbot webhook receiver unavailable: ${state.webhookIngressError}`);
}

ROUTES.push(createWebhookRoutes({ webhooks, ingress: webhookIngressStatus, visible: (auth) => visibleTo(viewerFor(auth)) }), botApi.routes);

const RUNTIME_KEEP_MS = 30 * 24 * 60 * 60_000;
handoffTicks.start({ pace: () => state.enginesRead || parkedNodesToReconcile.size > 0 ? "busy" : coordinator.pace(), tick: () => {
  // Recovered reports must see the engine's resume capability before deciding to keep its stored session.
  if (state.enginesRead) return;
  try {
    if (Date.now() - state.runtimePrunedAt >= 24 * 60 * 60_000) {
      // The first tick is the boot: answer roots whose cards were acted on while down, before anything dispatches.
      if (state.runtimePrunedAt === 0) reconcileParkedRoots();
      state.runtimePrunedAt = Date.now();
      coordinator.prune(Date.now() - RUNTIME_KEEP_MS);
    }
    for (const id of parkedNodesToReconcile) {
      const node = coordinator.node(id);
      if (!node || ENDED.has(node.status)) { parkedNodesToReconcile.delete(id); continue; }
      if (node.status !== "waiting" || !node.cards?.length) continue;
      parkedNodesToReconcile.delete(id);
      reconcileParkedNode(node);
    }
    coordinator.tick();
  } catch (error) { console.error("coordinator:", error); }
} });

function reconcileParkedRoots(): void {
  for (const node of coordinator.active()) if (!reconcileParkedNode(node) && node.status === "waiting" && node.cards?.length && !anyCardLive(store, node.threadId, node.cards)) coordinator.releaseParked(node.id, "The card it waited on was replaced or closed");
}
const roomPostBudgets = new Map<string, RoomPostBudget>();
const ROOM_POST_MAX_CHARS = 4_000;

const { quotaSwitch, harnessCardOutcome } = createQuotaSwitchHost({ store, coordinator, registry, turnStops, approvalBus, hostedModels, providerConfigs, policyModelRefusal, checkedTaskModelSwitch, threadBusy, directRequestOwners, startOrQueueDirectMessage, takeover: limitTakeover, ownCards: (requestId, behavior) => computerAsks?.asks.answer(requestId, behavior) ?? false });

// Peer approvals live only in memory: settle every peer card still open on disk, or it locks the composer forever.
{
  const stale = dismissStalePeerCards(approvalBus) + dismissStaleYourComputerCards(store) + (computerAsks?.asks.dismissStale() ?? 0);
  if (stale) console.log(`approvals: dismissed ${stale} card(s) left by a previous run`);
}

function sameCalendarRoster(group: GroupRecord, botIds: readonly string[]): boolean {
  if (group.dm || group.memberIds.length !== botIds.length) return false;
  const wanted = new Set(botIds);
  return group.memberIds.every((id) => wanted.has(id));
}

function ensureCalendarCallRoom(call: CalendarCall): GroupRecord {
  const linked = call.roomId ? store.group(call.roomId) : undefined;
  let group = linked && sameCalendarRoster(linked, call.botIds) && !roomSetupPending(linked)
    ? linked
    : undefined;
  const conflict = group ? null : roomAudienceConflict(call.botIds);
  if (conflict) throw Object.assign(new Error(conflict), { status: 400 });
  group ??= store.createGroup(call.name, call.botIds, false, undefined, {
    bulletin: "",
    defaultResponder: { kind: "everyone" },
    completed: true,
  });
  if (call.roomId !== group.id) state.calendarCalls!.linkRoom(call.id, group.id);
  return group;
}

function deliverCalendarCall(call: CalendarCall, scheduledFor: number): void {
  if (call.botIds.length < 2) return;
  let group: GroupRecord;
  try {
    group = ensureCalendarCallRoom(call);
  } catch (error) {
    console.warn(`calendar call "${call.name}" did not start: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const text = [
    `@everyone ${call.description.trim() || call.name}`,
    ...call.attachments.map((attachment) =>
      `<${attachment.kind === "image" ? "attached-image" : "attached-file"} path="${escapeAttribute(attachment.path)}" name="${escapeAttribute(attachment.name)}" />`
    ),
  ].join("\n\n");
  const sendId = `calendar_${call.id}_${scheduledFor}`;
  const threadIds = new Set([group.threadId, ...(group.tasks ?? []).map((task) => task.threadId)]);
  const messages = [...threadIds].flatMap((threadId) => store.messagesFor(threadId));
  if (messages.some((message) => message.sendId === sendId)) return;
  startGroupTurn(group.id, text, undefined, sendId);
}

/** The name the person gave an attachment, from the newest of this thread's messages that carries its exact tag. */
function attachmentNameInThread(threadId: string, path: string): string | null {
  const messages = store.messagesFor(threadId);
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = messages[i]!.text;
    const name = text ? messageAttachmentName(text, path) : null;
    if (name) return name;
  }
  return null;
}

async function attachmentVmForTurn(capability: InternalCapability): Promise<LocalVmTarget | undefined> {
  const slot = autoVmClaims.get(capability.threadId);
  if (!localVmThreadTargets.has(capability.threadId) &&
      !(slot?.localVm && slot.owner.generation === capability.generation)) return undefined;
  const gate = await computerCallGate(capability);
  if (gate.held) throw Object.assign(new Error(controlRefusal(gate)), { status: 409 });
  const vm = localVmThreadTargets.get(capability.threadId);
  if (!vm || !internalCapabilityIsActive({ ...capability, localVmTarget: vm })) {
    throw Object.assign(new Error("This turn no longer owns the Local VM."), { status: 409 });
  }
  return vm;
}

function waitTurnChecks(capability: InternalCapability, sender: BotRecord): Pick<WaitRouteContext, "sourceRefusal" | "hostRefusal" | "guest" | "peer" | "elsewhere"> { const { threadId } = capability, place = () => { const turn = turnPlaces.get(threadId); return turn?.botId === sender.id ? turn.place : null; };
  return { sourceRefusal: () => { const source = connectorThread(sender.id, threadId); return waitSourceRefusal({ owned: source !== null, room: Boolean(source?.group), depth: capability.depth, handedOff: Boolean(capability.roomHandoffId), routineRun: Boolean(activeRoutineRunForThread(threadId)), outsideDriven: outsideDrivenThread(threadId), personStarted: turnOrigin(capability).kind === "user", guest: cloudGuestDriven(threadId) }); }, hostRefusal: () => hostWaitRefusal({ cloudHome: Boolean(CLOUD_HOME), hosted: HOSTED_WORKSPACE, guest: cloudGuestDriven(threadId), place: place() }), guest: () => cloudGuestDriven(threadId), peer: (name) => findWaitPeer(reachablePeers(store.bots, sender), sender.id, name), elsewhere: placesElsewhere.explain }; }

/** Read fresh every time; a line stamped via the HTTP API does not count, so a bot cannot re-arm the ceiling it just spent. */
function lastHumanRoomMessageAt(group: GroupRecord): number | undefined {
  const messages = store.messagesFor(group.threadId);
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === "user" && message.kind === "text" && !message.via) return message.at;
  }
  return undefined;
}

/** Membership comes from the record, never a tool argument. */
function roomPostEligibility(
  bot: BotRecord,
  group: GroupRecord, fromThreadId: string,
): { ok: true } | { ok: false; status: number; error: string } {
  const verdict = roomTalks(bot, group, fromThreadId);
  if (verdict.ok) return verdict;
  if (verdict.problem === "dm") {
    return { ok: false, status: 400, error: "that is a one-to-one bot channel, not a room — use coordinate_bots to reach a single bot" };
  }
  if (verdict.problem === "not-member") return { ok: false, status: 403, error: "you are not a member of that room" };
  if (verdict.problem === "private") return { ok: false, status: 403, error: PRIVATE_CHAT_ROOM_WRITE };
  // A bot must never settle whether a room's unfinished setup still counts as pending.
  return { ok: false, status: 409, error: "that room is still being set up — it cannot receive messages yet" };
}

function proposalPersistence(botId: string, threadId: string, opensCard = true) {
  if (!store.bot(botId)) {
    return { ok: false as const, status: 403, error: "unknown sender" };
  }
  if (!connectorThread(botId, threadId)) {
    return { ok: false as const, status: 403, error: "source conversation does not belong to sender" };
  }
  if (!opensCard || fullAccessForSource(botId, threadId)) return { ok: true as const };
  const openRequests = store.activePath(threadId).filter(
    (message) =>
      (message.card?.routineRequest?.botId === botId || message.card?.profileRequest?.botId === botId || message.card?.modelRequest?.botId === botId || message.card?.teamSetupRequest?.botId === botId) &&
      !message.card.answered &&
      !message.card.dismissed && !message.card.expired,
  ).length;
  return openRequests >= 8
    ? { ok: false as const, status: 429, error: "confirm or cancel an existing proposal first" }
    : { ok: true as const };
}

function skillProposalPersistence(botId: string, threadId: string, opensCard = true) {
  if (!store.bot(botId)) {
    return { ok: false as const, status: 403, error: "unknown sender" };
  }
  if (!connectorThread(botId, threadId)) {
    return { ok: false as const, status: 403, error: "source conversation does not belong to sender" };
  }
  if (!opensCard || fullAccessForSource(botId, threadId)) return { ok: true as const };
  const openRequests = store.activePath(threadId).filter(
    (message) =>
      message.card?.skillRequest?.botId === botId &&
      !message.card.answered &&
      !message.card.dismissed,
  ).length;
  return openRequests >= 8
    ? { ok: false as const, status: 429, error: "confirm or cancel an existing learned-skill card first" }
    : { ok: true as const };
}

/** Lifecycle metadata only: the exact review copy lives only on the durable approval card. */
/** Ownership comes from the server-authored sender, never the card payload. */
function connectorMessage(botId: string, threadId: string, messageId: string) {
  if (!connectorThread(botId, threadId)) return null;
  const message = store.messagesFor(threadId).find((candidate) => candidate.id === messageId);
  return message?.kind === "connector" && message.connector ? message : null;
}

function connectorCards(threadId: string, resumeKey: string) {
  return store.messagesFor(threadId).filter(
    (message) => message.kind === "connector" && message.connector?.resumeKey === resumeKey,
  );
}

function maybeResumeConnectors(threadId: string, resumeKey: string) {
  const cards = connectorCards(threadId, resumeKey);
  if (!cards.length || cards.some((message) => message.connector?.dismissed || message.connector?.status !== "connected")) return false;
  if (cards.every((message) => message.connector?.resumed)) return true;
  const labels = cards.map((message) => message.connector!.label);
  if (!answerCardNode(threadId, cards[0]!.id, connectionUpdateText(labels))) return true;
  for (const message of cards) {
    store.patchMessage(threadId, message.id, { connector: { ...message.connector!, resumed: true, error: undefined } });
  }
  return true;
}


ROUTES.push(createSecretCardRoutes({ cards: secretCards, phoneSecretSubmissions, threadVisible: (auth, threadId) => visibleTo(viewerFor(auth)).thread(threadId), answerContext: (auth, botId, threadId) => ({ personalCloud: Boolean(CLOUD_PERSONAL), shared: sharedMembership(), owner: (CLOUD_TEAM ? teamOwners.routing.askedPerson(botId, threadId) : null) ?? threadStarters.get(threadId) ?? null, person: auth.kind === "session" ? personKey(auth.session) : null }) }));

// By design MengBot never receives a website password: the person signs in where the bot works, and the bot uses that session.

function signInPlace(bot: BotRecord, threadId: string): Surface | null {
  const turn = turnPlaces.get(threadId);
  if (turn?.botId === bot.id) return turn.place;
  return store.taskByThread(bot.id, threadId)?.surface ?? parseSurface(bot.computer) ?? null;
}

function signInControlKey(bot: BotRecord, threadId: string, place: Surface): string {
  if (place === "browser") return bot.id;
  const team = teamComputerTurns.get(threadId);
  return team?.botId === bot.id ? teamComputerOwner(team.computerId) : botComputerControlKey(bot);
}

/** Appends the new card first, so a failed append leaves the older one actionable. */
function requestSignIn(from: BotRecord, threadId: string, rawSite: unknown, rawReason: unknown):
  { messageId: string; site: string; place: Surface } | { status: number; error: string } {
  const owner = connectorThread(from.id, threadId);
  if (!owner) return { status: 403, error: "source conversation does not belong to sender" };
  const target = normalizeSignInSite(rawSite);
  if (!target) return { status: 400, error: "site must be a web address or a domain, such as example.com" };
  const place = signInPlace(from, threadId);
  if (!place) return { status: 409, error: "this conversation has no browser or computer for the person to sign in on" };
  const reason = typeof rawReason === "string" ? rawReason.trim().slice(0, 240) : "";
  const message = store.appendMessage(threadId, {
    role: "bot",
    kind: "signin",
    text: signInCardText(from.name, target.site, threadLanguage(threadId)),
    ...(owner.group ? { from: { botId: from.id, name: from.name, color: from.color } } : {}),
    signIn: { url: target.url, site: target.site, place, ...(reason ? { reason } : {}) },
  });
  for (const prior of store.activePath(threadId)) {
    if (prior.id === message.id || !prior.signIn || !isPendingSignInRequest(prior, target.site, from.id, Boolean(owner.group))) continue;
    store.patchMessage(threadId, prior.id, { signIn: { ...prior.signIn, superseded: true } }); coordinator.followCard(threadId, prior.id, message.id);
    computerControl.settleHelp(prior.id);
  }
  computerControl.requestHelp(signInControlKey(from, threadId, place), `sign in to ${target.site}`,
    { botId: from.id, threadId, messageId: message.id, site: target.site, place });
  return { messageId: message.id, site: target.site, place };
}

/** In a room, only the asking bot's own card. */
/** The open sign-in card the person is answering, and the page its bot's browser shows (null when none a login could fill). */
async function signInCardPage(botId: string, threadId: string, messageId: string):
  Promise<{ card: SignInRequestCardData; cardHost: string; observed: ObservedPage | null } | { status: number; body: Record<string, unknown> }> {
  const message = signInMessage(botId, threadId, messageId);
  const bot = store.bot(botId);
  if (!bot || !message?.signIn) return { status: 404, body: { error: "no such sign-in request" } };
  const card = message.signIn;
  if (card.superseded) return { status: 409, body: { error: "this sign-in request was superseded by a newer one" } };
  if (signInOutcome(card) || card.answeredInChat) return { status: 409, body: { error: "this sign-in request was already answered" } };
  let cardHost: string;
  try { cardHost = new URL(card.url).hostname.toLowerCase(); }
  catch { return { status: 409, body: { error: "this sign-in request has no page address to save a login for" } }; }
  const browser = card.place === "browser" ? await botBrowserTarget(botForThread(botId, threadId) ?? bot, threadId).catch(() => null) : null;
  const observed = browser ? await observeSignInPage(loginInput(browser.session, browser.spec, browser.env).engine).catch(() => null) : null;
  return { card, cardHost, observed };
}

async function signInSaveTarget(botId: string, threadId: string, messageId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const page = await signInCardPage(botId, threadId, messageId);
  if ("status" in page) return page;
  const elsewhere = cardSignInElsewhere(page.cardHost, page.observed);
  return { status: 200, body: { site: loginSite(page.cardHost), ...(elsewhere ? { signInHost: elsewhere } : {}) } };
}

/** The login is saved before the card settles, so a refused or failed save leaves the card open. */
async function saveLoginFromCard(botId: string, threadId: string, messageId: string, body: Record<string, unknown>):
  Promise<{ status: number; body: Record<string, unknown> }> {
  const fields = parseLoginFields(body, { passwordRequired: true });
  if (!fields.ok) return { status: 400, body: { error: fields.error } };
  const totp = parseTotpField(body.totp);
  if (!totp.ok) return { status: 400, body: { error: totp.error } };
  const page = await signInCardPage(botId, threadId, messageId);
  if ("status" in page) return page;
  const current = signInMessage(botId, threadId, messageId)?.signIn;
  if (!current || current.superseded || signInOutcome(current)) return { status: 409, body: { error: "this sign-in request was answered or replaced while the login was being saved" } };
  const place = cardLoginPlace(page.cardHost, page.observed, body.signInHost);
  logins.create({ ...place, username: fields.value.username ?? "", password: fields.value.password!, totp: totp.value ?? null, source: "card", bots: [botId] });
  const elsewhere = place.hosts.filter((host) => loginSite(host) !== place.site);
  return signInSettle.settle(botId, threadId, messageId, "done", { site: [place.site, ...elsewhere].join(" and ") });
}

/** Saved logins appear by site and username only. */
/** Null while the browser engine is not installed. */
async function botBrowserTarget(bot: BotRecord, threadId: string): Promise<{ session: string; spec: { command: string; env: Record<string, string> }; env: NodeJS.ProcessEnv } | null> {
  const target = await currentBrowserSpec(bot.id, bot.browserProfile, teamHost.browserAudience(threadId));
  return target && { ...target, env: browserRuntimeEnv({ ...target.spec.env, AGENT_BROWSER_SESSION: target.session }) };
}

const { fillLoginForTurn } = createFillLoginTurn({
  place: signInPlace, current: (bot, threadId) => botForThread(bot.id, threadId) ?? bot, builtInBrowserOn: () => builtInBrowserEnabled(cfg),
  browserSelectable, moveToBrowser: (turn) => selectTurnPlace(turn, "browser"), myChrome: (bot) => usesMyChrome(bot.browserProfile),
  target: botBrowserTarget, claim: claimTurnResource, withSecretInput: (session, spec, fill, ctx) => browserRuntime.withSecretInput(session, spec, fill, ctx),
  logins: botLogins, bitwardenTrouble: () => botLogins.bitwarden.status().error, loginInput, remember: (value, kind) => heldSecrets.remember(value, kind),
  stepContext: (bot, turn) => stepContext(bot, turn, () => liveTurnByThread.get(turn.threadId) ?? null),
});

async function localVmPayload(target: LocalVmTarget, auth: RequestAuth) {
  const status = localVmUpdates.describe(target, await containerComputerStatus(undefined, undefined, target));
  return {
    ...localVmViewerStatus(status, auth),
    stop_reason: localVmStopReason(target.key, status),
    commands: setupCommands(status.runtime, process.platform, target),
    idle_timeout_ms: localVmIdleMs(),
    mode: localVmMode(cfg),
    max_instances: localVmMaxInstances(cfg),
  };
}

async function perBotLocalVmCountForModeChange(): Promise<number | null> {
  const targets = [...new Map(store.bots.map((bot) => {
    const target = perBotLocalVmTarget(bot.id);
    return [target.key, target] as const;
  })).values()];
  if (targets.length === 0) return 0;
  const runtime = await containerRuntimeStatus();
  if (!runtime.runtime || !runtime.daemonUp) {
    return targets.some((target) => existsSync(target.workspaceDir)) ? null : 0;
  }
  return existingPerBotLocalVmCount(runtime.runtime);
}

/** `session`: who is asking. On a Team Cloud the profile is theirs alone, never the server's. */
function teamAdminHost() {
  if (!CLOUD_TEAM) return undefined;
  return {
    summary: async () => ({ ...teamAdminSummary({
      apps: composio.configured(cfg) ? await composio.connectedServices(cfg).catch(() => null) : null,
      mcp: mcpServerResponse().servers,
      status: configStatus(),
      voice: { key: Boolean(cfg.tts?.key?.trim()), included: tts.describeVoice(cfg).included === true },
      engines: registry.instances().map((instance) => ({ instanceId: instance.instanceId, name: instance.displayName ?? instance.driverKind, snapshot: registry.lastSnapshot(instance.instanceId) })),
    }), ...await teamConnections.adminExtras() }),
  };
}

/** One index per catalog revision; a refresh resets `updatedAt`, which rebuilds it on the next read. */
function modelPricing(): ModelPricing {
  const catalog = modelPriceCatalog.get();
  const memo = state.modelPricingMemo;
  if (memo?.key !== catalog.updatedAt) {
    const index = catalogCostIndex(catalog.providers, catalog.updatedAt);
    state.modelPricingMemo = { key: catalog.updatedAt, pricing: {
      costOf: (modelId) => index.costOf(modelId),
      // An empty catalog has no day of its own; the checked rate's day is the honest one.
      asOf: catalog.origin === "empty" ? USD_TO_CNY_AS_OF : index.asOf,
    } };
  }
  return state.modelPricingMemo!.pricing;
}

async function describeInstances() {
  const configs = providerConfigs();
  void retryComputerEngineMove();
  const read = testedAi.read(), engines = selectableInstances(await registry.describe({ known: true, reuse: { ms: ENGINE_LIST_REUSE_MS, changed: () => broadcast({ kind: "config", ...configStatus() }) } }));
  await refreshUnsetModelSelections(engines, read);
  const ownReady = cloudCredit !== null && engines.some(instance => !selectionContext.company(instance.instanceId) && readyToRun(instance, selectionContext));
  return engines.map((instance) => {
    const entry = configs[instance.instanceId];
    const modelView = withModelVendors(withDeepSeekAccountModels(instance), entry, modelPricing());
    const described = {
      ...instance, ...testedAi.info(instance),
      models: modelView,
      recommendedModels: recommendedModelsFor(instance, entry, modelView),
      ...instanceIcon(entry),
      ...(entry?.access ? { access: entry.access } : {}), ...(entry?.driver === "openai-compat" && typeof (entry.config as { replyWaitMinutes?: unknown } | undefined)?.replyWaitMinutes === "number" ? { replyWaitMinutes: (entry.config as { replyWaitMinutes: number }).replyWaitMinutes } : {}), ...(heldKeys?.refusal(instance.instanceId) ? { snapshot: { state: "unavailable" as const, reason: TRIAL_KEY_HELD } } : {}),
    };
    if (hostedModels) return { ...described, readOnly: true,
      install: undefined, authentication: undefined, cli: undefined, cliCandidates: [],
    };
    if (cloudCredit?.owns(instance.instanceId)) return { ...described, readOnly: true, trialCredit: cloudCredit.status(),
      install: undefined, authentication: undefined, cli: undefined, cliCandidates: [],
      ...(ownReady && described.snapshot.state === "available" ? { snapshot: { state: "unavailable" as const, reason: TRIAL_CREDIT_OWN_AI } } : {}),
    };
    const policyReason = policyModelRefusal(instance);
    const policy = policyReason ? { policy: { organizationName: managedPolicy.current()!.organizationName, reason: policyReason, ...(managedPolicy.current()!.team ? { team: true } : {}) } } : {};
    if (managedDesktop.owns(instance.instanceId)) return {
      ...described, ...policy, readOnly: true, managed: managedDesktop.info(instance.instanceId),
      install: undefined, authentication: undefined, cli: undefined, cliCandidates: [],
    };
      // Windows keeps what Antigravity's runtime unpacked whenever it is stopped by force.
    if (instance.driverKind === "antigravityAgent" && process.platform === "win32") return { ...described, ...policy, freeUpSpace: true };
    if (entry?.driver !== "claudeAgent") return { ...described, ...policy };
    if (instance.instanceId === CLAUDE_API_INSTANCE) {
      return { ...described, ...policy, authentication: undefined, install: { ...instance.install, signInCommand: undefined } };
    }
    try {
      const claudeAccount = claudeAccountInfo(instance.instanceId, entry, instance.cli ?? instance.cliDefault ?? "claude");
      return { ...described, ...policy, claudeAccount, install: { ...instance.install, signInCommand: claudeAccount.signInCommand } };
    } catch {
      return { ...described, ...policy, install: { ...instance.install, signInCommand: undefined } };
    }
  });
}

async function persistProviderInstance(instanceId: string, instances: NonNullable<AppConfig["instances"]>) {
  saveConfig({ instances }, { replaceInstances: true });
  cfg.instances = instances;
  providerAuthSessions.clearInstance(instanceId);
  bus.detach(instanceId);
  if (Object.hasOwn(instances, instanceId)) {
    await registry.load({ [instanceId]: instanceConfigs(cfg)[instanceId] });
    const live = registry.get(instanceId);
    if (live) bus.attach([live]);
  } else {
    await registry.dispose(instanceId);
  }
  resetPathCache();
}

/** The engine a bot's process in a conversation runs on: the running turn's when it is the bot's, else the bot's selection there. */
function threadEngineId(botId: string, threadId: string): string | undefined {
  const speaking = (groupSpeakers.get(threadId)?.botId ?? botId) === botId;
  return (speaking ? runningTurnEngines.get(threadId)?.instanceId : undefined) ?? botForThread(botId, threadId)?.modelSelection.instanceId;
}

/** One synchronous step; a bearer kept between turns goes only with its own bot's engine. */
function revokeEngineCapabilities(engines: ReadonlySet<string>): void {
  if (!engines.size) return;
  const onChanged = (botId: string, threadId: string) => engines.has(threadEngineId(botId, threadId) ?? "");
  for (const capability of internalCapabilities.values()) {
    if (onChanged(capability.botId, capability.threadId)) revokeEarlierTurnCapabilities(capability.threadId);
  }
  for (const [threadId, slots] of sessionCredentials) {
    for (const slot of slots.keys()) if (onChanged(slot.split(" ")[0]!, threadId)) slots.delete(slot);
  }
}

async function reloadProviders(before: Record<string, unknown>) {
  const configs = providerConfigs();
  const changed = new Set(changedInstanceIds(before, engineLaunches(configs)));
  if (!changed.size) return;
  const onChanged = (botId: string, threadId: string) => changed.has(threadEngineId(botId, threadId) ?? "");
  const direct = store.bots.flatMap((bot) => store.tasks(bot.id)
    .filter((task) => threadBusy(bot.id, task.threadId) && onChanged(bot.id, task.threadId))
    .map((task) => ({ botId: bot.id, threadId: task.threadId, owner: turnResourceOwners.get(task.threadId) })));
  const rooms = [...groupSpeakers.entries()].filter(([threadId, speaker]) => onChanged(speaker.botId, threadId));
  const cause = "turn interrupted — provider settings changed";
  state.providerFleetReloading = true;
  for (const id of changed) providerInstancesChanging.add(id);
  // Those engines' processes are about to die: revoke before the first await.
  revokeEngineCapabilities(changed);
  for (const id of changed) { providerAuthSessions.clearInstance(id); bus.detach(id); }
  for (const task of direct) cancelDirectTurnDispatch(task.botId, task.threadId);
  for (const [threadId] of rooms) {
    const group = store.groupByThread(threadId);
    if (group) cancelGroupTurnOperations(group.id, threadId, { status: "stopped", detail: stoppedTurnOutcome({ reason: cause, activities: [] }), byHarness: true });
  }
  try {
    const kept = [...changed].filter((id) => Object.hasOwn(configs, id));
    await Promise.all([...changed].filter((id) => !Object.hasOwn(configs, id)).map((id) => registry.dispose(id)));
    await registry.load(Object.fromEntries(kept.map((id) => [id, configs[id]])), decorateHostedProvider);
    bus.attach(kept.flatMap((id) => registry.get(id) ?? []));
  } finally {
    // Teardown can swallow terminal events: settle every exact conversation, so no task stays busy forever.
    for (const { botId, threadId, owner } of direct) {
      const interrupted = stoppedTurnText(threadId, liveTurnByThread.get(threadId), cause);
      stopScreenPoller(botId, threadId);
      releaseLocalVmThread(threadId);
      releaseTurnResources(owner);
      endForeignTurns(threadId);
      vpsThreadEnded(botId, threadId);
      watchdog.settle(threadId);
      closeOpenApprovals(threadId);
      directTurnBots.delete(threadId);
      runningTurnEngines.delete(threadId);
      state.routines?.failThread(threadId, "Provider settings changed while this thread was running", { stopReason: "interrupted" });
      if (store.taskByThread(botId, threadId)) {
        store.appendMessage(threadId, {
          role: "bot", kind: "activity",
          tool: failedTurnTool(cause),
        });
        store.setTaskActivity(botId, threadId, "idle");
      }
      settleDirectFollowup(owner?.generation, { ok: false, text: interrupted });
    }
    for (const [threadId, speaker] of rooms) {
      releaseLocalVmThread(threadId);
      releaseTurnResources(turnResourceOwners.get(threadId));
      endForeignTurns(threadId);
      watchdog.settle(threadId);
      closeOpenApprovals(threadId);
      if (groupSpeakers.get(threadId) !== speaker) continue;
      runningTurnEngines.delete(threadId);
      groupSpeakers.delete(threadId);
      const group = store.groupByThread(threadId);
      if (group) store.patchGroup(group.id, { busyBotId: activeGroupSpeaker(group.id)?.botId ?? null });
      store.setActivity(speaker.botId, "idle");
    }
    for (const id of changed) providerInstancesChanging.delete(id);
    state.providerFleetReloading = false;
  }
  // Killed turns settle without turn.completed: drain what queued behind them onto the new fleet.
  drainQueuedSends();
}

// Config writes replace the engines they change. Single-flight, so two settings requests cannot drop each other's changes.
const workspaceBackupAccess = {
  authorized: (req: IncomingMessage, original: RequestAuth) => {
    const current = resolveRequestAuth(req, {
      sessions, cookieName: SESSION_COOKIE, streamPath: "/api/events",
      url: new URL(req.url ?? "/", `http://localhost:${PORT}`),
      loopbackMutationToken: state.desktopMutationToken, companionMutationToken: state.companionMutationToken, loopbackTrust: LOOPBACK.trust, cliOwnerToken: state.cliOwnerToken, relayToken: SERVICE_RELAY_TOKEN, trustLocalBrowser: LOOPBACK.localBrowsers,
    }).auth;
    return Boolean(current?.scopes.includes("admin") && current.kind === original.kind &&
      (current.kind !== "session" || (original.kind === "session" && current.session.id === original.session.id)));
  },
  exclusive: <T>(work: () => Promise<T>, keepLocked?: boolean) => workspaceMaintenance.run(async () => {
    // Recheck inside the exclusive gate: another client may assign a computer while the restore body arrives.
    if (keepLocked && teamComputers.list().some(computer => computer.section !== null)) {
      throw Object.assign(new Error("Unassign team computers before restoring this workspace"), { status: 409 });
    }
    return work();
  }, {
    idle: () => !state.providerFleetReloading && !providerAuthSessions.active && !state.browserEngineInstall &&
      !state.routines?.isTicking && !state.calendarCalls?.isTicking && !botWaits.isTicking &&
      !state.localVmImageBusy && !state.localVmProvisionBusy && !state.localVmModeChangeBusy &&
      !localVmLifecycleBusy.size && !boatLifecycleBusyBots.size && !computerPreviews.size && !orphanBoatLifecycleBusyIds.size &&
      !computerProviderConfigTransitions.size &&
      teamComputers.list().every(computer => !teamComputerInUse(computer)) &&
      store.bots.every((bot) => !botHasActiveTurn(bot.id) && !state.routines?.activeRunForBot(bot.id) && !botComputerControlSnapshot(bot.id).held) &&
      store.groups.every((group) => !groupIsWorking(group)),
    pause: () => { state.routines?.stop(); state.calendarCalls?.stop(); botWaits.stop(); watchdog.stop(); memoryUpkeep.pause(); },
    resume: () => { if (!moveFreeze.frozen()) { state.routines?.start(); state.calendarCalls?.start(); botWaits.start(); } watchdog.start(); memoryUpkeep.resume(); },
    flush: async () => {
      await Promise.all([flushAllProfileHistory(), flushAllMemoryJournals(), flushUsageLedger(DATA_DIR), flushDecisionLog(DATA_DIR), flushAdminActivity(DATA_DIR)]);
      // Writers gated and work idle: release the WAL connection for a consistent snapshot; Store reopens it lazily.
      await closeMessageSearch();
      closeMessageDb();
    },
  }, keepLocked),
  status: () => ({ busy: workspaceMaintenance.active, pendingRestore: workspaceMaintenance.pendingRestore }),
};
const workspaceCopyAccess = { dataDir: DATA_DIR, appVersion: serverVersion(), readBody, restored: state.workspaceRestore, ...workspaceBackupAccess };
const workspaceBackupRoutes = createWorkspaceBackupRoutes(workspaceCopyAccess);
// `workspaceAccess` is assigned at boot, after this line: read it per request.
ROUTES.push(createHostedSlackRoutes({ bot: (id) => store.bot(id), hostedReady: () => Boolean(state.workspaceAccess) && entitled("admin") })); ROUTES.push(createStopLineRoutes());
const orgInstallStatuses = () => state.orgLibrary?.installStatuses() ?? new Map();
ROUTES.push(createBotPresetRoutes({ presets: presetStore, orgStatuses: orgInstallStatuses })); ROUTES.push(createWorkspaceBannerRoutes({ changed: () => broadcast({ kind: "config", ...configStatus() }) }));
ROUTES.push(createSharedComputerRoutes({ enabled: lendingEnabled, computers: sharedComputers, sessionLive: (id) => sessions.isLive(id), environmentId: ENVIRONMENT_ID,
  cloudHomeLender: CLOUD_HOME ? CLOUD_HOME_LENDER : null, principal: sessionLendingPrincipal, personKey, power: () => state.cloudPower, links: CLOUD_HOME ? deviceLinks : null, upgrades, asks: computerAsks?.asks ?? null, answerer: cardAnswererFor }));
// `routines` is assigned at boot, so it is read per request.
ROUTES.push(createBotMessageRoutes({
  store, registry, handoffs, liveTurn: (threadId) => liveTurns.running(threadId), phoneSecretSubmissions, directTurnDispatchClaims, groupSpeakers,
  routines: () => state.routines,
  fromPhone: phones.fromPhone, notePhoneSend: phones.noteSend,
  desktopManaged: DESKTOP_MANAGED, cloudHome: Boolean(CLOUD_HOME), DirectSendRefused,
  acceptDirectSend, directSendRefusal, startTurn, usageTriggerFor, messageSender, cloudGuestSendRefusal, cloudThreadRefusal, resolveAccessRequest: (threadId, requestId, behavior, message) => lendingLifts?.resolve(threadId, requestId, behavior) ?? accessRequests.resolve(threadId, requestId, behavior, message), relayRefusal: CLOUD_TEAM ? (bot, email) => relayedSendRefusal(bot, email, Boolean(email && teamOwners.people?.list().some((one) => one.email === email && one.role !== "member"))) : undefined,
  noAiRefusal: noAiNotice.refusal, cardAnswerRefusal, commandRememberRefusal, requestBehavior, requestedTaskBot, botForThread, threadBusy,
  botAtThreadCapacity, parksBehindCoordination, activeGroupTurnForBot, runningTurnInstance, engineSteersImages, resolveReplyTarget,
  turnSelection, policyModelRefusal, clearUnattended, drainQueuedSends, answeringCardAs, resolveAndSendTrust, resolveAndSendTeamSetup, resolveAndSendMcp,
  resolveAndSendRoutine, resolveAndSendProfile, resolveAndSendModel, resolveSkillRequest, sendSkillResolution, answerRequest,
  deliverLateQuestionAnswer, stopThreadForPerson, cancelDirectTurnDispatch, revokeInternalCapabilitiesForThread,
  cancelGroupTurnOperations, closeOpenApprovals, harnessCardOutcome, answeredIn: (threadId, requestId) => automationReports.answeredIn(teamMessages.inbox.answeredIn(threadId, requestId), requestId), pressRecords: proactive.brief.pressRecords, serverPress: proactive.brief.serverPress,
  goals: oneOnOneGoals, inboxReply: teamMessages.replyIn, typedCardAnswer: askCards.typed, ...(CLOUD_TEAM ? { teamAiOwnerName: () => teamAiOwner(teamOwners.people?.list() ?? [], teamHost.personName)?.name ?? "" } : {}),
  relayedReaction: (threadId, messageId, person, emoji) => void store.setReaction(threadId, messageId, relayedPersonKey(person),
    { emoji, name: person.name ?? person.email, at: Date.now() }),
}));
ROUTES.push(createChatAppRoutes({ store, apps: chatApps, threadRefusal: cloudThreadRefusal, mcpRpc: chatAppsMcp.rpc }));
const { react } = createReactions({
  store, reply: (input) => teamMessages.reactedIn(input.auth, input.threadId, input.target.id, input.answer, { sendId: input.sendId, sender: messageSender(input.auth) }) ?? personReplies.deliver({ ...input, about: "message" }),
  answerCard: (input) => respondToCard({ ...input, via: "reaction" }), withdraw: personReplies.withdraw,
});
const publishedPages = createPublishedPages({ dataDir: DATA_DIR, cloudHome: CLOUD_HOME, selfHosted: !CLOUD_HOME && !HOSTED_WORKSPACE && utilityParentPort === undefined, patch: (threadId, messageId, text, publishedPage) => void store.patchMessage(threadId, messageId, { text, publishedPage }), apps: { chat: chatApps, store } }); ROUTES.push(createReactionRoutes({ react, reactorFor, cloudGuestSendRefusal }), publishedPages.routes, savedSteps.routes, createPlacesElsewhereRoutes({ elsewhere: placesElsewhere, owner: (auth) => !sharedMembership() && !HOSTED_WORKSPACE && (auth.kind === "loopback" || ownHome.owner(auth) || (CLOUD_PERSONAL && cloudOwnerSession(auth))) }));
// `let` slots are read per request.
ROUTES.push(createThreadRoutes({
  groupFor: personRooms.groupForAuth,
  store, userName: userNameFor, sessions, groupUsageReader, lendingEnabled,
  hostedWorkspace: HOSTED_WORKSPACE, sessionCookie: SESSION_COOKIE, loopback: LOOPBACK, defaultPage: DEFAULT_PAGE,
  workspaceAccess: () => state.workspaceAccess,
  desktopMutationToken: () => state.desktopMutationToken,
  companionMutationToken: () => state.companionMutationToken,
  cliOwnerToken: () => state.cliOwnerToken,
  pageSize, messagePage, messageWindow, publicBotQueuedMessages, publicGroupState, wireBot,
  botComputerControlSnapshot, messageFileRootsForThread, viewerFor, visibleTo, coordinator, groupThreadIsWorking, memberDefaultBot: CLOUD_TEAM! ? (email) => { const own = ensureDefaultBot(store, { dataDir: DATA_DIR, person: email, team: CLOUD_TEAM!.name, language: appLanguage() }); if (own) void mengbotOwnChat.claim(own); return own; } : undefined,
  uploads: uploadsFor(createUploadOwners(DATA_DIR), Boolean(CLOUD_TEAM)),
  attachmentInUse: (name) => threadsReferencing(name).length > 0 || store.bots.some((bot) => bot.avatarUrl === `/api/attachments/${name}`),
  keptAttachments: CLOUD_TEAM ? undefined : () => { const routineFiles = state.routines?.attachmentPaths(); return routineFiles && state.calendarCalls ? keptAttachmentNames([...store.bots.map((bot) => bot.avatarUrl), cfg.profile?.avatarUrl], [workspaceBannerStore.current()?.name, ...routineFiles,
    ...state.calendarCalls.list().flatMap((call) => call.attachments?.map((file) => file.path) ?? []), ...[...turnAttachmentsByTurn.values()].flat().map((file) => file.path)]) : null; },
})); offerAttachmentClear(!CLOUD_TEAM);
ROUTES.push(createBotCreateRoutes({
  store, cfg, presetStore, orgInstallStatuses,
  hostedWorkspace: HOSTED_WORKSPACE, hostedFullAccessRefusal: HOSTED_FULL_ACCESS_REFUSAL, desktopManaged: DESKTOP_MANAGED,
  maxWorkspaceBots: MAX_WORKSPACE_BOTS, botLimit, cloudOwnerKey: CLOUD_OWNER_KEY,
  hostedModels, cloudRoutineAuthors,
  routines: () => state.routines,
  storedAvatarExists, defaultSelection, checkedModelSelection, cloudOwnerSession, wireBot, team: CLOUD_TEAM && teamOwners.people ? { name: CLOUD_TEAM.name, people: teamOwners.people } : null,
  engineDriverKind: (instanceId) => registry.get(instanceId)?.driverKind,
  personaliseSetupCard: (bot) => setupSuggestions.personalise(bot.id),
  // No client on this computer, no employee: the folder it works in sits inside that client.
  clientInstalled: (kind) => {
    if (kind === "dshDesktop") {
      const desktop = registry.instances().find((instance) => instance.driverKind === CLIENT_DRIVER_KINDS.dshDesktop);
      return Boolean((desktop ? registry.cliTarget(desktop.instanceId)?.cli?.trim() : null) || resolveDshDesktopCli());
    }
    // The GUI employee needs the app's visible window, which the driver's snapshot probe records as available.
    if (kind === "dshGui") {
      const gui = registry.instances().find((instance) => instance.driverKind === CLIENT_DRIVER_KINDS.dshGui);
      if (!gui) return false;
      return (registry.lastSnapshot(gui.instanceId) ?? registry.knownSnapshot(gui.instanceId))?.state === "available";
    }
    return false;
  },
  // A DeepSeek Harness employee runs on the desktop app's own engine instance and starts on its default model.
  clientDefaultSelection: async (kind) => {
    const driverKind = CLIENT_DRIVER_KINDS[kind];
    const desktop = registry.instances().find((instance) => instance.driverKind === driverKind || instance.instanceId === driverKind);
    if (!desktop) return null;
    const catalog = (desktop as { models?: { default?: string; options?: Array<{ id: string }> } }).models;
    // Prefer the signed-in DeepSeek account model when the app offers one: it needs no separate API key.
    const model = catalog?.options?.find((option) => option.id.startsWith("deepseek-account/"))?.id || catalog?.default || catalog?.options?.[0]?.id;
    if (!model) return null;
    return { instanceId: desktop.instanceId, model };
  },
}), createTeamOwnerRoutes({ team: CLOUD_TEAM, people: teamOwners.people, store, record: (auth, row) => appendAdminAction(DATA_DIR, { ...row, actor: decisionActorFor(auth) }), sees: (auth, botId) => visibleTo(viewerFor(auth)).bot(botId), publicBot,
  profileOf: (email) => teamHost.people.profile(personKey({ id: "", email })) }));
ROUTES.push(createBotSettingsRoutes({
  store, cfg, registry, commandAllowlist, commandAllowlistDrivers: COMMAND_ALLOWLIST_DRIVERS,
  cloudHome: Boolean(CLOUD_HOME), cloudOwnerProfileFields: CLOUD_OWNER_PROFILE_FIELDS,
  hostedModels, supportsApprovalMode, directTurnBots, broadcast, wireBot, cloudOwnerSession, storedAvatarExists,
  requestedTaskBot, threadBusy, activeGroupTurnForBot, checkedModelSelection, engineSwitchNeedsAsk, readCursor,
  canManageCommandAllowlist, commandAllowlistResponse, cardAnswerRefusal, threadRead: teamMessages.seen, levelOf,
}));
ROUTES.push(createBotOrderRoutes({ store, visibleFor: (auth) => visibleTo(viewerFor(auth)) }), createBotAccessRoutes({ team: CLOUD_TEAM, people: teamOwners.people, store, levelOf, wireBot, publicGroupState, broadcast, audienceChanged, record: (auth, row) => appendAdminAction(DATA_DIR, { ...row, actor: decisionActorFor(auth) }) }), accessRequests.routes);
ROUTES.push(createBotPatchRoutes({
  store, cfg, registry, sessions, browserRuntime, browserLive, memoryUpkeep, cacheKeepWarm, hostedModels, supportsApprovalMode,
  routines: () => state.routines, activeVpsThreads,
  hostedWorkspace: HOSTED_WORKSPACE, hostedFullAccessRefusal: HOSTED_FULL_ACCESS_REFUSAL, desktopManaged: DESKTOP_MANAGED, maxWorkspaceBots: MAX_WORKSPACE_BOTS,
  broadcast, wireBot, publicGroupState, audienceChanged, storedAvatarExists, requestedTaskBot, threadBusy, activeGroupTurnForBot,
  checkedModelSelection, engineSwitchNeedsAsk, currentBrowserSession, interruptAllDirectThreads, cancelGroupTurnOperations,
  revokeInternalCapabilitiesForThread, runningTurnInstance, closeOpenApprovals, assertTeamComputerChangeIdle, forgetTemporaryBrowser, levelOf, team: Boolean(CLOUD_TEAM), mainThreadTasks,
}));
ROUTES.push(createBotLifecycleRoutes({
  store, routines: () => state.routines, interruptAllDirectThreads, cancelDirectTurnDispatch, revokeInternalCapabilitiesForThread,
  activeGroupTurnForBot, cancelGroupTurnOperations, runningTurnInstance, closeOpenApprovals, deleteBotWithLifecycle,
}));
ROUTES.push(createBotSkillsRoutes({ store, cfg, listBotSkills, readBotSkillFile, stagedSkillListing }));
ROUTES.push(createHighLevelRoutes({ service: highlevel })); ROUTES.push(createEmailRoutes({ service: emailService }));
ROUTES.push(phones.routes);
ROUTES.push(createSkillShareRoutes({ enabled: () => skillsHost.mode() !== "off", botExists: (id) => Boolean(store.bot(id)),
  cardRefusal: (auth, threadId, requestId) => cardAnswerRefusal(auth, threadId, requestId, "allow"), shareFromReceipt: skillsHost.shareFromReceipt, shareFromBot: skillsHost.shareFromBot }));
ROUTES.push(createTeamContextRoutes({ store, teamMemory }));
ROUTES.push(createBotMemoryRoutes({
  bot: (id) => store.bot(id),
  ...(CLOUD_TEAM ? { ownLayer: (auth: RequestAuth, botId: string) => auth.kind === "session" && visibleTo(viewerFor(auth)).bot(botId)
    ? layerId(botId, memberAudience(personKey(auth.session))) : null } : {}),
  taskByThread: (botId, threadId) => store.taskByThread(botId, threadId),
  upkeep: memoryUpkeep,
  ...(lendingMemory ? {
    lendingReview: {
      needed: (botId: string) => {
        if (!lendingMemory!.reconcile(botId, foreignTurnRunning(botId), { cached: true }).changedBySomeoneElse) return null;
        const { token, changed } = lendingMemory!.reviewInfo(botId);
        return { token, changed };
      },
      accept: (botId: string, token: string) => lendingMemory!.review(botId, foreignTurnRunning(botId), token).ok,
      // One of the owner's own devices, never loopback, which on a Cloud home is a bot's shell.
      owner: cloudOwnerSession,
    },
    ownersWrite: <T,>(auth: RequestAuth, botId: string, write: () => T): T =>
      cloudOwnerSession(auth) ? lendingMemory!.trustedWrite(botId, write) : write(),
  } : {}),
  aboutMe: (auth) => CLOUD_TEAM ? (auth.kind === "session" ? teamHost.memberProfile(auth.session).aboutMe : "") : cfg.profile?.aboutMe ?? "",
  saveAboutMe: (aboutMe, auth) => {
    if (CLOUD_TEAM) {
      if (auth.kind === "session") teamHost.saveMemberProfile(auth.session, { aboutMe });
    } else {
      saveConfig({ profile: { ...cfg.profile, aboutMe } });
      Object.assign(cfg, loadConfig());
    }
    broadcast({ kind: "config", ...configStatus() });
  },
}));
const teamMoveIn = CLOUD_TEAM ? createTeamMoveIn({ team: CLOUD_TEAM, dataDir: DATA_DIR, sessions, store, routines: () => state.routines, library: () => readSkillLibraryIndex(), starters: threadStarters }) : null; const cloudSendOwner = (auth: RequestAuth) => teamMoveIn ? teamMoveIn.owner(auth) : (CLOUD_HOME && auth.kind === "session" && auth.scopes.includes("admin")) || ownHome.owner(auth) ? { person: actorKey(auth as RequestAuth & { kind: "session" }), name: cfg.profile?.name?.trim() || "User" } : null; const botMoves = CLOUD_PERSONAL ? createBotMoves({ store, routines: () => state.routines, webhooks: () => webhooks, appEvents: () => appTriggers.manager, waits: () => botWaits, busy: (id) => botHasActiveTurn(id) || Boolean(state.routines?.activeRunForBot(id)) }) : null; ROUTES.push(createBotMoveRoutes({ moves: botMoves, enabled: CLOUD_PERSONAL })); if (teamMoveIn) { ROUTES.unshift(teamMoveIn.guard); ROUTES.push(teamMoveIn.routes); teamOwners.backfill(teamMoveIn.list()); } ROUTES.push(createDeciderRoutes({ decider, extractor, config: () => cfg }), createTtsRoutes({ config: () => cfg, dataDir: DATA_DIR }), createHelperSuggestionRoutes({ notNow: proactive.suggestionNotNow }), createSetupRequestRoutes({ store, language: () => appLanguage() ?? Intl.DateTimeFormat().resolvedOptions().locale, sendRefusal: cloudGuestSendRefusal, presser: (auth) => setupPresser(sharedMembership(), auth, messageSender(auth)), canSetUp: (botId, threadId) => registry.get(store.projectBotForTask(botId, threadId)?.modelSelection.instanceId ?? "")?.adapter.capabilities.agentsMcp === true, send: (auth, botId, threadId, text) => acceptDirectSend({ botId, threadId, text, sender: messageSender(auth), trigger: usageTriggerFor(auth), personPresent: auth.kind === "session" || DESKTOP_MANAGED }) }), createNotificationRoutes(undefined, threadShown, CLOUD_TEAM ? (auth, entry) => teamOwners.routing.notificationReaches(teamOwners.viewer(auth), entry) : undefined), createUpdateCheckRoutes({ check: serverUpdateChecker({ desktopManaged: DESKTOP_MANAGED, managed: Boolean(CLOUD_HOME || HOSTED_WORKSPACE) }) }), createTimeZoneRoutes({ adopts: Boolean(CLOUD_HOME), dataDir: DATA_DIR, changed: () => state.routines?.rescheduleLocalTimes() }), createCloudSendRoutes({ appVersion: serverVersion(), ...(CLOUD_TEAM ? { refusal: personalMoveRefusal(CLOUD_TEAM), scope: (auth) => teamMoveIn?.scope(auth) ?? null } : {}), bots: () => store.bots, messagesTail: (threadId, limit) => store.messagesTail(threadId, limit), skills: (bot) => listSkills(bot.id), logins, config: () => cfg, lineLanguage: personLanguages.forLine, chats: { store, dataDir: DATA_DIR, owner: cloudSendOwner, ...(CLOUD_OWNER_KEY ? { ownerKey: CLOUD_OWNER_KEY } : {}), stamped: (threadId) => ownerOnlyCache.delete(threadId), instanceExists: (id) => Boolean(registry.get(id)), approvalSupported: (selection, mode) => supportsApprovalMode(selection, mode) }, cloudHome: Boolean(CLOUD_HOME), ownHome: ownHome.owner, automations: { routines: () => state.routines, calls: () => state.calendarCalls, webhooks: () => webhooks, appEvents: () => appTriggers.manager, waits: () => botWaits }, connectionsMoved: (language) => cloudConnections.moved(language), connections: () => cloudConnections.connections(), connectionFingerprints: (nonce) => cloudConnections.fingerprints(nonce), move: { dataDir: DATA_DIR, store, routines: () => state.routines, calls: () => state.calendarCalls, webhooks: () => webhooks, appEvents: () => appTriggers.manager, claudeCodeSkills: () => (claudeUserSkillsEnabled(cfg) ? claudeCodeSkillInputs() : []), instanceExists: (id) => Boolean(registry.get(id)), owner: cloudSendOwner, ownRoutine: (routine, person) => { cloudRoutineAuthors?.record(routine.id, routine); cloudRoutineAuthors?.wrote(routine.id, person); }, arrived: () => ownerOnlyCache.clear(), teamMemory, aboutMe: () => cfg.profile?.aboutMe ?? "", saveAboutMe: (text) => { saveConfig({ profile: { ...cfg.profile, aboutMe: text } }); Object.assign(cfg, loadConfig()); broadcast({ kind: "config", ...configStatus() }); } } }), cloudConnections.routes, createTodayRoutes({ visibleFor: (auth) => visibleTo(viewerFor(auth)), ...(teamOwners.asks ? { asks: teamOwners.asks, messages: teamMessages.needsYou } : {}), sources: () => ({ bots: store.bots, groups: store.groups, routines: state.routines, parked: coordinator.active(), engines: registry.instances().map((instance) => ({ instanceId: instance.instanceId, snapshot: registry.lastSnapshot(instance.instanceId) })) }) }), createInboxRoutes(teamMessages));
if (CLOUD_TEAM) teamHost.adoptServerProfile(sessions.list().flatMap((session) => session.email ? [session.email] : []));
ROUTES.push(createSidebarSectionRoutes({ store, teamComputers, maxBots: MAX_WORKSPACE_BOTS, assertTeamComputerChangeIdle, wireBot }), createPresenceRoutes({ isOwner: ownerOrAdmin, heard: (auth, language) => personLanguages.heard(auth.kind === "session" ? actorKey(auth) : THIS_COMPUTER, language), sawChat: (auth, threadId) => { if (ownerOrAdmin(auth) && store.botByThread(threadId)) sawThread(threadId); }, active: async (source, zone, language) => { const answer = await proactive.brief.active(source, zone, language); firstHourHooks.arrived(); return answer; }, ...(CLOUD_TEAM ? { member: (auth) => { noAiNotice.flush(); return teamMessages.arrived(auth); } } : {}) }), createMeRoutes({ team: CLOUD_TEAM, session: (auth) => (auth.kind === "session" ? auth.session : null), profile: teamHost.memberProfile, save: teamHost.saveMemberProfile, seed: teamHost.seedMemberProfile, seeded: teamHost.seededFields, changed: () => broadcast({ kind: "config", ...configStatus() }) }), createTeamPhoneRoutes({ team: CLOUD_TEAM, sessions, publicBase: (req, auth) => publicUrl() ?? (auth.kind === "session" ? requestOrigin(req) : null) }),
  createTeamConnectionRoutes({ host: teamConnections, cfg: () => cfg, composio, policy: managedPolicy, publicOrigin: CLOUD_HOME?.publicOrigin ?? null, record: (auth, row) => appendAdminAction(DATA_DIR, { ...row, actor: decisionActorFor(auth) }) }), createSignInCardRoutes({ settle: signInSettle.settle, saveLogin: (botId, threadId, messageId, body, auth) => CLOUD_TEAM && !auth.scopes.includes("admin") ? Promise.resolve({ status: 403 as const, body: { error: memberLoginRefusal(CLOUD_TEAM) } }) : saveLoginFromCard(botId, threadId, messageId, body), saveTarget: signInSaveTarget, threadVisible: (auth, threadId) => visibleTo(viewerFor(auth)).thread(threadId) }));
const dataReset = createDataReset({ dataDir: DATA_DIR, log: (line) => console.warn(line) });
// Generated pictures and clips: the tools run in their own process, so the work happens here with the saved settings.
const mediaGenerator = createMediaGenerator({ config: () => cfg });
ROUTES.push(marketIconRoute);
ROUTES.push(createDataResetRoutes({
  reset: dataReset,
  // A Cloud home or a hosted workspace is other people's too: only this computer's own data can be factory reset.
  allowed: () => !CLOUD_HOME && !HOSTED_WORKSPACE,
}));
ROUTES.push(createRoomHoldRoutes({
  group: (id) => store.group(id),
  groupFor: personRooms.groupForAuth,
  setHold: (groupId, botId, held) => {
    const updated = setRoomHold(groupId, botId, held);
    return updated ? publicGroupState(updated) : null;
  },
}));
// `routines` and `orgLibrary` are assigned at boot, after this line: read them per request.
ROUTES.push(createGroupRoutes({
  store,
  cloudHome: Boolean(CLOUD_HOME),
  visibleFor: (auth) => visibleTo(viewerFor(auth)),
  actorKey,
  threadStarters,
  createChannel,
  publicGroupState,
  groupFor: personRooms.groupForAuth,
}));
ROUTES.push(createChannelRoutes({
  store, threadRead: teamMessages.seen,
  personMarkRoom: personRooms.personMarkRoom,
  groupFor: personRooms.groupForAuth,
  cfg,
  userName: userNameFor,
  desktopManaged: DESKTOP_MANAGED,
  routines: () => state.routines,
  broadcast,
  actorKey,
  threadStarters,
  phoneSecretSubmissions,
  sendSequencer,
  roomMemberContexts,
  skillReview,
  groupSpeakers,
  groupTurnOperations,
  lastReply,
  cloudThreadRefusal,
  messageSender,
  usageTriggerFor,
  publicGroupState,
  groupWithThread,
  updateChannel,
  groupIsWorking,
  groupThreadIsWorking,
  readCursor,
  pageSize,
  messagePage,
  resolveReplyTarget,
  runningTurnInstance,
  startGroupTurn, engineSteersImages,
  applyRoomHoldsFromMessage,
  cancelGroupTurnOperations,
  drainQueuedChannelSends,
  clearTurnDigestState,
  closeOpenApprovals,
  revokeInternalCapabilitiesForThread,
  stagedSkillCleanupsForThread,
  rejectDeletedThreadSkillStages,
}));
const taskRoutes = createTaskRoutes({
  store, threadRead: teamMessages.seen,
  cloudHome: Boolean(CLOUD_HOME),
  desktopManaged: DESKTOP_MANAGED,
  hostedWorkspace: HOSTED_WORKSPACE,
  hostedFullAccessRefusal: HOSTED_FULL_ACCESS_REFUSAL,
  hostedModels,
  routines: () => state.routines,
  coordinator,
  handoffs,
  skillReview,
  threadStarters,
  phoneSecretSubmissions,
  titleRegenerations,
  directTurnGenerationByThread,
  actorKey,
  cloudOwnerSession,
  cloudThreadRefusal,
  sharedWorkspaceFullAccessEnabled,
  supportsApprovalMode,
  threadBusy, broadcast,
  publicBot,
  wireBot,
  wireTask,
  pageSize,
  messagePage,
  checkedModelSelection,
  checkedTaskModelSwitch,
  threadTitleGate,
  generateThreadTitle,
  settleDirectFollowup,
  clearTurnDigestState,
  revokeInternalCapabilitiesForThread,
  stagedSkillCleanupsForThread,
  rejectDeletedThreadSkillStages,
}); ROUTES.push(taskRoutes); const leaveTeam = CLOUD_TEAM ? createTeamMemberLeft({ dataDir: DATA_DIR, store, openedBy: (person) => threadStarters.threadsOf(person, 50_000), privateTo: teamHost.privateTo, revokeSessions: (email) => sessions.revokeMember(email), busy: threadBusy, stop: (botId, threadId) => interruptDirectThread(botId, threadId, "The person left the team"), deleteTasks: taskRoutes.deleteTasks, stopBot: (botId) => memberOwnBot.stopWork(botId, "The person left the team"), deleteBot: memberOwnBot.remove, threadsReferencing, deleteAttachment: (name) => deleteAttachment(join(ATTACHMENTS_DIR, name)), eraseBrowsers: eraseAudienceBrowsers, forgetConnections: (person) => { teamConnections.forgetPerson(person); personRooms.reads?.forgetPerson(person); } }) : null;
ROUTES.push(createTeamRoutes({
  store,
  cfg,
  authorName: (auth) => CLOUD_TEAM ? (auth.kind === "session" ? teamHost.memberProfile(auth.session).name || undefined : undefined) : cfg.profile?.name?.trim(),
  routines: () => state.routines,
  orgLibrary: () => state.orgLibrary,
  broadcast,
  publicBot,
  publicGroupState,
  groupWithThread,
  defaultSelection,
  defaultsPresetFor,
  packageImportDeps,
  starterNotes, threadShown,
  ...skillExport(skillsHost),
}));
ROUTES.push(createBrowserSiteRoutes({
  target: (which, threadId) => signedInSitesTarget(which, threadId === null ? "team" : teamHost.browserAudience(threadId)),
  list: (target) => listSignedInSites(target),
  signOut: (target, site) => signOutOfSites(target, site),
}));
ROUTES.push(createBrowserEvidenceRoutes({ evidence: browserEvidence.attach({ onChange: (listener) => store.onChange(listener), threadExists: (id) => Boolean(threadOwner(id)) }), threadExists: (id) => Boolean(threadOwner(id)) }));
ROUTES.push(createLoginRoutes(botLogins.routes((id) => Boolean(store.bot(id)))));
// Independent, server-side calibration of apikey account charges: only the snapshot crosses to the renderer, never the token.
const apikeyUsageCalibration = createApikeyUsageCalibration({ dataDir: DATA_DIR, config: () => cfg });
apikeyUsageCalibration.start();
// Account switches/sign-outs usually arrive through config saves; cfg is re-assigned right after the save, so check next turn.
onConfigSaved(() => { setImmediate(() => { apikeyUsageCalibration.setAccount(); }); });
ROUTES.push(createUsageRoutes({
  dataDir: DATA_DIR, prices: operatorPrices,
  budget: () => spendState(cfg, DATA_DIR),
  currency: () => cfg.billing?.currency ?? "USD",
  recorder: usageTrace, messages: (threadId) => store.messagesFor(threadId), liveBot: (threadId) => {
    const bot = store.botByThread(threadId) ?? store.bot(groupSpeakers.get(threadId)?.botId ?? "");
    return bot ? { botId: bot.id, botName: bot.name, model: bot.modelSelection.model, driverKind: registry.get(bot.modelSelection.instanceId)?.driverKind ?? "" } : null;
  },
  canSee: (auth) => { const visible = visibleTo(viewerFor(auth)); return (threadId) => visible.thread(threadId); },
  apikeyCalibration: apikeyUsageCalibration.snapshot,
}));
ROUTES.push(createThreadModelRoutes({
  bot: (id) => store.bot(id),
  busy: (botId, threadId) => threadBusy(botId, threadId),
  follow: (botId, threadIds) => store.followBotModel(botId, threadIds, (from, to) => hostedModels?.resetTask(from, to) ?? {}),
  mayChangeModel: (auth) => !CLOUD_HOME || cloudOwnerSession(auth),
  reply: (botId) => publicBot(store.bot(botId)!),
}));
ROUTES.push(createUndoRoutes({
  refusal: (auth, threadId, requestId) => cardAnswerRefusal(auth, threadId, requestId, "allow"),
  undo: (auth, res, threadId, requestId) => withDecisionActor(decisionActorFor(auth), () => undoAppliedChange(res, threadId, requestId)),
}));
ROUTES.push(createAntigravityLeftoverRoutes({
  hosted: Boolean(hostedModels),
  isAntigravity: (instanceId) => registry.get(instanceId)?.driverKind === "antigravityAgent",
  find: () => findAntigravityLeftovers(),
  remove: () => removeAntigravityLeftovers(),
}));
ROUTES.push(createAntigravityAccountRoutes({
  instances: () => persistableInstanceConfigs(cfg),
  persist: persistProviderInstance,
  describe: describeInstances,
  exclusive: (work) => {
    if (state.providerConfigBusy) return null;
    state.providerConfigBusy = true;
    return work().finally(() => { state.providerConfigBusy = false; });
  },
}));
const persistAnnouncedMcpServers = (next: Record<string, unknown>) => { persistMcpServers(next); broadcast({ kind: "mcp.changed" }); };
const postiz = createPostiz({ cfg: () => cfg, mcpOAuth, persistMcpServers: persistAnnouncedMcpServers, mcpConfigBusy: mcpConfig.busy, mcpPolicyRefusal, appCatalog: chatAppsMcp, team: teamConnections, loopback: !CLOUD_HOME && !HOSTED_WORKSPACE }); ROUTES.push(createPostizRoutes({ postiz }), createConfigRoutes({
  store, cfg, registry, sessions, browserCleanup, browserLive, browserRuntime, usedBrowserSessions, decider,
  sharedComputers, sharedComputerControl, closeBrowser, browserEngineSwitched,
  hostedModels: Boolean(hostedModels),
  cloudHome: Boolean(CLOUD_HOME),
  lendingEnabled, providerConfigs, localVmIdleMs, localVmIdles, localVmActiveThreads, localVmLifecycleBusy,
  localVmImageBusy: { get: () => state.localVmImageBusy },
  localVmModeChangeBusy: { set: (busy) => { state.localVmModeChangeBusy = busy; } },
  providerConfigBusy: { get: () => state.providerConfigBusy, set: (busy) => { state.providerConfigBusy = busy; } },
  computerProviderConfigTransitions, managedBoatOwners, providerOperationConflict, perBotLocalVmCountForModeChange,
  checkedModelSelection, policyModelRefusal, browserSessionSpec, configStatus,
  configForAccess: (status, auth) => configForAccess(status as ReturnType<typeof configStatus>, auth.scopes.includes("admin"), auth.kind === "session" ? auth.session : null),
  ...(CLOUD_TEAM ? { ownProfile: (auth: RequestAuth, profile: { name?: string; avatarUrl?: string; aboutMe?: string }) => auth.kind === "session" ? (teamHost.saveMemberProfile(auth.session, profile), true) : false } : {}),
  resyncOpenCodeProviderKeys, revokeEngineCapabilities, reloadProviders, broadcast, drainQueuedSends, postiz,
}));
ROUTES.push(createInstanceRoutes({
  store, cfg, registry, sessions, providerAuthSessions,
  hostedModels: Boolean(hostedModels),
  providerConfigBusy: { get: () => state.providerConfigBusy, set: (busy) => { state.providerConfigBusy = busy; } },
  providerInstancesChanging, describeInstances, persistProviderInstance, configStatus, broadcast, testCliBinary,
  cliProbeEnvironment, threadBusy, botForThread, activeGroupTurnForBot, checkInstance: testedAi.check,
  // Switched off while in use: where its bots and defaults go. Every other provider still on is fair game.
  fallbackSelection: async (excludeInstanceId) => defaultSelection(
    null,
    selectableInstances(await registry.describe()).filter((instance) => instance.instanceId !== excludeInstanceId),
  ),
}));
ROUTES.push(createMcpServerRoutes({
  cfg, bot: (id) => store.bot(id), sessions, mcpOAuth, teamConnections,
  cloudHome: CLOUD_HOME,
  fallbackPublicUrl: FALLBACK_PUBLIC_URL,
  mcpServerResponse, savedCustomDomain, appCatalog: chatAppsMcp, config: mcpConfig }));
ROUTES.push(createSetupImportRoutes({ local: DESKTOP_MANAGED && !CLOUD_HOME && !HOSTED_WORKSPACE, cfg, mcpPolicyRefusal, persistMcpServers: persistAnnouncedMcpServers,
  mcpConfigBusy: mcpConfig.busy }));
ROUTES.push(createComputerRoutes({
  store, cfg, sessions, teamComputers, computerControl,
  routines: () => state.routines,
  controlLeaseIdSchema, boatLifecycleBusyBots, computerProviderConfigTransitions, localVmActiveThreads,
  localVmLifecycleBusy, localVmSeen,
  localVmImageBusy: { get: () => state.localVmImageBusy, set: (busy) => { state.localVmImageBusy = busy; } },
  localVmProvisionBusy: { get: () => state.localVmProvisionBusy, set: (busy) => { state.localVmProvisionBusy = busy; } },
  localVmModeChangeBusy: { get: () => state.localVmModeChangeBusy },
  localVmOwnerBusy, localVmIdleMs, localVmLeaseFor, localVmIdleFor, localVmTargetForBot, localVmTargetForStatus,
  localVmPayload, localVmInventoryPayload, existingPerBotLocalVmCount, teamComputersPayload, teamComputerInUse,
  managedBoatOwners, providerTransitionMessage, botHasActiveTurn, botComputerControlKey, botComputerControlSnapshot,
  computerPreviewBot, computerPreviewSurface, claimTeamComputerLifecycle, claimBotComputerLifecycle,
  claimBoatInventoryRequest, claimManagedBoatMutation, claimManagedVpsMutation, cloudComputerUsed: owner => cloudComputerPower.used(owner),
}));
ROUTES.push(createStatusRoutes({
  store, cfg, outboundCounts,
  staticDir: STATIC_DIR,
  sharedWorkspaceFullAccessEnabled, adminActivityRecording, configStatus, broadcast, threadShown,
  browserEngineInstall: { get: () => state.browserEngineInstall, set: (install) => { state.browserEngineInstall = install; } },
  browserEngineInstallError: { set: (error) => { state.browserEngineInstallError = error; } },
}));

ROUTES.push(createUnlockRoutes({ unlock: unlockStore, broadcast: (payload) => broadcast(payload) }));
ROUTES.push(desktopViewer.route);
ROUTES.push(createBrowserViewerRoutes({
  upgrades, viewers: browserLive, dataDir: DATA_DIR, person: (auth) => (auth.kind === "session" ? actorKey(auth) : "local-owner"),
  audience: (auth, threadId) => teamHost.viewerBrowserAudience({ threadId, sees: (id) => visibleTo(viewerFor(auth)).thread(id), person: auth.kind === "session" ? actorKey(auth) : null }),
  browser: async (botId, audience) => {
    const bot = store.bot(botId);
    if (!bot) return { status: 404, error: "no such bot" };
    if (!builtInBrowserEnabled(cfg) || bot.browser === false) return { status: 409, error: "Enable this bot's browser in its profile first." };
    const browser = await browserIntegration(bot.id, bot.browserProfile, undefined, audience);
    return browser ? { botId: bot.id, session: browser.session, spec: browser.spec } : { status: 503, error: "Install the browser first." };
  },
  authorize: async (req, auth) => !HOSTED_WORKSPACE || auth.kind !== "session" ? null
    : state.workspaceAccess ? state.workspaceAccess.authorize(req, auth) : { status: 503, error: "Workspace sign-in is unavailable." },
  current: (botId, session, auth, audience) => {
    const current = store.bot(botId);
    return !!current && current.browser !== false && builtInBrowserEnabled(cfg) && currentBrowserSession(current.id, current.browserProfile, audience) === session
      && (auth.kind !== "session" || (sessions.isLive(auth.session.id) && visibleTo(viewerFor(auth)).bot(botId)));
  },
  restartRefusal: (session) => browserRestartRefusal(browserRuntime.interrupted(session), store.bots.filter((candidate) => candidate.busy
    && browserSessionsOf(candidate.id, candidate.browserProfile).includes(session)).map((candidate) => ({ waitingOnBrowser: computerControl.snapshot(candidate.id).help?.place === "browser" }))),
}));
const internalToolRoutes = createInternalToolRoutes({ engineLimits: { instances: () => registry.instances(), configs: () => instanceConfigs(cfg), status: (instanceId) => registry.knownSnapshot(instanceId), load: (accounts) => loadPlanUsage({ accounts }), audienceOf: (threadId) => teamHost.audienceOf(threadId), guestDriven: cloudGuestDriven, dataDir: DATA_DIR }, helpers: { decider, extractor }, notifications: { bot: (id) => store.bot(id), team: sharedMembership, broadcast }, xResearch: { credential: () => researchCredential(cfg.treg?.key), botEnabled: (botId) => store.bot(botId)?.xResearch !== false, cloudHome: CLOUD_HOME !== null, researchOff: () => researchAvailability.refused() } }); const waitRoutes = createWaitRoutes({ waits: botWaits, cloudHome: Boolean(CLOUD_HOME), sleeps: Boolean(CLOUD_HOME) && CLOUD_TEAM === null }); ROUTES.push(createXConnectorRoutes({ credential: () => researchCredential(cfg.treg?.key), included: () => xCredential(), unavailable: () => xResearchStatus().unavailable === true }));

// Live calls: the client holds the WebRTC audio; the key never leaves the harness, which creates the session.
function liveBotFor(botId: string): LiveBot {
  const bot = store.bot(botId);
  if (!bot) throw new LiveSessionError("That bot no longer exists.", 404);
  return { name: bot.name, title: bot.title, description: bot.description };
}
function liveHistoryFor(threadId: string): LiveHistoryMessage[] {
  return liveHistoryFrom(store.activePath(threadId));
}
/** Experimental (Settings → Experimental): book the tokens an engine never reported. On unless turned off. */
/** A signed-out or removed person's call must not keep reaching the bot or spending the key. */
function liveSignedIn(auth: RequestAuth): boolean {
  return auth.kind !== "session" || sessions.isLive(auth.session.id);
}
/** On the bot's own engine, which already saw the requests, so nothing new reaches OpenAI. */
function liveCallTitle(botId: string, threadId: string, excerpt: string): Promise<string | null> | null {
  const bot = store.projectBotForTask(botId, threadId);
  if (!bot) return null;
  const gate = threadTitleGate(bot);
  return gate.ok ? generateThreadTitle(gate.instance, excerpt, "call") : null;
}
const liveCalls = new LiveCallController({
  store,
  send: async ({ auth, botId, threadId, text, callId }) => {
    if (!liveSignedIn(auth)) throw new LiveCallSignedOutError();
    const receipt = await acceptDirectSend({
      botId, threadId, text,
      sendId: phones.sendIdFor(auth),
      sender: messageSender(auth),
      trigger: usageTriggerFor(auth),
      via: "call",
      callId,
      personPresent: true,
    });
    if ("queued" in receipt) return { kind: "queued", queueId: receipt.queueId };
    return { kind: receipt.steered ? "steered" : "started", messageId: receipt.message.id };
  },
  respond: async (input) => {
    const result = await respondToCard({ ...input, via: "call" });
    if (result.ok) return { ok: true };
    if (result.status === 401) throw new LiveCallSignedOutError();
    return { ok: false, error: result.error };
  },
  queued: isSteeredMessageQueued,
  signedIn: liveSignedIn,
  personKey: (auth) => messageSender(auth)?.id,
  activity: (botId, threadId) => {
    const task = store.taskByThread(botId, threadId);
    if (!task?.busy) return "idle";
    return task.activity === "waiting-on-you" ? "waiting" : "working";
  },
  broadcast: (frame) => broadcast(frame, { adminOnly: true }),
  settings: () => liveCallSettings(cfg),
  azureRefusal: (auth) => azureLiveCallRefusal(auth, { othersOnLoopback: adminActivityRecording() }),
  createSession: ({ key, endpoint, sdp, botId, threadId, voice }) => createLiveSession({ key, endpoint, sdp, voice, bot: liveBotFor(botId), history: liveHistoryFor(threadId), cloudHome: Boolean(CLOUD_HOME) }),
  openSocket: openLiveSocket,
  attachUrl: (sessionId, endpoint) => liveAttachUrl(sessionId, endpoint),
  speakable: (text) => toUtterances(text),
  // One "call" row per call: its id, times and length, never anything said on it.
  recordCall: (input) => {
    const spoken = liveCallSpoken.get(input.threadId);
    liveCallSpoken.delete(input.threadId);
    const row = recordLiveCall({
      chatExists: (botId, threadId) => Boolean(store.taskByThread(botId, threadId)),
      appendMessage: (threadId, message) => store.appendMessage(threadId, message),
    }, { ...input, ...(spoken?.length ? { spoken } : {}) });
    if (row) {
      // A call is billed by the second, not by tokens: the length is what the vendor charged for.
      const callBot = store.bot(input.record.botId);
      const seconds = Math.trunc(input.record.seconds);
      if (callBot && seconds > 0) {
        bookTurnUsage({
          botId: callBot.id, botName: callBot.name, threadId: input.threadId,
          instanceId: "live", driverKind: "live",
          model: cfg.live?.liveModel?.trim() || "gpt-live-1",
          input: 0, output: 0, unit: "second", units: seconds, costUsd: null,
          trigger: turnTriggers.get(input.threadId) ?? { kind: "owner" },
        }, false);
      }
      void titleLiveCall({
        messagesFor: (threadId) => store.messagesFor(threadId),
        patchMessage: (threadId, messageId, patch) => store.patchMessage(threadId, messageId, patch),
        excerpt: callTitleExcerpt,
        title: liveCallTitle,
        scrub: redactSecretsInText,
      }, { threadId: input.threadId, row });
    }
  },
  log: (line) => console.log(line),
});
sessions.onSessionRevoked((sessionId) => liveCalls.sessionRevoked(sessionId));
ROUTES.push(createDataRoutes({
  bot: (id) => store.bot(id),
  engine: dataEngine,
  sheets: dataSheets,
  compileChart, validateVegaLite, renderer: chartRenderer,
  exportRoots: dataExportRoots,
}));
/** 每通国内实时通话说过的话，按 threadId 暂存到通话行落库为止（最多一行，通话结束即消费）。 */
const liveCallSpoken = new Map<string, Array<{ role: "user" | "assistant"; text: string }>>();
/** Hang-up write-back of a finished domestic call's transcript (Seeduplex only; idempotent per callId). */
const writeCallTranscript = createCallTranscriptWriteback({
  appendMessage: (threadId, message) => store.appendMessage(threadId, message),
  scrub: redactSecretsInText,
});

// The audio channel of a China-hosted Live call: the vendor socket is opened here, with the key
// this machine saved, and the page only ever sees PCM frames and captions.
/** After the bridge reports a hard timeout, keep listening this much longer so an answer that still lands can be surfaced as late_completed. */
const LIVE_LATE_ANSWER_GRACE_MS = 180_000;
const domesticLiveCalls = new DomesticLiveCalls({
  log: (line) => console.warn(line),
  // Feedback is on by default. MB_LIVE_FEEDBACK=off turns both the short acknowledgment request and progress events off.
  ...(process.env.MB_LIVE_FEEDBACK?.trim().toLowerCase() === "off" ? { feedback: { ack: false, progress: false } } : {}),
  // Live pointer fast lane (mengbot_computer_action): only the desktop app's own utility process supplies this private
  // parent port, so raw pointer input is never exposed over HTTP; a plain Node server answers "unavailable" and the
  // voice model falls back to mengbot_operate (the original bot-turn path) unchanged.
  fastActions: createLiveFastTool({ transport: createDesktopFastInputTransport({ port: (utilityParentPort as unknown as FastParentPort | undefined) ?? null }) }),
  // The voice hands the work to the bot that owns the chat: its own engine, tools, memory and approvals run a normal
  // turn, and whatever it answers is spoken back into the call.
  delegate: async ({ botId, threadId, objective, timeoutMs, callId, patienceMs, signal, onProgress, tool, gatewayProtocol }) => {
    const auth: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
    const bridgePatienceMs = Math.max(timeoutMs, patienceMs ?? timeoutMs);
    // The bridge returns an honest timeout tool result at bridgePatienceMs; this waiter keeps listening a bounded grace period
    // beyond it, so a terminal answer that still lands in the store reaches the bridge and is shown as late_completed.
    const waitTimeoutMs = bridgePatienceMs + LIVE_LATE_ANSWER_GRACE_MS;
    // Content-free timings for the bot's part of one spoken request: fixed stage names, a random call suffix and numbers only.
    const latency = createLiveLatencyTrace({ tag: `delegate:${callId ? callId.slice(-8) : "call"}`, emit: (line) => console.warn(line) });
    latency.mark("delegate.start", { fields: { timeoutMs, patienceMs: bridgePatienceMs, lateGraceMs: LIVE_LATE_ANSWER_GRACE_MS } });
    // The bridge aborts its signal with reason "user-cancel" when the person interrupts or takes over, and with
    // "call-ended"/"reconnect" when only the waiting should stop. A user cancel asks MengBot's own runtime to interrupt
    // the turn; side effects an external tool already performed cannot be undone. Ending a call leaves the turn running
    // so its result still lands in the chat.
    let interrupted = false;
    const onAbort = () => {
      if (interrupted) return;
      interrupted = true;
      if (signal?.reason !== "user-cancel") return;
      try { void Promise.resolve(interruptDirectThread(botId, threadId, "live call interrupted by user")).catch(() => undefined); } catch { /* runtime may already be busy */ }
    };
    if (signal?.aborted) onAbort(); else signal?.addEventListener("abort", onAbort, { once: true });
    // Action brain (default auto) for fresh Seeduplex / SeedRealtime AV mengbot_operate turns on the MengBot aggregate.
    // It is a per-turn ordinary chat/tool-planning model override: the voice line, bot memory/tools, approvals and
    // takeover stay exactly where they were. Directory unavailable => honest refusal, never a silent different model.
    // Direct-vendor calls, MOSS delegations and explicitly disabled actionBrain keep the bot's own model.
    let modelOverride: ModelSelection | undefined;
    if (tool === MENGBOT_OPERATE_TOOL_NAME && (gatewayProtocol === "seeduplex" || gatewayProtocol === "seed-realtime") && cfg.live?.actionBrain !== "off") {
      latency.mark("delegate.brain_check");
      const decision = actionBrainTurnDecision(cfg, await defaultActionBrainSource().refresh(), { tool, gatewayProtocol, engineReady: (id) => Boolean(registry.get(id)) });
      latency.mark("delegate.brain_decided", { fields: { refused: decision.refusal ? 1 : 0, overridden: decision.modelOverride ? 1 : 0 } });
      if (decision.refusal) throw new LiveDelegateRefusal(decision.refusal);
      modelOverride = decision.modelOverride;
    }
    // Snapshot before sending: a bot reply already marked terminal now belongs to an older turn and must never be
    // mistaken for the answer to a steered follow-up. A still-streaming reply has no turnTerminal yet and stays eligible.
    const terminalBaselineIds = terminalReplyIds(store.messagesFor(threadId));
    const ownerBeforeSend = directRequestOwners.get(threadId)?.messageId;
    const followUp = liveCallFollowUp(cfg.live?.callFollowUp);
    let receipt: Awaited<ReturnType<typeof acceptDirectSend>>;
    try {
      receipt = await acceptDirectSend({
        botId, threadId, text: objective,
        sendId: `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        sender: messageSender(auth),
        trigger: usageTriggerFor(auth),
        via: "call",
        ...(callId ? { callId } : {}),
        personPresent: true,
        // "steer" (the default, also for configs saved before this field existed) folds a message spoken while the bot is
        // busy into its running turn when the engine supports it; acceptDirectSend falls back to queueing when it cannot.
        // Explicit "queue" keeps the old wait-until-after-this-turn behaviour.
        followUp,
        ...(modelOverride ? { modelOverride } : {}),
      });
    } catch (error) {
      if (!modelOverride) throw error;
      const code = (error as { code?: unknown } | null)?.code;
      const detail = error instanceof Error ? error.message.replace(/\s+/g, " ").trim().slice(0, 260) : "";
      throw new LiveDelegateRefusal(code === "action_brain_busy" && detail ? detail : `行动大脑未能开始这次操作${detail ? `：${detail}` : ""}。没有执行操作，也没有改用其他模型。`);
    }
    const steerOwnerId = directRequestOwners.get(threadId)?.messageId ?? ownerBeforeSend;
    const plan = planLiveReceipt(receipt, terminalBaselineIds, steerOwnerId);
    const queuedReceipt = plan.mode === "queued";
    const steeredReceipt = plan.mode === "steered";
    latency.mark("delegate.accepted", { fields: { queued: queuedReceipt, steered: steeredReceipt, steerRequested: followUp === "steer" } });
    // Accepted and queued requests are matched by their own user row id (a queued row appears later carrying queueId).
    // A steered request has no reply of its own: it shares the final reply of the turn it joined, or of a fresh turn if
    // the runtime later requeues that same row. A confirmed steer is no longer treated as unmatched.
    const requestMessageId = plan.requestMessageId;
    const queueId = plan.queueId;
    const waitForSteered = plan.waitForSteered;
    if (waitForSteered) {
      latency.mark("delegate.steered", { since: ["delegate.accepted"], fields: { baselineTerminal: terminalBaselineIds.length, ownerKnown: steerOwnerId !== undefined } });
    }
    latency.mark("delegate.waiting", { since: ["delegate.accepted"] });
    try {
      // Event-driven: the store announces every appended or patched message, so the terminal text answering THIS request
      // (progress notes, other tasks' answers and unsolicited bot messages never count) is picked up in the same tick it
      // lands instead of up to one 500 ms poll later. It also reports coarse progress (queued / thinking / acting) and
      // stops waiting at once when the bridge aborts its signal. See live-answer.ts for the matching rules.
      const answer = await waitForLiveAnswer(store, {
        threadId,
        ...(requestMessageId !== undefined ? { requestMessageId } : {}),
        ...(queueId !== undefined ? { queueId } : {}),
        ...(waitForSteered !== undefined ? { waitForSteered } : {}),
        timeoutMs: waitTimeoutMs,
        ...(signal ? { signal } : {}),
        ...(onProgress ? { onProgress } : {}),
      });
      if (answer) {
        latency.mark("delegate.answer_visible", { since: ["delegate.accepted", "delegate.waiting", "delegate.start"], fields: { chars: answer.length, steered: waitForSteered !== undefined } });
        return answer;
      }
      if (signal?.aborted) {
        latency.mark("delegate.cancelled", { since: ["delegate.accepted", "delegate.waiting"], fields: { userCancel: signal.reason === "user-cancel" } });
        return null;
      }
      latency.mark("delegate.timeout", { since: ["delegate.accepted", "delegate.waiting"], fields: { chars: 0, waitedMs: waitTimeoutMs, steered: waitForSteered !== undefined } });
      return null;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  },
});
ROUTES.push(createLiveDomesticRoutes({
  upgrades,
  config: (botId, threadId, manualVideo) => {
    // Manually starting camera/desktop video mid-call reopens this call's vendor session on the aggregate SeedRealtime
    // relay for this request only. It never persists a choice and never rewrites the user's saved pin or provider.
    const callCfg = liveConfigForManualVideo(cfg, manualVideo);
    const domestic = liveDomesticSettings(callCfg);
    if (!domestic) return null;
    // The voice model speaks as the bot whose call this is, so it is told that bot's name, job and description.
    const bot = botId ? store.bot(botId) : null;
    const role = bot ? cfg.live?.roles?.[bot.id] : undefined;
    // Which voice line the call actually runs on, by wire protocol: the per-track character wins over legacy fields and
    // a voice from the other track is dropped (resolveLiveRole). Both the call start and the tests use this resolver.
    const track = liveVoiceTrackFor(domestic.provider, domestic.gateway?.protocol);
    const effectiveRole = resolveLiveRole(role, track);
    const memory = resolveLiveCallMemory(role?.memory);
    const chatThread = threadId || bot?.threadId || "";
    // Background notes come from the very stores text chat reads (memory.md): the bot's MEMORY.md, the user's profile /
    // team memory and shared notes. Only when includeLongTerm is on and the bot's memory is enabled. Read-only.
    const longTerm = memory.includeLongTerm && bot && bot.memoryEnabled !== false && chatThread
      ? {
          profile: userProfileSystemPrompt(teamHost.profileFor(chatThread, cfg.profile)),
          memory: loadMemory(teamHost.layer(bot.id, chatThread))?.text ?? "",
          teamMemory: teamMemory.systemPrompt(bot.section),
          sharedNotes: teamHost.sharedNotesPrompt(bot.id, chatThread),
        }
      : null;
    // This call's starting context: complete exchanges of this chat's active branch, newest kept by turns/characters,
    // plus the latest applicable compaction summary. A new call always starts from this fresh snapshot; nothing is
    // cleared from the stores, and this call's temporary vendor session is never resumed by the next call.
    const context = assembleCallContext({ path: chatThread ? store.activePath(chatThread) : [], memory: role?.memory, longTerm });
    // SeedRealtime AV is an end-to-end audio+camera model with the same function-calling wire as Seeduplex.
    const av = domestic.gateway?.protocol === "seed-realtime";
    // "Let the bot act for me during this call": per bot, on by default; only an explicit false in the saved map turns it off.
    // SeedRealtime AV declares the same bridge tools and reports their results back via conversation.item.create.
    const allowCallActions = track === "seeduplex" && Boolean(bot) && liveCallActionsAllowed(callCfg.live?.allowCallActions, bot!.id);
    const tools = allowCallActions ? seeduplexBridgeTools(true) : undefined;
    // Warm the action-brain directory when the call starts so the first mengbot_operate turn never waits on a stale cache.
    if (tools && callCfg.live?.actionBrain !== "off") void warmActionBrainDirectory();
    const videoGuidance = av && callCfg.live?.cameraMode === true
      ? seedRealtimeVideoGuidance(manualVideo === "desktop" ? "desktop" : "camera", Boolean(tools))
      : "";
    // The AV wire caps session.create instructions at 8,000 characters; reserve room for the video guidance so it
    // can never be truncated off the end before the model sees it (tools + background notes + guidance all fit).
    const instructionLimit = (av ? DOUBAO_AV_MAX_INSTRUCTIONS_CHARS : SEEDUPLEX_INSTRUCTIONS_MAX) - videoGuidance.length - 16;
    const baseInstructions = track === "seeduplex"
      ? buildCallInstructions({
          protocol: "seeduplex", bot, role: effectiveRole, context, toolsEnabled: Boolean(tools),
          ...(av ? { limit: Math.max(1_000, instructionLimit) } : {}),
        })
      : track === "moss"
        ? buildCallInstructions({ protocol: "moss", bot, role: effectiveRole, context })
        // Other domestic vendors keep the original instructions; only the unified history source applies to them too.
        : domesticLiveInstructions(bot, effectiveRole);
    const instructions = videoGuidance ? `${baseInstructions}\n\n${videoGuidance}` : baseInstructions;
    // Counts only: never the chat text, the memory notes or a greeting.
    console.warn(`[live] call context bot=${bot?.id ?? "-"} track=${track ?? "-"} turns=${context.stats.turns} historyChars=${context.stats.historyChars} droppedTurns=${context.stats.droppedTurns} summary=${context.stats.summaryChars} backgroundChars=${context.stats.backgroundChars} tools=${tools ? 1 : 0}`);
    return {
      provider: domestic.provider,
      // A resolved gateway model always dials the relay the catalogue declared; only a saved vendor-direct
      // provider may fall back to the user-editable endpoint/model.
      endpoint: domestic.endpoint || (domestic.gateway ? "" : cfg.live?.liveEndpoint || ""),
      model: domestic.model || (domestic.gateway ? "" : cfg.live?.liveModel || ""),
      ...(domestic.gateway ? { gateway: domestic.gateway } : {}),
      // Camera frames are declared in session.create for persisted camera mode or this request's manual video source.
      ...(av ? { video: callCfg.live?.cameraMode === true } : {}),
      key: liveCallSettings(callCfg).key,
      voice: effectiveRole.voice?.trim() || callCfg.live?.voice || "",
      instructions,
      history: context.history,
      // Tools are declared only while the bridge is allowed; otherwise the model is told it cannot act for the person.
      ...(tools ? { tools, allowCallActions: true } : {}),
      // Whether the finished call's transcript is written back into this chat (Seeduplex; idempotent per callId).
      rememberCall: memory.rememberCall,
      // It introduces itself by name before the person says anything (unless this bot's role turned that off).
      ...(effectiveRole.greetingEnabled === false ? {} : { greeting: domesticLiveGreeting(bot, effectiveRole) }),
      // The bot does the work; the voice model asks for it and speaks the answer.
      delegation: true,
    };
  },
  accept: (upgrade, config, target) => domesticLiveCalls.accept(upgrade, config, target, (_reason, spoken, meta) => {
    // 通话结束时把那通电话说过的句子留给这条通话消息（recordCall 在结束流程里跑，读这里）。
    if (spoken?.length) liveCallSpoken.set(target.threadId, spoken.slice());
    else liveCallSpoken.delete(target.threadId);
    // Seeduplex 没有后端 turn：rememberCall 开启时，把最终转写写回同一会话（普通 user/bot 文本行，via:"call" + callId），
    // 后续文字聊天和下一次通话都能读到。MOSS 的委托问答早已由正常 turn 落库，这里不重复写。按 callId 幂等。
    if (meta && spoken?.length) {
      try {
        const saved = writeCallTranscript({
          threadId: target.threadId, callId: meta.callId, protocol: meta.protocol,
          rememberCall: config.rememberCall === true, spoken,
        });
        if (saved.written) console.warn(`[live] call transcript written back lines=${saved.written}`);
      } catch (error) {
        console.warn(`[live] call transcript write-back failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }),
}));
// Live model lists for the picture connection: the vendor's own list, asked with the key this machine saved.
ROUTES.push(createModelListRoutes({ config: () => cfg }));
ROUTES.push(createVendorBundleRoutes());
ROUTES.push(createAiModelRoutes({ liveModels: (instanceId) => {
  const instance = registry.get(instanceId);
  return instance ? [instance.models.default, ...instance.models.options.map((model) => model.id)].filter((id) => id.trim() !== "") : undefined;
} }));
// Unified read-only projection of self-configured models (instances + native speech/image/video/live/decider adapters).
ROUTES.push(createSelfModelRoutes({ config: () => cfg, describeInstances }));
// Warm the real aggregate catalogue so the synchronous resolver (Live calls) can answer
// immediately; a slow gateway never blocks boot. A failed boot-time lookup is retried with backoff:
// otherwise a network blip during startup would hide every realtime line behind a static fallback.
function warmGatewayDirectoryWithRetry(warm: () => Promise<unknown>, ready: () => boolean, attempt = 0): void {
  void Promise.resolve().then(warm).then(() => {
    if (ready() || attempt >= 7) return;
    const timer = setTimeout(() => warmGatewayDirectoryWithRetry(warm, ready, attempt + 1), Math.min(3_000 * 2 ** attempt, 15_000));
    timer.unref?.();
  }).catch(() => {});
}
warmGatewayDirectoryWithRetry(warmAiCatalog, () => aiCatalogSnapshot().origin === "aggregate");
warmGatewayDirectoryWithRetry(warmModelDirectory, () => peekModelDirectory().size > 0);
warmGatewayDirectoryWithRetry(warmActionBrainDirectory, () => defaultActionBrainSource().peek().loaded === true);
ROUTES.push(createGatewayAccountRoutes({ config: () => cfg }));
ROUTES.push(createCloudInboxRoutes());
ROUTES.push(createTranscribeRoutes({
  config: () => cfg,
  book: ({ seconds, model, botId, threadId }) => {
    const bot = botId ? store.bot(botId) : null;
    if (!bot || !threadId) return;
    // 转写按秒记账：单价在运营方价目里填了，费用列就会亮；没填就是 unpriced。
    bookTurnUsage({
      botId: bot.id, botName: bot.name, threadId,
      instanceId: "asr", driverKind: "asr",
      model: model || "moss-transcribe-1.0",
      input: 0, output: 0, unit: "second", units: Math.round(seconds), costUsd: null,
      trigger: turnTriggers.get(threadId) ?? { kind: "owner" },
    }, false);
  },
}));
// Local video assembly workbench: real ffmpeg jobs stored under DATA_DIR/video-assembly; ASR reuses the configured transcription resolver.
const videoAssemblyEngine = createVideoAssemblyEngine({
  rootDir: join(DATA_DIR, "video-assembly"),
  resolveAsr: () => resolveTranscription(cfg),
});
ROUTES.push(createVideoAssemblyRoutes({ engine: videoAssemblyEngine }));
// Coding / Video workflow workbench homes: read-only lists of task-workspace artifacts (no database, no writes).
ROUTES.push(createWorkbenchArtifactRoutes({ dataDir: DATA_DIR }));
// DeepSeek 应用 API：联网搜索 / 抓取 / OCR（本机代理，钥匙只有服务端知道）。
ROUTES.push(createDeepSeekToolRoutes({ config: () => cfg }));
// Host-enforced workbench bindings: persisted enable switches and task launch into a real bot/thread.
ROUTES.push(createWorkbenchRoutes({
  registry: workbenchRegistry,
  market: workbenchMarket,
  store: workbenchRuntime.store,
  drafts: workbenchRuntime.drafts,
  prefs: new WorkbenchPrefsStore(DATA_DIR),
  projects: new WorkbenchProjectsStore(DATA_DIR),
  bots: () => store.bots,
  bot: (id) => store.bot(id),
  // Same Team Cloud visibility projection the request gate uses: restricted bots and another person's
  // private conversations are indistinguishable from ids that do not exist.
  visibleFor: (auth) => visibleTo(viewerFor(auth)),
  artifactMessages: (threadId) => store.activeArtifactMessages(threadId),
  engineOf: (bot, task) => {
    // The same projection beginTurn applies: task model selection (for the task that would be reopened),
    // then forced chat takeover / client employee, then the loaded instance that would actually run.
    const base = bot as unknown as BotRecord;
    const projected = projectTurnEngine({ ...base, modelSelection: task?.modelSelection ?? base.modelSelection }, cfg, (id) => registry.get(id));
    return registry.get(projected.modelSelection.instanceId)?.driverKind;
  },
  toolAvailability: (bot) => ({
    "mcp:agents:generate_image": imageChatAvailable(cfg),
    "mcp:agents:generate_video": videoGenerationAvailable(cfg),
    "mcp:agents:send_voice_note": tts.voiceReady(cfg, bot.voice) && bot.voiceNotes !== false,
  }),
  createBoundTask: (botId, binding, title, reuseThreadId) => store.createBoundWorkbenchTask(botId, binding, title, reuseThreadId),
  deleteTask: (botId, threadId) => store.deleteTask(botId, threadId),
}));
ROUTES.push(createLiveRoutes({
  calls: liveCalls,
  // The China-hosted provider the settings page would open a call on, with the key this machine saved.
  domesticConfig: () => {
    const domestic = liveDomesticSettings(cfg);
    if (!domestic) return null;
    return {
      provider: domestic.provider,
      endpoint: domestic.endpoint,
      model: domestic.model,
      ...(domestic.gateway ? { gateway: domestic.gateway } : {}),
      key: liveCallSettings(cfg).key,
      voice: cfg.live?.voice ?? "",
    };
  },
  probeDomestic: (config) => probeDomesticSession(config, { log: (line) => console.warn(line) }),
  resolveTarget: (botId, threadId) => {
    const bot = store.bot(botId);
    if (!bot) return null;
    const target = threadId ?? bot.threadId;
    if (store.botByThread(target)?.id !== bot.id) return null;
    return { botId: bot.id, botName: bot.name, threadId: target };
  },
  settings: () => liveSettingsFor(cfg),
  saveSettings: async (patch) => {
    if (state.providerConfigBusy) throw Object.assign(new Error("Settings are already being updated. Try again in a moment."), { status: 409 });
    saveLiveSettings(cfg, patch);
    Object.assign(cfg, loadConfig());
    broadcast({ kind: "config", ...configStatus() });
    return liveSettingsFor(cfg);
  },
}));

/** The sign-in address list, when set, gates every way a browser can become someone here. Loopback is exempt. */
function signInAddressRefused(req: IncomingMessage, res: ServerResponse): boolean {
  const rules = signInAllowedIps();
  if (rules.length === 0) return false;
  const source = requestSource(req);
  if (signInIpAllowed(source, rules)) return false;
  console.warn(`sign-in refused from ${source}: address is not in the sign-in allow list`);
  json(res, 403, { error: "this address is not allowed to sign in to this server; ask the server's owner to add it" });
  return true;
}

const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
  if (CLOUD_TEAM) holdBodyDeadline(req, res);
  let url: URL;
  try {
    url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  } catch {
    return json(res, 400, { error: "invalid request URL" });
  }
  const path = url.pathname;
  const method = req.method ?? "GET"; state.cloudPower?.arrived(path, req.headers); // a Cloud home's first request after a wake: what woke it
  let m: RegExpMatchArray | null = null;
  let releaseWorkspaceRequest: (() => void) | undefined;
  try {
    if (method === "GET" && path === "/api/health/hosted") {
      res.setHeader("cache-control", "no-store");
      const hosted = hostedWorkspaceConfiguration();
      if (!hosted?.portalMembership || !state.workspaceAccess || !entitled("admin")) {
        return json(res, 503, { error: "Hosted workspace readiness is unavailable." });
      }
      res.setHeader(HOSTED_CONTRACT_HEADER, String(HOSTED_CONTRACT_VERSION));
      if (hostedModels) res.setHeader(HOSTED_MODEL_POLICY_HEADER, "1");
      return json(res, 200, { ok: true, service: "mengbot", membershipAuthority: "portal", workspace: hosted.workspace, ...HOSTED_CONTRACT_METADATA });
    }
    // Hosted workspaces have one sign-in authority: a missing optional layer must never reactivate email/QR credential minting.
    if (HOSTED_WORKSPACE) {
      if (method === "POST" && ["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/email/start", "/api/auth/email/verify", "/api/auth/account/login", "/api/auth/account/reset", "/api/auth/account/register", "/api/auth/device/start", "/api/auth/device/poll"].includes(path)) {
        return json(res, 403, { error: "Sign in through the workspace portal." });
      }
      if (state.workspaceAccess) {
        if (await state.workspaceAccess.handlePublic(req, res, url)) return;
      } else if (path.startsWith("/api/auth/hosted/") || path === "/pair" || (path === "/" && (!isLoopbackHost(req.headers.host) || isProxied(req)))) {
        return json(res, 503, { error: "Workspace sign-in is unavailable." });
      }
    }
    if (method === "POST" && remoteAccessPaths(CLOUD_TEAM !== null).includes(path)) {
      const refusal = managedPolicy.remoteAccessRefusal();
      if (refusal) return json(res, 403, { error: refusal, code: "managed_policy" });
    }
    // Public like the loopback listener it stands in for: the state is the credential, checked once.
    if (path === MCP_OAUTH_CALLBACK_PATH) {
      const answer = method === "GET"
        ? await teamConnections.mcpCallback(req.headers.host, url.search)
        : { status: 400, text: "Invalid sign-in callback. Return to MengBot and try again." };
      res.writeHead(answer.status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" });
      res.end(answer.text);
      return;
    }
    // Two public routes come first; everything else needs the loopback owner or a paired session with the right scope.
    if (method === "GET" && !path.startsWith("/api/") && !path.startsWith("/.well-known/") && (moveFreeze.screen(path) ? (res.writeHead(302, { location: moveFreeze.screen(path)!, "cache-control": "no-store" }).end(), true) : serveStatic(res, path, STATIC_DIR))) return;
    if (method === "GET" && path === "/.well-known/mengbot/environment") {
      return json(res, 200, environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED, emailSignIn: !HOSTED_WORKSPACE && !CLOUD_HOME && emailSignIn.enabled(), passwordSignIn: !HOSTED_WORKSPACE && !CLOUD_HOME && typeof emailSignIn.password === "function", deviceSignIn: !HOSTED_WORKSPACE && !CLOUD_HOME && deviceSignIn.enabled(), sharedComputers: lendingEnabled(), cloudHome: Boolean(CLOUD_HOME), cloudTeam: CLOUD_TEAM !== null, ownHome: ownHome.takesMove() }));
    }
    const domainCheck = /^\/\.well-known\/mengbot\/domain-check\/([a-f0-9]{64})$/.exec(path);
    if (method === "GET" && domainCheck) {
      res.setHeader("cache-control", "no-store");
      const challenge = customDomainVerifier.challenge(domainCheck[1]);
      return json(res, challenge ? 200 : 404, challenge ?? { error: "No active domain check." });
    }
    // Never on a Cloud home: it is personal, and the owner's devices sign in through the Admin.
    if (CLOUD_HOME && method === "POST" && (path === "/api/auth/email/start" || path === "/api/auth/email/verify")) {
      return json(res, 403, { error: CLOUD_PERSONAL_REFUSAL, code: "cloud_personal" });
    }
    if (method === "POST" && (path === "/api/auth/email/start" || path === "/api/auth/email/verify")) {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the sign-in request as JSON (content-type: application/json)" });
      }
      if (signInAddressRefused(req, res)) return;
      if (!emailSignIn.enabled()) return json(res, 404, { error: "email sign-in is not set up on this server; use a pairing code" });
      const source = requestSource(req);
      const allowed = sessions.attemptAllowed(source);
      if (!allowed.ok) return json(res, 429, { error: `too many failed sign-in attempts from your address; try again in ${Math.ceil(allowed.retryAfterMs / 1000)}s` });
      const body = await readBody(req);
      const email = typeof body?.email === "string" ? body.email : "";
      if (path === "/api/auth/email/start") {
        const started = await emailSignIn.start(email);
        if (!started.ok) {
          if (started.status === 403) sessions.noteFailure(source);
          return json(res, started.status, { error: started.error });
        }
        return json(res, 200, { ok: true });
      }
      const code = typeof body?.code === "string" ? body.code : "";
      const label = typeof body?.label === "string" ? body.label : "";
      const verified = await emailSignIn.verify(email, code);
      if (!verified.ok) {
        if (verified.status === 401 || verified.status === 403) sessions.noteFailure(source);
        console.warn(`email sign-in refused from ${source}: ${verified.error}`);
        return json(res, verified.status, { error: verified.error });
      }
      sessions.clearFailures(source);
      const issued = sessions.issue({ label: label.trim() || labelFromUserAgent(req.headers["user-agent"]), scopes: verified.scopes, userId: verified.userId, email: verified.email, name: verified.name, avatarUrl: verified.avatarUrl, plan: verified.plan });
      const environment = environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED, emailSignIn: true, passwordSignIn: typeof emailSignIn.password === "function", deviceSignIn: deviceSignIn.enabled(), sharedComputers: lendingEnabled() });
      const secure = requestOrigin(req)?.startsWith("https://") === true;
      res.setHeader("set-cookie", serializeSessionCookie(SESSION_COOKIE, issued.token, { secure, maxAgeSeconds: cookieMaxAgeSeconds(issued.session) }));
      return json(res, 200, { session: issued.session, environment });
    }
    if (method === "POST" && path === "/api/auth/device/start") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the sign-in request as JSON (content-type: application/json)" });
      }
      if (signInAddressRefused(req, res)) return;
      if (!deviceSignIn.enabled()) return json(res, 404, { error: "client sign-in is not set up on this server" });
      const started = await deviceSignIn.start();
      if (!started.ok) return json(res, started.status, { error: started.error });
      return json(res, 200, { id: started.id, userCode: started.userCode, verificationUri: started.verificationUri, interval: started.interval, expiresAt: started.expiresAt });
    }
    if (method === "POST" && path === "/api/auth/device/poll") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the sign-in request as JSON (content-type: application/json)" });
      }
      if (signInAddressRefused(req, res)) return;
      if (!deviceSignIn.enabled()) return json(res, 404, { error: "client sign-in is not set up on this server" });
      const body = await readBody(req);
      const id = typeof body?.id === "string" ? body.id : "";
      const polled = await deviceSignIn.poll(id);
      if (polled.ok === false && "pending" in polled) return json(res, 202, { pending: true });
      if (polled.ok === false) return json(res, polled.status, { error: polled.error });
      const issued = sessions.issue({ label: labelFromUserAgent(req.headers["user-agent"]), scopes: polled.scopes, userId: polled.userId, email: polled.email, name: polled.name, avatarUrl: polled.avatarUrl });
      const environment = environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED, emailSignIn: true, passwordSignIn: typeof emailSignIn.password === "function", deviceSignIn: true, sharedComputers: lendingEnabled() });
      const secure = requestOrigin(req)?.startsWith("https://") === true;
      res.setHeader("set-cookie", serializeSessionCookie(SESSION_COOKIE, issued.token, { secure, maxAgeSeconds: cookieMaxAgeSeconds(issued.session) }));
      return json(res, 200, { session: issued.session, environment });
    }
    if (method === "POST" && path === "/api/auth/account/register") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the registration as JSON (content-type: application/json)" });
      }
      if (signInAddressRefused(req, res)) return;
      if (typeof emailSignIn.register !== "function") return json(res, 404, { error: "registration is not set up on this server" });
      const source = requestSource(req);
      const allowed = sessions.attemptAllowed(source);
      if (!allowed.ok) return json(res, 429, { error: `too many failed attempts from your address; try again in ${Math.ceil(allowed.retryAfterMs / 1000)}s` });
      const body = await readBody(req);
      const email = typeof body?.email === "string" ? body.email : "";
      const code = typeof body?.code === "string" ? body.code : "";
      const password = typeof body?.password === "string" ? body.password : "";
      const name = typeof body?.name === "string" ? body.name : "";
      const registered = await emailSignIn.register(email, code, password, name);
      if (!registered.ok) {
        if ([400, 401, 403, 409].includes(registered.status)) sessions.noteFailure(source);
        return json(res, registered.status, { error: registered.error });
      }
      sessions.clearFailures(source);
      const issued = sessions.issue({ label: labelFromUserAgent(req.headers["user-agent"]), scopes: registered.scopes, userId: registered.userId, email: registered.email, name: registered.name, avatarUrl: registered.avatarUrl, plan: registered.plan });
      const environment = environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED, emailSignIn: true, passwordSignIn: typeof emailSignIn.password === "function", deviceSignIn: deviceSignIn.enabled(), sharedComputers: lendingEnabled() });
      const secure = requestOrigin(req)?.startsWith("https://") === true;
      res.setHeader("set-cookie", serializeSessionCookie(SESSION_COOKIE, issued.token, { secure, maxAgeSeconds: cookieMaxAgeSeconds(issued.session) }));
      return json(res, 200, { session: issued.session, environment });
    }
    if (method === "POST" && path === "/api/auth/account/reset") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the reset request as JSON (content-type: application/json)" });
      }
      if (signInAddressRefused(req, res)) return;
      if (typeof emailSignIn.reset !== "function") return json(res, 404, { error: "password reset is not set up on this server" });
      const source = requestSource(req);
      const allowed = sessions.attemptAllowed(source);
      if (!allowed.ok) return json(res, 429, { error: `too many failed attempts from your address; try again in ${Math.ceil(allowed.retryAfterMs / 1000)}s` });
      const body = await readBody(req);
      const email = typeof body?.email === "string" ? body.email : "";
      const code = typeof body?.code === "string" ? body.code : "";
      const password = typeof body?.password === "string" ? body.password : "";
      const reset = await emailSignIn.reset(email, code, password);
      if (!reset.ok) {
        if (reset.status === 400 || reset.status === 404) sessions.noteFailure(source);
        return json(res, reset.status, { error: reset.error });
      }
      sessions.clearFailures(source);
      return json(res, 200, { ok: true });
    }
    if (method === "POST" && path === "/api/auth/account/login") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the sign-in request as JSON (content-type: application/json)" });
      }
      if (signInAddressRefused(req, res)) return;
      if (typeof emailSignIn.password !== "function") return json(res, 404, { error: "account password sign-in is not set up on this server" });
      const source = requestSource(req);
      const allowed = sessions.attemptAllowed(source);
      if (!allowed.ok) return json(res, 429, { error: `too many failed sign-in attempts from your address; try again in ${Math.ceil(allowed.retryAfterMs / 1000)}s` });
      const body = await readBody(req);
      const email = typeof body?.email === "string" ? body.email : "";
      const password = typeof body?.password === "string" ? body.password : "";
      const label = typeof body?.label === "string" ? body.label : "";
      const verified = await emailSignIn.password(email, password);
      if (!verified.ok) {
        if (verified.status === 401 || verified.status === 403) sessions.noteFailure(source);
        return json(res, verified.status, { error: verified.error });
      }
      sessions.clearFailures(source);
      const issued = sessions.issue({ label: label.trim() || labelFromUserAgent(req.headers["user-agent"]), scopes: verified.scopes, userId: verified.userId, email: verified.email, name: verified.name, avatarUrl: verified.avatarUrl, plan: verified.plan });
      const environment = environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED, emailSignIn: true, passwordSignIn: true, sharedComputers: lendingEnabled() });
      const secure = requestOrigin(req)?.startsWith("https://") === true;
      res.setHeader("set-cookie", serializeSessionCookie(SESSION_COOKIE, issued.token, { secure, maxAgeSeconds: cookieMaxAgeSeconds(issued.session) }));
      return json(res, 200, { session: issued.session, environment });
    }
    if ((cloudSigned && await cloudSigned({ req, res, url, path, method })) || chatApps.serveFile(req, res, path, method)) return;
    if (method === "POST" && path === "/api/auth/pair") {
      // JSON only: a cross-site HTML form cannot send this content type without a preflight, so no unused code is planted as a session.
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the pairing code as JSON (content-type: application/json)" });
      }
      const body = await readBody(req);
      const code = typeof body?.code === "string" ? body.code : "";
      const wantsCookie = body?.cookie === true;
      const label = typeof body?.label === "string" ? body.label : "";
      const attemptId = typeof body?.attemptId === "string" ? body.attemptId : undefined;
      // A browser sign-in redeems only a window opened for one, and only into this browser's cookie.
      const browser = body?.browser === true;
      if (browser && body?.preview === true) {
        // Shown before the person continues; redeems nothing.
        const preview = sessions.previewBrowserSignIn(code);
        return preview ? json(res, 200, preview) : json(res, 401, { error: "this sign-in link has expired or was already used" });
      }
      if (browser && !wantsCookie) return json(res, 400, { error: "a browser sign-in sets this browser's cookie; send cookie: true" });
      const result = sessions.exchange({ code, label, attemptId, browser, source: requestSource(req), fallbackLabel: labelFromUserAgent(req.headers["user-agent"]) });
      if (!result.ok) {
        console.warn(`pairing refused from ${requestSource(req)}: ${result.error}`);
        return json(res, result.status, { error: result.error });
      }
      if (CLOUD_TEAM) teamHost.met(result.session);
      const environment = environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED, emailSignIn: !CLOUD_HOME && emailSignIn.enabled(), passwordSignIn: !CLOUD_HOME && typeof emailSignIn.password === "function", deviceSignIn: !CLOUD_HOME && deviceSignIn.enabled(), sharedComputers: lendingEnabled(), cloudHome: Boolean(CLOUD_HOME), cloudTeam: CLOUD_TEAM !== null, ownHome: ownHome.takesMove() });
      if (wantsCookie) {
        const previous = browser ? sessions.authenticate(parseCookies(req.headers.cookie).get(SESSION_COOKIE)) : null;
        if (previous && previous.id !== result.session.id) sessions.revoke(previous.id);
        const secure = requestOrigin(req)?.startsWith("https://") === true;
        res.setHeader("set-cookie", serializeSessionCookie(SESSION_COOKIE, result.token, { secure, maxAgeSeconds: cookieMaxAgeSeconds(result.session) }));
        return json(res, 200, { session: result.session, environment });
      }
      return json(res, 200, { token: result.token, session: result.session, environment });
    }
    // The companion apps' pairing route: same window, lockout and single-use exchange as /api/auth/pair; redeeming the credential IS the sign-in.
    if (method === "POST" && path === "/api/pair") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        return json(res, 415, { error: "send the pairing credential as JSON (content-type: application/json)" });
      }
      const body = await readBody(req);
      const credential = typeof body?.credential === "string" ? body.credential : typeof body?.code === "string" ? body.code : "";
      const label = typeof body?.deviceName === "string" ? body.deviceName : "";
      const attemptId = typeof body?.pairRequestId === "string" ? body.pairRequestId : undefined;
      const paired = sessions.exchange({ code: credential, label, attemptId, source: requestSource(req), fallbackLabel: labelFromUserAgent(req.headers["user-agent"]) });
      if (!paired.ok) {
        console.warn(`pairing refused from ${requestSource(req)}: ${paired.error}`);
        return json(res, paired.status, { error: paired.error });
      }
      // The shape the companion apps decode: token, device and serverName are required.
      return json(res, 200, {
        token: paired.token,
        device: {
          id: paired.session.id,
          name: paired.session.label,
          createdAt: paired.session.createdAt,
          lastSeenAt: paired.session.lastSeenAt,
        },
        serverName: cfg.computerName || environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED }).label,
      });
    }
    const gate = resolveRequestAuth(req, {
      sessions,
      cookieName: SESSION_COOKIE,
      streamPath: "/api/events",
      url,
      loopbackMutationToken: state.desktopMutationToken,
      companionMutationToken: state.companionMutationToken,
      features: { sharedComputers: lendingEnabled() },
      loopbackTrust: LOOPBACK.trust,
      cliOwnerToken: state.cliOwnerToken, relayToken: SERVICE_RELAY_TOKEN, trustLocalBrowser: LOOPBACK.localBrowsers, ...(CLOUD_TEAM ? { restricted: moveInRefusal } : {}), scopeRefusal: (m, p) => liveScopeRefusal(cfg, m, p),
    });
    // The session term slides on use, so re-issue the cookie on every cookie request; handlers that clear it later overwrite this header.
    if (gate.auth?.kind === "session" && gate.auth.via === "cookie") {
      const presented = parseCookies(req.headers.cookie).get(SESSION_COOKIE);
      if (presented) {
        const secure = HOSTED_WORKSPACE || requestOrigin(req)?.startsWith("https://") === true;
        res.setHeader("set-cookie", serializeSessionCookie(SESSION_COOKIE, presented, { secure, maxAgeSeconds: cookieMaxAgeSeconds(gate.auth.session) }));
      }
    }
    // Public reachability probe: a stranger learns only the app name; pid and the static flag stay behind the gate.
    if (method === "GET" && path === "/api/health" && !gate.auth) {
      return json(res, 200, { app: "mengbot" });
    }
    // Public: the sign-in page needs the deployment's name and icon, and it holds nothing secret.
    if (method === "GET" && path === "/api/brand" && !gate.auth) {
      return json(res, 200, loadBrand());
    }
    // Public: an <img> for a market icon carries no session, and the route only answers with a cached public image.
    if (method === "GET" && path === "/api/market/icon" && !gate.auth) {
      await marketIconRoute({ req, res, url, path, method, auth: { kind: "loopback", scopes: ["client"] }, json, readBody });
      if (res.writableEnded) return;
    }
    if (!gate.auth) return json(res, gate.status, { error: gate.error });
    if (state.cloudPower && gate.auth.kind === "session") state.cloudPower.request(path, req.headers, res); // someone using a Cloud home keeps it awake
    const auth = gate.auth;
    if (HOSTED_WORKSPACE && auth.kind === "session") {
      const failure = state.workspaceAccess
        ? await state.workspaceAccess.authorize(req, auth)
        : { status: 503, error: "Workspace sign-in is unavailable." };
      if (failure) return json(res, failure.status, { error: failure.error });
    }
    // A member reaches a restricted bot, its threads, rooms, routines and files exactly as an id that does not exist.
    const viewer = viewerFor(auth), visible = visibleTo(viewer);
    const subject = visible.everything ? null : pathSubject(path);
    const hidden = subject && !subjectVisible(subject, visible) ? notFoundFor(subject) : hiddenThreadRefusal(req, path, url.searchParams, visible, (botId) => store.bot(botId)?.threadId);
    if (hidden) return json(res, 404, { error: hidden }); const refused = botAccess.accessRefusal(req, auth, method, path, visible); if (refused) return json(res, 403, { error: refused });
    // Every bot a member is sent (on a Team Cloud an admin's too) comes narrowed to what they may see once the request is done (memberBot).
    if (viewer.kind === "member" || visible.filtersThreads) onJsonBody(res, (body) => memberBody(body, visibleTo(viewer)));
    beginAdminAudit(req, res, method, path, auth);

    if (method === "POST" && path === "/api/workspace-backup/restore" && teamComputers.list().some(computer => computer.section !== null)) {
      return json(res, 409, { error: "Unassign team computers before restoring a workspace; restored team names must not gain access to existing desktops" });
    }
    if (await workspaceBackupRoutes(req, res, path, auth)) return;
    if (cloudMoveRoutes(res, path)) return;
    // Count requests until their handler returns, not until the browser disconnects: a cancelled upload can still write.
    if (path.startsWith("/api/") && path !== "/api/events" && path !== "/api/health" && path !== "/api/sync/changes" && !isLongPollPath(path) && !isWorkspaceBackupSessionControl(method, path)) {
      releaseWorkspaceRequest = workspaceMaintenance.request();
    }

    // Route modules are tried here, behind the gate; do not add route `if`s below.
    if (await dispatchRoutes(ROUTES, { req, res, url, path, method, auth, json, readBody })) return;

    if (method === "GET" && path === "/api/auth/session") {
      return json(
        res,
        200,
        auth.kind === "loopback"
          ? { kind: "loopback", scopes: auth.scopes, environmentId: ENVIRONMENT_ID, ...(auth.trust ? { trust: auth.trust } : {}) }
          : {
              kind: "session",
              id: auth.session.id,
              label: auth.session.label,
              scopes: auth.scopes,
              expiresAt: auth.session.expiresAt,
              via: auth.via,
              environmentId: ENVIRONMENT_ID,
              ...(auth.session.email ? { email: auth.session.email } : {}),
              ...(auth.session.name ? { name: auth.session.name } : {}),
              ...(auth.session.avatarUrl ? { avatarUrl: auth.session.avatarUrl } : {}),
              ...(auth.session.plan ? { plan: auth.session.plan } : {}),
              ...(auth.session.owner ? { owner: auth.session.owner } : {}),
              ...(HOSTED_WORKSPACE ? { hosted: true } : {}),
              ...(CLOUD_HOME ? { cloudHome: true } : {}), ...(ownHome.owner(auth) ? { own: true } : {}), ...(teamHost.sessionInfo(auth.session) ? { team: teamHost.sessionInfo(auth.session), openedThreads: threadStarters.threadsOf(actorKey(auth), 2_000) } : {}),
              ...(CLOUD_PERSONAL && !cloudOwnerSession(auth) ? { cloudGuest: true, openedThreads: threadStarters.threadsOf(actorKey(auth), 2_000) } : {}),
              ...(reactorFor(auth).by !== "user" ? { reactor: reactorFor(auth).by } : {}),
            },
      );
    }
    if (method === "POST" && path === "/api/auth/stream-ticket") {
      if (auth.kind === "loopback") return json(res, 200, { ticket: null, reason: "loopback needs no ticket" });
      return json(res, 200, sessions.issueStreamTicket(auth.session.id));
    }
    if (method === "POST" && path === "/api/auth/logout") {
      if (auth.kind === "session") sessions.revoke(auth.session.id);
      res.setHeader("set-cookie", clearSessionCookie(SESSION_COOKIE));
      return json(res, 200, { ok: true });
    }
    if (method === "POST" && path === "/api/auth/pairing") {
      const body = await readBody(req);
      // A session revoked while a slow client sends the body must not mint a replacement session.
      if (auth.kind === "session" && !sessions.isLive(auth.session.id)) {
        return json(res, 401, { error: "Your session ended. Sign in again before creating a pairing code." });
      }
      const requested: unknown = body?.scopes;
      const scopes = Array.isArray(requested) ? requested.filter((v): v is Scope => v === "admin" || v === "client") : undefined;
      let opened: ReturnType<typeof sessions.openPairing>;
      try {
        opened = sessions.openPairing({ label: typeof body?.label === "string" ? body.label : undefined, scopes });
      } catch (error) {
        if ((error as { code?: unknown }).code === "cloud_personal") return json(res, 403, { error: (error as Error).message, code: "cloud_personal" });
        throw error;
      }
      const origin = requestOrigin(req);
      const base = publicUrl() ?? (auth.kind === "session" && origin ? origin : null);
      const code = formatPairingCode(opened.code);
      // `inviteUrl` is the custom scheme the native companion scanners accept; they cannot take a typed code.
      const serverName = cfg.computerName || environmentDescriptor({ environmentId: ENVIRONMENT_ID, ...TEAM_LABEL, desktopManaged: DESKTOP_MANAGED }).label;
      const invite = base ? phonePairingLink({ address: base, token: opened.credential, name: serverName }) : null;
      return json(res, 200, {
        id: opened.id,
        code,
        credential: opened.credential,
        expiresAt: opened.expiresAt,
        url: base ? `${base}/pair#code=${code}` : null,
        inviteUrl: invite,
        serverName,
        hint: base
          ? null
          : "this server has no public address to put in a link: set MB_PUBLIC_URL, or open /pair on the address you use and type the code",
      });
    }
    if (method === "GET" && path === "/api/auth/pairing") return json(res, 200, { pairings: sessions.openPairings(), publicUrl: publicUrl() });
    // Admin-only by request-auth's default deny; only future pairing links change.
    if (path === "/api/settings/custom-domain") {
      res.setHeader("cache-control", "no-store");
      if (method === "GET") return json(res, 200, customDomainStatus());
      if (method === "POST" || method === "DELETE") {
        if (DESKTOP_MANAGED) return json(res, 409, { error: "Custom domains are configured on a self-hosted MengBot server, not the desktop companion." });
        if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
          return json(res, 415, { error: "content-type must be application/json" });
        }
        if (method === "DELETE") {
          saveConfig({ customDomain: "" });
          cfg.customDomain = "";
          state.customDomainRevision++;
          return json(res, 200, customDomainStatus());
        }
        const body = await readBody(req, 4096);
        if (typeof body?.domain !== "string") return json(res, 400, { error: "Enter your domain name." });
        const revision = state.customDomainRevision;
        const verified = await customDomainVerifier.verify(body.domain);
        if (auth.kind === "session" && !sessions.isLive(auth.session.id)) {
          return json(res, 401, { error: "Your session ended. Sign in again before connecting a domain." });
        }
        if (revision !== state.customDomainRevision) return json(res, 409, { error: "Domain settings changed during verification. Try again." });
        saveConfig({ customDomain: verified.origin });
        cfg.customDomain = verified.origin;
        state.customDomainRevision++;
        return json(res, 200, customDomainStatus());
      }
    }
    m = path.match(/^\/api\/auth\/pairing\/([\w-]+)$/);
    if (m && method === "DELETE") {
      const cancelled = sessions.cancelPairing(m[1]);
      return json(res, cancelled ? 200 : 404, cancelled ? { ok: true } : { error: "no such pairing code" });
    }
    // Grants nothing by itself: it only keeps local bot turns and a remote screen action from using the screen at once.
    if (method === "POST" && path === "/api/desktop/shared-computer-control" && (sharedComputersEnabled(cfg) || DESKTOP_MANAGED)) {
      if (auth.kind !== "loopback") return json(res, 403, { error: "Local desktop only" });
      const body = await readBody(req, 1024);
      if (!sharedComputersEnabled(cfg) && !DESKTOP_MANAGED) return json(res, 404, { error: `no route: ${method} ${path}` });
      if (!z.string().uuid().safeParse(body?.id).success || !["acquire", "release", "renew"].includes(body?.action)) return json(res, 400, { error: "Invalid computer lease" });
      if (body.action === "release") sharedComputerControl.release(body.id);
      else if (body.action === "renew") sharedComputerControl.renew(body.id);
      else {
        const refusal = managedPolicy.computerRefusal("thisComputer");
        if (refusal) return json(res, 403, { error: refusal, code: "managed_policy" });
        const busy = sharedComputerControl.acquire(body.id); if (busy) return json(res, 409, { error: busy, code: "bot" });
      }
      return json(res, 200, { ok: true });
    }
    if (method === "GET" && path === "/api/auth/sessions") {
      return json(res, 200, { sessions: sessions.list(), current: auth.kind === "session" ? auth.session.id : null });
    }
    m = path.match(/^\/api\/auth\/sessions\/([\w-]+)$/);
    if (m && method === "DELETE") {
      const revoked = sessions.revoke(m[1]);
      if (auth.kind === "session" && auth.session.id === m[1]) res.setHeader("set-cookie", clearSessionCookie(SESSION_COOKIE));
      return json(res, revoked ? 200 : 404, revoked ? { ok: true } : { error: "no such session" });
    }
    // Test-only routes exist only when the launcher sets a high-entropy test key, which production builds never set.
    if (method === "POST" && path === "/api/testing/org-library") {
      const expected = Buffer.from(process.env.MB_TEST_ORG_LIBRARY_KEY ?? "");
      const header = req.headers["x-mengbot-test-org-library"];
      const actual = Buffer.from(Array.isArray(header) ? "" : String(header ?? ""));
      if (expected.length < 32 || actual.length !== expected.length || !timingSafeEqual(actual, expected) || !state.orgLibrary) {
        return json(res, 404, { error: "not found" });
      }
      const body = await readBody(req);
      const applied = state.orgLibrary.applyRelay(body?.library ?? null);
      await state.orgLibrary.settled();
      return json(res, applied.ok ? 200 : 400, { ...applied, report: state.orgLibrary.lastReport() });
    }
    if (method === "POST" && path === "/api/testing/internal-capability") {
      const expected = process.env.MB_TEST_INTERNAL_CAPABILITY_KEY ?? "";
      const actual = Array.isArray(req.headers["x-mengbot-test-capability"])
        ? ""
        : String(req.headers["x-mengbot-test-capability"] ?? "");
      const expectedBytes = Buffer.from(expected);
      const actualBytes = Buffer.from(actual);
      if (
        !expected ||
        actualBytes.length !== expectedBytes.length ||
        !timingSafeEqual(actualBytes, expectedBytes)
      ) return json(res, 404, { error: "not found" });
      const parsed = z.object({
        botId: z.string().regex(/^[\w-]{1,128}$/),
        threadId: z.string().regex(/^[\w-]{1,128}$/),
        kind: z.enum(["agents", "connectors", "computer", "data", "highlevel", "email", "device"]).default("agents"),
        depth: z.number().int().min(0).max(MAX_COMMS_DEPTH).default(0),
        skillAuthoring: z.boolean().default(false),
        deliversSavedFiles: z.boolean().default(false),
      }).strict().safeParse(await readBody(req));
      if (!parsed.success || !store.bot(parsed.data.botId)) {
        return json(res, 400, { error: "invalid test capability" });
      }
      const live = activeInternalGenerationByThread.get(parsed.data.threadId);
      const liveRoot = live ? coordinator.node(live) : undefined;
      const generation = liveRoot && !ENDED.has(liveRoot.status) && !standInRoots.has(live!) ? live! : beginInternalCapabilityGeneration(parsed.data.threadId);
      if (generation !== live) {
        standInRoots.add(generation);
        const minted = store.bot(parsed.data.botId)!;
        const threadId = parsed.data.threadId;
        const owner = connectorThread(minted.id, threadId);
        const latestUser = [...store.activePath(threadId)].reverse().find((message) => message.role === "user" && message.kind === "text" && message.text);
        const opener = handoffOpener({ botId: minted.id, threadId }, threadId);
        coordinator.beginTurn({
          id: generation, address: { botId: minted.id, threadId, ...(owner?.group ? { groupId: owner.group.id } : {}) }, brief: latestUser?.text ?? "",
          level: owner?.group ? delegatedLevel.roomTurn(minted, threadId, undefined) : approvalModeForTurn(store.projectBotForTask(minted.id, threadId) ?? minted, false, threadId),
          ...(opener ? { opener } : {}), origin: requestWorkOrigin({ line: latestUser }),
        });
      }
      const { deliversSavedFiles, ...grants } = parsed.data;
      const token = mintInternalCapability({
        ...grants,
        ...(deliversSavedFiles ? { deliversSavedFiles } : {}),
        generation,
        createdBots: 0,
        openedThreads: 0,
      });
      return json(res, 201, { token });
    }
    if (path.startsWith("/api/internal/")) {
      const internalCapability = authorizedInternalCapability(req.headers.authorization);
      if (!internalCapability) {
        return json(res, 401, { error: "unauthorized" });
      }
      const internalSender = store.bot(internalCapability.botId);
      if (!internalSender) {
        return json(res, 401, { error: "unauthorized" });
      }
      if (internalCapability.generation === EXTERNAL_RUNTIME_GENERATION && !externalRuntimeMayCall(method, path)) {
        return json(res, 403, { error: "an external runtime can only list its peers, hand them work with coordinate_bots and read assignment_status" });
      }
      if (proactive.fence.refusesRoute(internalSender, internalCapability.threadId, method, path)) return json(res, 403, { error: READ_AND_DRAFT_REFUSAL }); if (botApiThread(internalCapability.threadId) && botApiRouteRefused(method, path)) return json(res, 403, { error: BOT_API_REFUSAL });
      if (cloudGuestDriven(internalCapability.threadId) && outsideRouteRefused(method, path)) return json(res, 403, { error: OUTSIDE_REFUSAL });
      const requiredCapabilityKind = path === "/api/internal/hook"
        ? "hooks"
        : path === "/api/internal/browser/mcp"
        ? "browser"
        : path === DATA_INTERNAL_MCP_PATH
        ? "data"
        : path === HIGHLEVEL_INTERNAL_MCP_PATH
        ? "highlevel" : path === EMAIL_INTERNAL_MCP_PATH ? "email"
        : path === PHONE_INTERNAL_MCP_PATH
        ? "device"
        : path === "/api/internal/phone/claim"
        ? "phone"
        : path.startsWith("/api/internal/connectors/")
        ? "connectors"
        : path === "/api/internal/computer-control" || path === "/api/internal/computer/mcp" || path === COMPUTER_JOURNAL_PATH
          ? "computer"
          : "agents";
      if (internalCapability.kind !== requiredCapabilityKind) {
        return json(res, 403, { error: "this internal capability cannot access that service" });
      }
      if (requiredCapabilityKind !== "agents" && requiredCapabilityKind !== "hooks") usageTrace.timeServed(req, res, internalCapability.threadId);
      // The opaque bearer is the authority: refuse disagreeing sender ids, so a Full bot cannot reuse its token to impersonate a peer.
      for (const key of ["self", "fromBotId", "botId"] as const) {
        const claimed = url.searchParams.get(key);
        if (claimed !== null && claimed !== internalSender.id) {
          return json(res, 403, { error: "the internal capability belongs to a different bot" });
        }
      }
      const claimedThread = url.searchParams.get("fromThreadId");
      if (claimedThread !== null && claimedThread !== internalCapability.threadId) {
        return json(res, 403, { error: "the internal capability belongs to a different conversation" });
      }
      const readInternalBody = async () => {
        const body = await readBody(req);
        // Authorization at header time is not a lease: if the owning turn settled meanwhile, die before any side effect.
        if (!internalCapabilityIsActive(internalCapability)) {
          throw Object.assign(new Error("the internal turn capability has expired"), { status: 401 });
        }
        if (body && typeof body === "object" && !Array.isArray(body)) {
          for (const key of ["fromBotId", "botId"] as const) {
            if (body[key] !== undefined && String(body[key]) !== internalSender.id) {
              throw Object.assign(new Error("the internal capability belongs to a different bot"), { status: 403 });
            }
          }
          for (const key of ["fromThreadId", "threadId"] as const) {
            if (body[key] !== undefined && String(body[key]) !== internalCapability.threadId) {
              throw Object.assign(new Error("the internal capability belongs to a different conversation"), { status: 403 });
            }
          }
        }
        return body;
      };
      const requireActiveInternalCapability = () => {
        if (!internalCapabilityIsActive(internalCapability)) {
          throw Object.assign(new Error("the internal turn capability has expired"), { status: 401 });
        }
      };
      const botFolders = async () => ({ roots: messageFileRootsForThread(internalSender.id, internalCapability.threadId).filter((root) => root !== ATTACHMENTS_DIR), vmWorkspace: (await attachmentVmForTurn(internalCapability))?.workspaceDir ?? null }); if (await internalToolRoutes({ method, path, res, json, botId: internalSender.id, threadId: internalCapability.threadId, readBody: readInternalBody, folders: botFolders }) !== PASS || await waitRoutes({ method, path, res, json, botId: internalSender.id, threadId: internalCapability.threadId, readBody: readInternalBody, ...waitTurnChecks(internalCapability, internalSender) }) !== PASS || await teamMessages.internal({ method, path, res, json, botId: internalSender.id, threadId: internalCapability.threadId, readBody: readInternalBody }) !== PASS || await devsReports.internal({ method, path, res, json, botId: internalSender.id, threadId: internalCapability.threadId, readBody: readInternalBody }) !== PASS || (computerAsks && await computerAsks.internal({ method, path, res, json, turn: internalCapability, readBody: readInternalBody }) !== PASS)) return; const pagesCall = new AbortController(); res.once("close", () => { if (!res.writableEnded) pagesCall.abort(); }); if (await publishedPages.internal({ method, path, res, json, botId: internalSender.id, threadId: internalCapability.threadId, readBody: readInternalBody, requireActive: requireActiveInternalCapability, signal: pagesCall.signal, folders: botFolders, post: (text, publishedPage, bundle) => { const source = connectorThread(internalSender.id, internalCapability.threadId); return !source ? null : (!source.group && bundle && publishedPages.show({ threadId: internalCapability.threadId, card: publishedPage, bundle })) || store.appendMessage(internalCapability.threadId, { role: "bot", kind: "text", text, publishedPage, ...(source.group ? { from: { botId: internalSender.id, name: internalSender.name, color: internalSender.color } } : {}) }).id; } }) !== PASS) return;
      const delegatedThisTurn = (taskId: string) => {
        (internalCapability.delegatedThisTurn ??= new Set()).add(taskId);
      };
      const memorySource = (): string => memorySourceLabel({
        room: store.groupByThread(internalCapability.threadId),
        task: store.taskByThread(internalSender.id, internalCapability.threadId),
        threadId: internalCapability.threadId,
      });
      if (path === "/api/internal/computer/select" && (method === "GET" || method === "POST")) {
        const source = computerSelectionTurns.get(internalCapability.threadId);
        const bot = store.projectBotForTask(internalSender.id, internalCapability.threadId);
        const canSelect = Boolean(source && source.generation === internalCapability.generation && bot && bot.computer !== "off");
        if (!bot) return json(res, 403, { error: "Computer selection belongs to a direct bot conversation." });
        const requested = method === "POST" ? (await readInternalBody()).surface : undefined;
        const request = directRequestOwners.get(internalCapability.threadId);
        const refusal = canSelect ? undefined : bot.computer === "off" ? COMPUTER_OFF_REFUSAL : computerPickRefusal(request?.generation === internalCapability.generation ? request.kind : undefined);
        if (method === "POST" && refusal) return json(res, 403, { error: refusal });
        if (method === "POST" && requested !== "auto" && !parseSurface(requested)) {
          return json(res, 400, { error: "surface must be auto, cloud, vm, local, or browser" });
        }
        const unoffered = CLOUD_HOME && method === "POST" && requested !== "auto" ? cloudHomePlaceRefusal(parseSurface(requested)!) : undefined;
        const options = await selectableComputers(bot);
        const current = source ? source.mounted ?? "off" : await computerPreviewSurface(bot, bot.threadId);
        requireActiveInternalCapability();
        if (method === "GET") return json(res, 200, { current, canSelect, ...(refusal ? { why: refusal } : {}), options });
        if (computerSelectionTurns.get(internalCapability.threadId) !== source) return json(res, 409, { error: "The user request ended before its computer was selected." });
        if (unoffered) return json(res, 409, { error: unoffered, options });
        const claim = autoVmClaims.get(internalCapability.threadId);
        const startsOnFirstCall = claim?.owner.generation === internalCapability.generation && claim.startsComputer === true && !claim.failed;
        const picked = pickComputer(options, requested, current, startsOnFirstCall);
        const option = picked.option;
        if (!option?.available) return json(res, 409, { error: option?.reason ?? "No configured computer or browser is available. Open the Screen panel to set one up.", options });
        if (!source!.selected && picked.current) {
          return json(res, 200, { status: "ready", surface: current, message: option.ready
            ? "This computer is already selected. Use its mounted tools."
            : "This computer is already selected. It starts on its first call; use its mounted tools." });
        }
        if (!selectTurnPlace(internalCapability, option.surface)) return json(res, 409, { error: "A computer switch is already pending. End this turn to continue there." });
        return json(res, 200, { status: "pending", surface: option.surface,
          message: `End this turn now without using the previous computer tools. MengBot will continue the original request on ${option.label} with a fresh tool connection.` });
      }
      if (method === "POST" && path === "/api/internal/hook") {
        const body = await readInternalBody();
        return json(res, 200, ingestEngineHook(internalCapability, body));
      }
      if (method === "POST" && path === "/api/internal/tool-result") {
        const body = await readInternalBody();
        if (!body || typeof body.text !== "string" || !body.text || body.text.length > TOOL_RESULT_MAX_CHARS ||
          (body.truncated !== undefined && typeof body.truncated !== "boolean")) {
          return json(res, 400, { error: "Expected bounded text and an optional truncated boolean." });
        }
        return json(res, 201, toolResults.save(internalCapability, body.text, body.truncated));
      }
      if (method === "GET" && path === "/api/internal/tool-result") {
        const id = url.searchParams.get("id") ?? "";
        const offset = Number(url.searchParams.get("offset") ?? "0");
        if (!/^r-[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(offset) || offset < 0) {
          return json(res, 400, { error: "Expected a saved result id and a non-negative integer offset." });
        }
        const result = toolResults.read(internalCapability, id, offset);
        return result ? json(res, 200, result) : json(res, 404, { error: "Saved result unavailable in this bot's conversation, expired, or offset out of range. Do not repeat an action to retrieve its output." });
      }
      if (method === "POST" && path === "/api/internal/options-card") {
        if (!connectorThread(internalSender.id, internalCapability.threadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        const body = await readInternalBody();
        requireActiveInternalCapability();
        const result = await createAgentCard({
          store,
          bot: internalSender, apps: chatApps, folders: async () => ({ roots: messageFileRootsForThread(internalSender.id, internalCapability.threadId).filter((root) => root !== ATTACHMENTS_DIR), vmWorkspace: (await attachmentVmForTurn(internalCapability))?.workspaceDir ?? null }),
          threadId: internalCapability.threadId,
          input: (body?.tool === "show_html" || body?.tool === "update_html") && cloudGuestDriven(internalCapability.threadId) ? { ...body, frameless: false } : body, authored: (id) => handoffs.authored(internalCapability.threadId, internalCapability.generation, id),
        });
        return result.ok
          ? json(res, 201, { messageId: result.messageId, ...("masked" in result && result.masked ? { masked: true } : {}) })
          : json(res, result.status, { error: result.error });
      }
      // Notes from a room fewer people can see than this bot would carry its words to everyone who can see the bot.
      if ((path === "/api/internal/memory" || path === "/api/internal/memory/log") && method === "POST") {
        // On a Cloud home only a provably-owner conversation writes memory: it loads into the owner's turns and can reach a lent Mac.
        if (CLOUD_PERSONAL && cloudHomeLendingRefusal(cloudLendingTurn(internalCapability)) !== null) {
          return json(res, 403, { error: "Notes can only be saved from a conversation that only the owner of this Cloud has written in." });
        }
        if (internalSender.memoryEnabled === false) {
          return json(res, 403, { error: "Memory is disabled for this bot." });
        }
        if (cloudGuestDriven(internalCapability.threadId)) {
          const proposed = path.endsWith("/log") ? { status: 403, body: { error: OUTSIDE_STAYS_HERE } } : outsideWrites.submitMemory(internalSender, internalCapability.threadId, await readInternalBody());
          return json(res, proposed.status, proposed.body);
        }
        const room = store.groupByThread(internalCapability.threadId);
        if (room && !roomFeedsBot(room, internalSender)) {
          return json(res, 403, { error: "This room is visible to fewer people than you are, so notes from it can't go into your memory. Keep them in the room." });
        }
      }
      const ownersWrite = <T,>(write: () => T): T => lendingMemory ? lendingMemory!.trustedWrite(internalSender.id, write) : write();
      if (method === "POST" && path === "/api/internal/memory") {
        const body = await readInternalBody();
        const ownersAsk = CLOUD_TEAM || (!store.groupByThread(internalCapability.threadId) && ownersOwnAsk(store.activePath(internalCapability.threadId)));
        const result = ownersWrite(() => botMemoryUpdate(teamHost.layer(internalSender.id, internalCapability.threadId), body, { source: memorySource(), aboutMe: ownersAsk ? aboutMeFacts : null,
          prefer: body?.action === "prefer" ? personPreference.target(internalCapability, internalSender) : null }));
        return json(res, result.ok ? 200 : result.code === "conflict" ? 409 : 400, result);
      }
      if (method === "POST" && path === "/api/internal/memory/log") {
        const body = await readInternalBody();
        const result = ownersWrite(() => appendMemoryLog(teamHost.layer(internalSender.id, internalCapability.threadId), body.text, { source: memorySource() }));
        return json(res, result.ok ? 200 : 400, result);
      }
      if (method === "POST" && path === "/api/internal/browser/mcp") {
        const body = await readInternalBody();
        const bot = store.bot(internalCapability.botId);
        if (!bot || bot.browser === false || bot.computer === "off" || !builtInBrowserEnabled(cfg)) {
          return json(res, 403, { error: "browser tools are not enabled for this bot" });
        }
        const browser = await browserIntegration(bot.id, bot.browserProfile, undefined, teamHost.browserAudience(internalCapability.threadId));
        if (!browser || browser.session !== internalCapability.browserSession) {
          return json(res, 409, { error: "this browser profile changed; start a new turn" });
        }
        if (body?.method !== "tools/list" && body?.method !== "tools/call") {
          return json(res, 400, { error: "unsupported browser method" });
        }
        if (body.method === "tools/call") {
          const abort = new AbortController(); res.once("close", () => { if (!res.writableEnded) abort.abort(); });
          const refused = await browserSeats.take(internalCapability, browser.session, abort.signal); requireActiveInternalCapability();
          if (refused) return json(res, 200, { result: { isError: true, content: [{ type: "text", text: refused }] } });
        }
        let params = body.params;
        if (body.method === "tools/call" && params?.name === BROWSER_UPLOAD_TOOL) {
          const upload = uploadableFiles(params.arguments?.files, messageFileRootsForThread(bot.id, internalCapability.threadId));
          if ("error" in upload) return json(res, 200, { result: { isError: true, content: [{ type: "text", text: upload.error }] } });
          try {
            params = { ...params, arguments: { ...params.arguments, files: await uploadPaths(upload.files.map((file, i) => ({ file, name: attachmentNameInThread(internalCapability.threadId, params.arguments.files[i]) })), browser.session, browser.spec) } };
          } catch (error) { requireActiveInternalCapability(); if (!(error instanceof BrowserUploadRefusal)) throw error; return json(res, 200, { result: { isError: true, content: [{ type: "text", text: error.message }] } }); }
        }
        const result = await browserRuntime.agentRpc(browser.session, browser.spec, body.method, params, () => {
          requireActiveInternalCapability();
          const current = store.bot(bot.id);
          if (!current || current.browser === false || current.computer === "off" || !builtInBrowserEnabled(cfg) ||
              currentBrowserSession(current.id, current.browserProfile, teamHost.browserAudience(internalCapability.threadId)) !== browser.session) {
            throw Object.assign(new Error("Browser access changed while connecting."), { status: 409 });
          }
          if (body.method === "tools/call" && !claimTurnResource(internalCapability, `browser:${browser.session}`)) {
            throw Object.assign(new Error("another thread is using this browser — pause browser work until that thread finishes"), { status: 409 });
          }
        }, stepContext(bot, internalCapability, () => liveTurnByThread.get(internalCapability.threadId) ?? null));
        requireActiveInternalCapability(); if (body.method === "tools/call") browserSeats.used(internalCapability, browser.session);
        return json(res, 200, { result });
      }
      // The turn's capability names its Boat; the Boat credential stays here.
      if (await dispatchRoutes([savedSteps.journalRoutes({ capability: internalCapability, readBody: readInternalBody })], { req, res, url, path, method, auth, json, readBody })) return; if (method === "POST" && path === "/api/internal/computer/mcp") {
        const body = await readInternalBody();
        if (internalCapability.boxId === undefined) return json(res, 403, { error: "this turn has no cloud computer" });
        const abort = new AbortController();
        res.once("close", () => { if (!res.writableEnded) abort.abort(); });
        return json(res, 200, { result: await cloudComputerRpc(body, {
          cfg, signal: abort.signal,
          boxId: () => internalCapability.boxId ?? claimedBoatId(internalCapability),
          gate: () => computerCallGate(internalCapability, abort.signal),
          assertActive: requireActiveInternalCapability,
        }) });
      }
      // DuckDB runs here on the bot's own database; the agent process holds only the turn's capability.
      if (method === "POST" && path === DATA_INTERNAL_MCP_PATH) {
        const body = await readInternalBody();
        const unavailable = dataEngine.unavailable();
        if (unavailable !== null) return json(res, 503, { error: `Data tools are unavailable: ${unavailable}` });
        const abort = new AbortController();
        res.once("close", () => { if (!res.writableEnded) abort.abort(); });
        let database;
        try {
          database = await dataEngine.forBot(internalSender.id);
        } catch (error) {
          if (error instanceof DataFailure) return json(res, 503, { error: error.message });
          throw error;
        }
        requireActiveInternalCapability();
        return json(res, 200, { result: await dataRpc(body, {
          database, sheet: dataSheets.for(internalSender.id),
          compileChart, validateVegaLite, renderer: chartRenderer,
          exportRoots: () => dataExportRoots(internalSender),
          signal: abort.signal, assertActive: requireActiveInternalCapability,
          onShow: (card) => {
            store.appendMessage(internalCapability.threadId, {
              role: "bot", kind: "activity", tool: { name: "data_show", ok: true },
              dataResult: { botId: internalSender.id, cardId: card.id, title: card.title, kind: card.kind, sql: card.sql },
              ...(store.groupByThread(internalCapability.threadId)
                ? { from: { botId: internalSender.id, name: internalSender.name, color: internalSender.color } } : {}),
            });
          },
        }) });
      }
      // The CRM tokens stay here; the agent process holds only the turn's capability, and every call gets the live bot's verdict.
      if (method === "POST" && path === HIGHLEVEL_INTERNAL_MCP_PATH) {
        return json(res, 200, { result: await highlevelHost.handle(await readInternalBody(), internalCapability, requireActiveInternalCapability) });
      } if (method === "POST" && path === EMAIL_INTERNAL_MCP_PATH) { return json(res, 200, { result: await emailHost.handle(await readInternalBody(), internalCapability, requireActiveInternalCapability) }); }
      if (method === "POST" && path === PHONE_INTERNAL_MCP_PATH) {
        return json(res, 200, { result: await phones.handle(await readInternalBody(), internalCapability, requireActiveInternalCapability) });
      }
      if (method === "POST" && path === "/api/internal/phone/claim") {
        requireActiveInternalCapability();
        if (!claimTurnResource(internalCapability, "computer:phone")) {
          return json(res, 409, { error: "another thread is using the phone" });
        }
        return json(res, 200, { claimed: true });
      }
      // Off: a 404 like a route that never existed. On: a turn sees only the computers of the person it provably acts for.
      if (method === "GET" && path === "/api/internal/shared-computers" && lendingEnabled()) {
        const principal = sharedComputerPrincipal(internalCapability);
        // `say` too: the bot says why instead of asking the person to open MengBot, which can't help while the computer is lent already.
        const why = CLOUD_HOME && !principal && (CLOUD_TEAM || sharedComputers.status(CLOUD_HOME_LENDER).length > 0) ? cloudLendingRefusalNotice(internalCapability) : null;
        return json(res, 200, { computers: sharedComputers.list(principal), ...sharedComputers.away(principal), ...sharedComputers.screenNotLent(principal), ...(why ? { unavailable: cloudLendingRefusalForBot(internalCapability), say: why } : {}) });
      }
      if (method === "POST" && path === "/api/internal/shared-computers" && lendingEnabled()) {
        const parsed = sharedComputerOperation.safeParse(await readInternalBody());
        if (!lendingEnabled()) return json(res, 404, { error: "unknown internal endpoint" });
        if (!parsed.success) return json(res, 400, { error: "Invalid shared computer operation" });
        // The bot's own "no computer" setting holds on a lent screen too.
        if (["computer_tools", "computer_call"].includes(parsed.data.action) && store.bot(internalCapability.botId)?.computer === "off") {
          return json(res, 403, { error: "This bot has no computer. Change its Computer setting to use a shared computer's apps and screen." });
        }
        const principal = sharedComputerPrincipal(internalCapability);
        const why = (CLOUD_TEAM ? managedPolicy.computerRefusal("thisComputer") : null) ?? (CLOUD_HOME && !principal ? cloudLendingRefusalForBot(internalCapability) : null);
        if (why) return json(res, 403, { error: why });
        return json(res, 200, { result: lentScreenResult(parsed.data, await sharedComputers.request(parsed.data, principal, () => lendingEnabled() && internalCapabilityIsActive(internalCapability))) });
      }
      if (method === "GET" && path === "/api/internal/agents") {
        const sender = internalSender;
        const bots = reachablePeers(store.bots, sender)
          .map((b) => {
            const status = peerStatus(b.activity, b.busy);
            return {
              id: b.id,
              name: b.name,
              section: b.section?.trim() || "",
              model: b.modelSelection.model,
              busy: !!b.busy,
              status,
              statusText: peerStatusWords(status),
              title: b.title || undefined,
              description: b.description || undefined,
            };
          });
        return json(res, 200, { bots });
      }
      if (await dispatchRoutes([createInternalThreadRoutes({
        store, coordinator, from: internalSender, fromThreadId: internalCapability.threadId,
        ownsThread: (botId, threadId) => Boolean(connectorThread(botId, threadId)),
        shown: (id) => !proactive.fence.confines(id) && !botApiThread(id) && (CLOUD_TEAM ? teamHost.readableFrom(internalCapability.threadId)(id) : cloudLendingView(internalCapability) ? cloudOwnerOnlyThread(id) : true),
        threadBusy, queuedThreadPosition, queuedReason: queuedStatus,
      }), createToolTimingRoute(usageTrace, internalCapability.threadId)], { req, res, url, path, method, auth, json, readBody })) return;
      if (method === "POST" && path === "/api/internal/attach-file") {
        const from = internalSender;
        const threadId = internalCapability.threadId;
        const source = connectorThread(from.id, threadId);
        if (!source) return json(res, 403, { error: "source conversation does not belong to sender" });
        const body = await readInternalBody();
        const requestedPath = typeof body.path === "string" ? body.path : "";
        const requestedName = typeof body.name === "string" ? body.name : undefined;
        try {
          const vm = await attachmentVmForTurn(internalCapability);
          const outcome = await attachForTurn(internalCapability, MAX_ATTACHED_FILES_PER_TURN, {
            save: () => {
              return saveBotAttachment({
                path: requestedPath,
                name: requestedName,
                // The attachment store is not a source: only the bot's own files are.
                roots: messageFileRootsForThread(from.id, threadId).filter((root) => root !== ATTACHMENTS_DIR),
                ...(vm ? { guest: { root: VM_WORKSPACE_GUEST, host: vm.workspaceDir } } : {}),
                // Saved outside those folders this turn, never from the data dir, which holds every bot's memory and the app's state.
                ...(internalCapability.deliversSavedFiles && internalCapability.turnStartedAt !== undefined
                  ? { savedThisTurn: { since: internalCapability.turnStartedAt, refuse: [DATA_DIR] } }
                  : {}),
              });
            },
            stillLive: () => internalCapabilityIsActive({ ...internalCapability, ...(vm ? { localVmTarget: vm } : {}) }) &&
              connectorThread(from.id, threadId) !== null,
            publish: (saved) => {
              store.appendMessage(threadId, {
                role: "bot",
                kind: "text",
                text: "",
                attachments: [saved.attachment],
                ...(source.group ? { from: { botId: from.id, name: from.name, color: from.color } } : {}),
              });
            },
            discard: (saved) => deleteAttachment(saved.attachment.path),
          });
          if (outcome.status === "limit") {
            return json(res, 429, { error: `You already attached ${MAX_ATTACHED_FILES_PER_TURN} files this turn. Put the rest in one document or archive summary instead.` });
          }
          if (outcome.status === "ended") {
            return json(res, 409, { error: "This turn ended before the file could be attached, so nothing was posted." });
          }
          const { saved } = outcome;
          const label = saved.attachment.kind === "file"
            ? saved.attachment.name
            : (requestedName?.trim() || requestedPath.split(/[\\/]/).at(-1) || "image");
          return json(res, 200, { ok: true, name: label, bytes: saved.bytes });
        } catch (error) {
          const status = typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 500;
          const message = status === 404
            ? `No file was found at ${requestedPath}. Save it under /home/cua/workspace (or your working folder) and pass its exact path.`
            : error instanceof Error ? error.message : "could not attach that file";
          return json(res, status, { error: message });
        }
      }
      if (method === "POST" && path === "/api/internal/vm-exec") {
        const threadId = internalCapability.threadId;
        if (!connectorThread(internalSender.id, threadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        const body = await readInternalBody();
        try {
          const vm = await attachmentVmForTurn(internalCapability);
          if (!vm) return json(res, 409, { error: "You have no Local VM desktop in this turn, so there is nowhere to run a command." });
          const runtime = (await containerRuntimeStatus()).runtime;
          requireActiveInternalCapability();
          if (!runtime || !internalCapabilityIsActive({ ...internalCapability, localVmTarget: vm }) ||
              botComputerControlSnapshot(internalSender.id).held) {
            return json(res, 409, { error: "The Local VM is no longer available to this turn." });
          }
          const result = await containerExec(vm, typeof body.command === "string" ? body.command : "", {
            runtime,
            timeoutSeconds: typeof body.timeout_seconds === "number" ? body.timeout_seconds : undefined,
          });
          localVmIdleFor(vm).touch();
          return json(res, 200, result);
        } catch (error) {
          const status = typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 500;
          return json(res, status, { error: error instanceof Error ? error.message : "could not run the command" });
        }
      }
      if (method === "GET" && path === "/api/internal/rooms") {
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        if (!connectorThread(from.id, fromThreadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        const rooms: Array<{ id: string; name: string; members: string[] }> = [];
        const unpostable: Array<{ name: string; reason: string }> = [];
        for (const group of store.groups) {
          if (group.dm || !group.memberIds.includes(from.id)) continue;
          const eligibility = roomPostEligibility(from, group, fromThreadId);
          if (!eligibility.ok) {
            unpostable.push({ name: group.name, reason: eligibility.error });
            continue;
          }
          rooms.push({
            id: group.id,
            name: group.name,
            members: group.memberIds
              .map((id) => store.bot(id))
              .filter((member): member is BotRecord => Boolean(member))
              .map((member) => member.name),
          });
        }
        return json(res, 200, { rooms: rooms.slice(0, 50), unpostable: unpostable.slice(0, 50) });
      }
      const triggerContext = { from: internalSender, threadId: internalCapability.threadId, ownsThread: (botId: string, threadId: string) => Boolean(connectorThread(botId, threadId)), guestDriven: cloudGuestDriven(internalCapability.threadId), outsideDriven: () => outsideDrivenThread(internalCapability.threadId), canCommit: () => internalCapabilityIsActive(internalCapability) };
      if (await dispatchRoutes([appTriggers.internalRoutes(triggerContext)], { req, res, url, path, method, auth, json, readBody })) return;
      if (method === "POST" && path === "/api/internal/trigger-requests") {
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        const owner = connectorThread(from.id, fromThreadId);
        if (!owner) return json(res, 403, { error: "source conversation does not belong to sender" });
        const request = parseTriggerRequest(await readInternalBody(), (id) => state.routines!.listRoutines().some((routine) => routine.id === id) ? "schedule" : appTriggers.isApp(id) ? "app" : "webhook");
        if (!request.ok) return json(res, 400, { error: request.error });
        const target = triggerTarget(from, request.forBotId, (id) => store.bot(id));
        if ("error" in target) return json(res, target.status, { error: target.error });
        const forBot = target.forBot;
        const persistence = proposalPersistence(from.id, fromThreadId, false);
        if (!persistence.ok) {
          return json(res, persistence.status, { error: persistence.error });
        }
        const sender = owner.group ? { botId: from.id, name: from.name, color: from.color } : undefined;
        if (request.kind === "app") return appTriggers.submit(res, json, { ...triggerContext, operation: request.operation, forBot, sender });
        if (request.kind === "webhook") {
          // Its calls start the owner's bot: a turn the Cloud's owner did not drive cannot add or change one.
          if (cloudGuestDriven(fromThreadId)) return json(res, 403, { error: "Only the Cloud's owner can set up or change webhook triggers. Tell the person to ask from their own conversation." });
          let applied: ReturnType<WebhookRequestService["submit"]>;
          try {
            applied = webhookRequests.submit({ botId: from.id, threadId: fromThreadId, operation: { ...request.operation, forBot }, from: sender, canCommit: () => internalCapabilityIsActive(internalCapability) });
          } catch (error) {
            return json(res, error instanceof WebhookRequestError ? error.status : (error as { status?: number }).status ?? 400, { error: error instanceof Error ? error.message : String(error) });
          }
          appendDecision(DATA_DIR, { threadId: fromThreadId, requestId: applied.requestId, botId: from.id, botName: from.name,
            tool: applied.action === "create" ? "create_trigger" : "manage_trigger", summary: applied.summary, decision: "auto-approved", source: "routine" });
          const hookOwner = store.bot(forBot?.botId ?? from.id);
          return json(res, 201, { ...applied, ...(applied.action === "create" && hookOwner ? addressFor({ from, owner: hookOwner, guestDriven: false, outsideDriven: outsideDrivenThread(fromThreadId) }, webhooks, applied.resultId, webhookIngressStatus().baseUrl) : {}) });
        }
        const proposedInput = { ...request.proposal, forBot };
        if (proposedInput.action !== "create" && (proposedInput.action === "update" ? outsideWorkStaysHere(fromThreadId) : cloudGuestDriven(fromThreadId)) && !outsideLineage.routineRunsConfined(String(proposedInput.routineId))) return json(res, 403, { error: OUTSIDE_STAYS_HERE });
        const wasOwners = proposedInput.action !== "create" && typeof proposedInput.routineId === "string" ? cloudRoutineIsOwners(proposedInput.routineId) : false;
        const run = activeRoutineRunForThread(fromThreadId);
        const outside = Boolean(CLOUD_HOME) && (outsideDrivenThread(fromThreadId) || outsideWorkStaysHere(fromThreadId));
        const ownersTurn = !outside && (cloudOwnerOnlyThread(fromThreadId) || cloudRoutineRunIsOwners(run, from.id, fromThreadId));
        const ownersLevel = !outside && CLOUD_HOME && !cloudGuestDriven(fromThreadId) && (proposedInput.action === "create" ||
          cloudRoutineAuthors?.writer(String(proposedInput.routineId)) === CLOUD_OWNER_KEY) && (run?.threadId === fromThreadId || ownerSpokeOnly(store.messagesFor(fromThreadId), cloudThreadStarters(fromThreadId), cloudProvenOwnerPerson, cloudCardAnswerer));
        const proposed = await routineRequests.submit({
          botId: from.id,
          threadId: fromThreadId,
          proposal: proposedInput,
          from: sender,
          canCommit: () => internalCapabilityIsActive(internalCapability),
        });
        const proposedCard = store.messagesFor(fromThreadId).find((message) => message.id === proposed.messageId)?.card;
          // Applied at once: in the owner's proven conversation the routine is theirs; elsewhere it runs at that conversation's level (ownersLevel: only the owner spoke, whatever bots posted).
        const applied = CLOUD_HOME && proposed.state === "applied" && "result" in proposed ? proposed.result : undefined;
        if (applied?.resultId && ownersTurn) cloudOwnerApplied(applied.action, applied.resultId, wasOwners);
        else if (applied?.resultId && (applied.action === "create" || applied.action === "update")) {
          cloudRoutineAuthors?.forget(applied.resultId);
          cloudRoutineAuthors?.wrote(applied.resultId, outside ? CLOUD_OUTSIDE_KEY : ownersLevel ? CLOUD_OWNER_KEY! : CLOUD_NOBODY_KEY);
        }
        if (applied && wasOwners && proposedCard?.autoApplied && proposedCard.routineRequest?.undo) {
          store.patchMessage(fromThreadId, proposed.messageId, { card: { ...proposedCard,
            routineRequest: { ...proposedCard.routineRequest, undo: { ...proposedCard.routineRequest.undo, ownersBefore: true } } } });
        }
        appendDecision(DATA_DIR, {
          threadId: fromThreadId,
          requestId: proposed.requestId,
          botId: from.id,
          botName: from.name,
          tool: proposedCard?.tool,
            // Audit what the human was shown, not the shorter tool response the model got.
          summary: proposedCard?.subtitle ?? proposed.summary,
          decision: "auto-approved",
          source: proposed.appliedBy ?? "routine",
        });
        return json(res, 201, proposed);
      }
      if (method === "POST" && path === "/api/internal/team-memory") {
        const parsed = z.object({
          fromBotId: z.string().min(1).max(128),
          fromThreadId: z.string().min(1).max(128),
          kind: z.string(),
          key: z.string().max(240).optional(),
          name: z.string(),
          detail: z.string(),
          aliases: z.array(z.string()).optional(),
        }).strict().safeParse(await readInternalBody());
        if (!parsed.success) return json(res, 400, { error: "invalid team memory proposal" });
        const body = parsed.data;
        const from = store.bot(body.fromBotId);
        if (!from) return json(res, 403, { error: "unknown sender" });
        const owner = connectorThread(from.id, body.fromThreadId);
        if (!owner) return json(res, 403, { error: "source conversation does not belong to sender" });
        if (!sameAudience(from.visibility, undefined) || (owner.group && !roomFeedsBot(owner.group, from)) || teamHost.privateTo(body.fromThreadId)) {
          return json(res, 403, { error: "restricted conversations cannot publish section-wide memory; ask an admin to add it. A preference of the person's own goes in their About me with memory_update action=prefer." });
        }
        if (!(TEAM_MEMORY_KINDS as readonly string[]).includes(body.kind)) {
          return json(res, 400, { error: `kind must be one of ${TEAM_MEMORY_KINDS.join(", ")}` });
        }
        try {
          const input = { key: body.key, kind: body.kind as TeamMemoryKind, name: body.name, detail: body.detail, aliases: body.aliases };
          const submitted = teamMemoryRequests.submit(from, body.fromThreadId, Boolean(owner.group), input, appliesDirectly(from.id, body.fromThreadId));
          return json(res, submitted.status, submitted.body);
        } catch (error) {
          return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
      }
      if (method === "POST" && path === "/api/internal/profile-requests") {
        const parsed = z.object({
          fromBotId: z.string().min(1).max(128),
          fromThreadId: z.string().min(1).max(128),
          forBotId: z.string().max(128).optional(),
          changes: z.unknown(),
          reason: z.unknown(),
        }).strict().safeParse(await readInternalBody());
        if (!parsed.success) return json(res, 400, { error: "invalid profile proposal" });
        const body = parsed.data;
        const from = store.bot(body.fromBotId);
        if (!from) return json(res, 403, { error: "unknown sender" });
        const owner = connectorThread(from.id, body.fromThreadId);
        if (!owner) return json(res, 403, { error: "source conversation does not belong to sender" });
        const targetBotId = body.forBotId?.trim() || from.id;
        const proposed = profileRequests.submit({
          botId: from.id,
          threadId: body.fromThreadId,
          targetBotId,
          changes: body.changes,
          reason: body.reason,
          from: owner.group ? { botId: from.id, name: from.name, color: from.color } : undefined,
        });
        appendDecision(DATA_DIR, {
          threadId: body.fromThreadId, requestId: proposed.requestId, botId: from.id, botName: from.name,
          tool: "update_profile", summary: proposed.detail, decision: proposed.state === "applied" ? "auto-approved" : "card-shown",
          source: proposed.state === "applied" ? proposed.appliedBy ?? "full-access" : "profile",
        });
        return json(res, 201, proposed);
      }
      if (method === "POST" && path === "/api/internal/model-requests") {
        const parsed = z.object({
          fromBotId: z.string().min(1).max(128),
          fromThreadId: z.string().min(1).max(128),
          forBotId: z.string().max(128).optional(),
          modelSelection: z.unknown(),
          reason: z.unknown(),
        }).strict().safeParse(await readInternalBody());
        if (!parsed.success) return json(res, 400, { error: "invalid model proposal" });
        const body = parsed.data;
        const from = store.bot(body.fromBotId);
        if (!from) return json(res, 403, { error: "unknown sender" });
        const owner = connectorThread(from.id, body.fromThreadId);
        if (!owner) return json(res, 403, { error: "source conversation does not belong to sender" });
        const proposed = modelRequests.submit({
          botId: from.id,
          threadId: body.fromThreadId,
          targetBotId: body.forBotId?.trim() || from.id,
          selection: body.modelSelection,
          reason: body.reason,
          from: owner.group ? { botId: from.id, name: from.name, color: from.color } : undefined,
        });
        appendDecision(DATA_DIR, {
          threadId: body.fromThreadId, requestId: proposed.requestId, botId: from.id, botName: from.name,
          tool: "update_model", summary: proposed.detail, decision: proposed.state === "applied" ? "auto-approved" : "card-shown",
          source: proposed.state === "applied" ? proposed.appliedBy ?? "full-access" : "model",
        });
        return json(res, 201, proposed);
      }
      if (await dispatchRoutes([createInternalChiefTeamRoutes({ bot: () => store.bot(internalCapability.botId), requireActive: requireActiveInternalCapability,
        // What a Chief may hand a new bot: only providers that are on, and only their models that are on.
        teams: teamSetupTeams, bots: () => store.bots,
        instances: async () => {
          const configs = providerConfigs();
          return (selectableInstances(await registry.describe()) as Array<SelectableInstance & { displayName: string }>)
            .filter((instance) => instance.enabled !== false)
            .map((instance) => withEnabledModelCatalog({ ...instance, models: withModelVendors(withDeepSeekAccountModels(instance), configs[instance.instanceId], modelPricing()) }));
        } })], { req, res, url, path, method, auth, json, readBody })) return;
      if (method === "POST" && path === "/api/internal/team-setup-requests") {
        const parsed = z.object({ fromBotId: z.string().optional(), fromThreadId: z.string().optional(), plan: z.unknown() }).strict().safeParse(await readInternalBody());
        if (!parsed.success) return json(res, 400, { error: "Invalid team setup request" });
        const chief = store.bot(internalCapability.botId)!;
        const owner = connectorThread(chief.id, internalCapability.threadId);
        if (!owner) return json(res, 403, { error: "Source conversation no longer belongs to the Chief" });
        const proposed = await teamSetupRequests.submit({ botId: chief.id, threadId: internalCapability.threadId, plan: parsed.data.plan,
          canCommit: () => internalCapabilityIsActive(internalCapability),
          ...(owner.group ? { from: { botId: chief.id, name: chief.name, color: chief.color } } : {}) });
        if (proposed.state === "applied" || proposed.state === "pending") appendDecision(DATA_DIR, { threadId: internalCapability.threadId, requestId: proposed.requestId, botId: chief.id,
          tool: "set_up_team", summary: proposed.detail, decision: proposed.state === "applied" ? "auto-approved" : "card-shown",
          source: "appliedBy" in proposed ? proposed.appliedBy : "profile" });
        return json(res, 201, proposed);
      }
      if (method === "POST" && path === "/api/internal/bot-deletion-requests") {
        const parsed = z.object({ fromBotId: z.string().optional(), fromThreadId: z.string().optional(), targetBotId: z.string().min(1), reason: z.string().trim().min(1).max(500) }).strict().safeParse(await readInternalBody());
        if (!parsed.success) return json(res, 400, { error: "An exact bot id and deletion reason are required" });
        const chief = store.bot(internalCapability.botId)!;
        const owner = connectorThread(chief.id, internalCapability.threadId);
        if (!owner) return json(res, 403, { error: "Source conversation no longer belongs to the Chief" });
        const proposed = await teamSetupRequests.submitDeletion({ botId: chief.id, threadId: internalCapability.threadId, targetBotId: parsed.data.targetBotId, reason: parsed.data.reason,
          canCommit: () => internalCapabilityIsActive(internalCapability),
          ...(owner.group ? { from: { botId: chief.id, name: chief.name, color: chief.color } } : {}) });
        if (proposed.state === "applied" || proposed.state === "pending") appendDecision(DATA_DIR, { threadId: internalCapability.threadId, requestId: proposed.requestId, botId: chief.id,
          tool: "delete_bot", summary: proposed.detail, decision: proposed.state === "applied" ? "auto-approved" : "card-shown",
          source: "appliedBy" in proposed ? proposed.appliedBy : "profile" });
        return json(res, 201, proposed);
      }
      // session_search searches the calling bot's own threads only: search across bots would be an isolation change.
      const discloseRecall = (bot: BotRecord, roomThreadId: string, sourceThreadIds: readonly string[]): void => {
        const crossing = claimRecallCrossings(roomThreadId, sourceThreadIds);
        if (!crossing.count) return;
        store.appendMessage(roomThreadId, {
          role: "bot",
          kind: "activity",
          from: { botId: bot.id, name: bot.name, color: bot.color },
          tool: { name: recallCrossingLabel(bot.name, crossing.count, threadLanguage(roomThreadId)), ok: true },
        });
      };
      if (method === "GET" && path === "/api/internal/session-search") {
        const fromBotId = String(url.searchParams.get("fromBotId") ?? "");
        const from = store.bot(fromBotId);
        if (!from) return json(res, 403, { error: "unknown sender" });
        const fromThreadId = internalCapability.threadId;
        if (!connectorThread(from.id, fromThreadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        const q = String(url.searchParams.get("q") ?? "").trim();
        const now = Date.now();
        const sinceRaw = url.searchParams.get("since");
        const untilRaw = url.searchParams.get("until");
        const since = sinceRaw ? parseSince(sinceRaw, now) : null;
        const until = untilRaw ? parseUntil(untilRaw, now) : null;
        if (sinceRaw && since === null) return json(res, 400, { error: "since must be a date, or a span like 24h, 3d, today, yesterday" });
        if (untilRaw && until === null) return json(res, 400, { error: "until must be a date, or a span like 24h, 3d, today, yesterday" });
        if (!q && since === null) return json(res, 400, { error: "q or since is required" });
        const range = since !== null || until !== null
          ? { ...(since !== null ? { since } : {}), ...(until !== null ? { until } : {}) }
          : undefined;
        const rawLimit = Number(url.searchParams.get("limit"));
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 25) : 12;
        const scope = url.searchParams.get("scope") ?? "all";
        if (scope !== "all" && scope !== "conversations" && scope !== "memory" && scope !== "team") {
          return json(res, 400, { error: "scope must be all, conversations, memory, or team" });
        }
        const memoryHits = scope === "conversations" || scope === "team" || !q || from.memoryEnabled === false ? [] : teamHost.memoryIds(from.id, fromThreadId).flatMap((id) => searchMemoryFiles(id, q, limit)).slice(0, limit);
        if (scope === "memory" || scope === "team") return json(res, 200, { hits: [], memoryHits, teamHits: scope === "team" ? teamMemory.search(from.section, q, limit, range) : [] });
        const { roomByThread, ownThreads } = recallThreads(from, internalCapability);
        const inRoom = Boolean(store.groupByThread(fromThreadId));
        const found = q ? recallMessages(q, ownThreads, limit, range) : recentMessages(ownThreads, range ?? {}, limit);
        const hits = found.map((hit) => {
          const room = roomByThread.get(hit.threadId);
          return {
            ...hit,
            task: room
              ? (room.tasks ?? []).find((task) => task.threadId === hit.threadId)?.title
              : store.taskByThread(from.id, hit.threadId)?.title,
            ...(room ? { room: room.name } : {}),
            current: hit.threadId === fromThreadId,
            crossed: inRoom && !room && hit.threadId !== fromThreadId,
          };
        });
        if (inRoom) {
          discloseRecall(from, fromThreadId, hits.filter((hit) => hit.crossed).map((hit) => hit.threadId));
        }
        return json(res, 200, { hits, memoryHits, teamHits: scope === "conversations" ? [] : teamMemory.search(from.section, q, limit, range) });
      }
      // Reading one message: an id from another bot's thread reads as missing, not forbidden, so the id space leaks nothing.
      if (method === "GET" && path === "/api/internal/session-read") {
        const fromBotId = String(url.searchParams.get("fromBotId") ?? "");
        const from = store.bot(fromBotId);
        if (!from) return json(res, 403, { error: "unknown sender" });
        const fromThreadId = internalCapability.threadId;
        if (!connectorThread(from.id, fromThreadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        const threadId = String(url.searchParams.get("threadId") ?? "").trim();
        const messageId = String(url.searchParams.get("messageId") ?? "").trim();
        if (!threadId || !messageId) return json(res, 400, { error: "threadId and messageId are required" });
        const recall = recallThreads(from, internalCapability);
        const own = recall.ownThreads.includes(threadId);
        const message = own ? readMessageText(threadId, messageId) : null;
        if (!message) return json(res, 404, { error: "no such message in your conversations" });
        const readInRoom = Boolean(store.groupByThread(fromThreadId));
        const readCrossed = readInRoom && threadId !== fromThreadId && !recall.roomByThread.has(threadId);
        if (readCrossed) discloseRecall(from, fromThreadId, [threadId]);
        return json(res, 200, {
          ...message,
          crossed: readCrossed,
          text: message.text.length > SESSION_READ_MAX_CHARS ? `${message.text.slice(0, SESSION_READ_MAX_CHARS)}…` : message.text,
          task: store.taskByThread(from.id, threadId)?.title,
        });
      }
      if (method === "GET" && path === "/api/internal/skills") {
        if (!skillAuthoringEnabled(cfg)) return json(res, 403, { error: "skill authoring is not enabled in Settings" });
        if (!internalCapability.skillAuthoring) return json(res, 403, { error: store.groupByThread(internalCapability.threadId) ? roomSkillsRefusal(Boolean(internalCapability.roomHandoffId)) : "skill authoring is not enabled for this turn" });
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        if (!connectorThread(from.id, fromThreadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        return json(res, 200, {
          skills: skillsHost.harnessListing(from.id, listBotSkills(from)),
          staged: listStagedSkillWrites(from.id).map(stagedSkillListing),
        });
      }
      if (method === "POST" && path === "/api/internal/skills/stage") {
        if (!skillAuthoringEnabled(cfg)) return json(res, 403, { error: "skill authoring is not enabled in Settings" });
        if (!internalCapability.skillAuthoring) return json(res, 403, { error: store.groupByThread(internalCapability.threadId) ? roomSkillsRefusal(Boolean(internalCapability.roomHandoffId)) : "skill authoring is not enabled for this turn" });
        const body = await readInternalBody();
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        if (!connectorThread(from.id, fromThreadId)) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        const direct = appliesDirectly(from.id, fromThreadId);
        const persistence = skillProposalPersistence(from.id, fromThreadId, !direct);
        if (!persistence.ok) return json(res, persistence.status, { error: persistence.error });
        const action = body.action === "create" || body.action === "update" ? body.action : "";
        if (!action) return json(res, 400, { error: 'action must be "create" or "update"' });
        const skillMd = typeof body.skill_md === "string" ? body.skill_md : "";
        if (!skillMd.trim()) {
          return json(res, 400, { error: 'skill_manage needs skill_md: the full SKILL.md including YAML frontmatter, for example ---\\nname: file-expense\\ndescription: Files an expense in the company portal.\\n---\\n\\n# File expense\\n' });
        }
        const source = typeof body.source === "string" ? body.source.trim() : "";
        if (!source) return json(res, 400, { error: 'source must be a URL, folder, or "conversation"' });
        const targetName = typeof body.skill_name === "string" ? body.skill_name.trim() : "";
        if (action === "update" && !targetName) {
          return json(res, 400, { error: "skill_name is required when action is update" });
        }
        const references = parseSkillManageReferences(body.references);
        if ("error" in references) return json(res, 400, references);
        if (action === "update" && skillsHost.editable(from.id, targetName)) return references.length ? json(res, 400, { error: "A skill shared through the team library cannot keep reference files yet; put that guidance in SKILL.md." }) : json(res, ...skillsHost.harnessUpdate(from, fromThreadId, targetName, skillMd, body.gist, body.base_revision, direct));
        const staged = stageSkillWrite(from.id, {
          action,
          targetName: targetName || undefined,
          files: [{ path: "SKILL.md", content: skillMd }, ...references],
          gist: typeof body.gist === "string" ? body.gist : undefined,
          source: learnSource(source),
        });
        if ("error" in staged) return json(res, 422, { error: staged.error });
        if (direct) {
          const applied = applyOwnStagedSkill(from, fromThreadId, staged, direct);
          if ("error" in applied) return json(res, 422, { state: "failed", error: applied.error });
          return json(res, 201, { state: "applied", stagedId: staged.id, name: staged.name, action: staged.action,
            gist: staged.gist, warnings: staged.warnings, ...applied, summary: `Skill ${staged.name} ${staged.action === "create" ? "enabled" : "updated"}.` });
        }
        let card: ReturnType<typeof appendSkillRequestCard>;
        try {
          card = appendSkillRequestCard({ botId: from.id, threadId: fromThreadId, staged });
        } catch (error) {
          rejectStagedSkillWrite(from.id, staged.id);
          throw error;
        }
        appendDecision(DATA_DIR, {
          threadId: fromThreadId,
          requestId: card.requestId,
          botId: from.id,
          botName: from.name,
          tool: "stage_skill",
          summary: card.summary,
          decision: "card-shown",
          source: "skill",
        });
        return json(res, 201, {
          state: "pending",
          stagedId: staged.id,
          name: staged.name,
          action: staged.action,
          gist: staged.gist,
          warnings: staged.warnings,
          summary: card.summary,
        });
      }
      const EXTERNAL = internalCapability.generation === EXTERNAL_RUNTIME_GENERATION;
      const coordinateBots = async (call: CoordinateBotsCall): Promise<{ status: number; body: Record<string, unknown> }> => {
        const refuse = (status: number, error: string, more: Record<string, unknown> = {}) => ({ status, body: { error, ...more } });
        const source = store.groupByThread(internalCapability.threadId);
        if (source && (source.dm || !source.memberIds.includes(internalSender.id))) {
          return refuse(403, "Coordination needs a room you are a member of, or your own conversation.");
        }
        const address = { groupId: source?.id, threadId: internalCapability.threadId, botId: internalSender.id };
        const problem = roomHandoffProblem(address);
        if (problem) return refuse(403, problem);
        if (call.consult && call.reply === "none") return refuse(400, "consult asks a question whose answer comes back to you; leave reply out");
        const groupId = call.groupId ?? source?.id;
        const destination = groupId ? store.group(groupId) : undefined;
        if (groupId && !destination) return refuse(404, "No such room; use list_room_targets.");
        if (destination && destination.id !== source?.id && !outsideLineage.mayReach(address.threadId, destination.threadId)) return refuse(403, OUTSIDE_STAYS_HERE);
        const botIds: string[] = [];
        for (const raw of call.botIds) {
          const resolved = resolveTeammate(store.bots, internalSender, raw, placesElsewhere.explain, (bot) => (CLOUD_TEAM ? lookedAfterBy(bot, teamHost.personName) : null));
          if ("error" in resolved) return refuse(403, resolved.error);
          botIds.push(resolved.id);
        }
        if (new Set(botIds).size !== botIds.length) return refuse(400, "bot_ids name the same teammate twice — send each teammate once");
        // 组织纪律：组员/组长/部门长越级联系在运行时被拒绝，并给出正确对象。
        for (const botId of botIds) {
          const target = store.bot(botId);
          if (!target) continue; // the eligibility loop below reports it
          const refusal = orgReachRefusal(internalSender, target, store.bots, store.groups);
          if (refusal) return refuse(403, refusal);
        }
        const addressedRoom = destination && { id: destination.id, name: destination.name, here: destination.id === source?.id };
        const roomThreadId = destination && (addressedRoom?.here ? address.threadId : destination.threadId);
        const targets = botIds.map(botId => roomHandoffTarget({ groupId: destination?.id, threadId: roomThreadId ?? store.bot(botId)?.threadId ?? "", botId }, address));
        const direct = targets.some(target => !target.groupId), fresh = direct && call.thread === "new";
        const folder = inMyFolderCwd(call.inMyFolder, direct, store.taskByThread(internalSender.id, address.threadId)?.cwd, DATA_DIR);
        if (folder.error) return refuse(400, folder.error);
        if (fresh && !EXTERNAL && internalCapability.openedThreads >= MAX_THREADS_OPENED_PER_TURN) {
          return refuse(429, `You have already opened ${MAX_THREADS_OPENED_PER_TURN} threads this turn, which is the limit. Do not retry — finish your turn and tell the person which threads you still wanted to open, so they can open them or ask you again.`);
        }
        for (const target of targets) {
            // Echo only the id the caller sent, never a bot's name.
          const addressed = store.bot(target.botId);
          const eligibility =
            target.botId === internalSender.id ? "Choose a teammate, not yourself"
            : !addressed ? `No bot with id "${target.botId}" — call list_bots and copy the exact id from the result`
            : addressed.hidden ? `The bot with id "${target.botId}" is no longer available — call list_bots for the ones you can reach`
            : roomHandoffProblem(target, address);
          if (eligibility) return refuse(403, eligibility);
        }
        let approvalGranted = false;
        if (peerReviewRequired(internalSender, address.threadId)) {
          const verdicts = await Promise.all(targets.map(target =>
            requestPeerApproval(approvalBus, internalSender, store.bot(target.botId)!, call.message, call.consult ? "ask_bot" : "delegate_bot", address.threadId)));
          requireActiveInternalCapability();
          const blocked = verdicts.flatMap((verdict, index) => verdict === "allow" ? []
            : [{ botId: targets[index]!.botId, ...peerApprovalFailure(verdict) }]);
          if (blocked.length) return refuse(403,
            blocked.every(failure => failure.approvalOutcome === "deny")
              ? "Denied by user; no work sent."
              : `${blocked.map(failure => failure.error).join("; ")}; no work sent.`,
            { approvals: blocked });
          approvalGranted = true;
        }
        const requestBatchKey = destination ? randomUUID() : undefined, handOnFor = CLOUD_TEAM ? teamConnections.handOnFor(internalCapability.threadId, internalCapability.generation) : null;
        const generation = EXTERNAL ? randomUUID() : internalCapability.generation;
        if (EXTERNAL) {
          const opener = handoffOpener(internalCapability, address.threadId);
          const running = store.projectBotForTask(internalSender.id, address.threadId) ?? internalSender;
          coordinator.beginTurn({ id: generation, address, brief: call.message, level: approvalModeForTurn(running, true, address.threadId), ...(opener ? { opener } : {}) });
        }
        const mode: NonNullable<HandoffOptions["mode"]> = call.consult ? "consult" : call.reply === "none" ? "notify" : "work";
        const reply: NonNullable<HandoffOptions["reply"]> = call.reply === "none" ? "none" : EXTERNAL ? "poll" : "resume";
        const returns = reply === "none" ? "nothing comes back from it" : reply === "poll" ? "read its result with assignment_status" : "its result will resume you";
        const inRoom = targets.filter(target => target.groupId).length, lanes = inRoom > 0 && roomJobs.useLanes(destination!, roomThreadId!, inRoom, mode);
        const receipts: PeerDeliveryReceipt[] = [];
        const refused: string[] = [];
        for (const target of targets) {
          let createdThread: string | undefined;
          const room = target.groupId ? destination : undefined;
          try {
            requireActiveInternalCapability();
            const recipient = store.bot(target.botId);
            if (!recipient) throw new Error("The recipient no longer exists");
            // Work a person's request hands on opens in the receiving bot's chat with them when it may use their own apps.
            const opener = (room ? null : handOnFor) ?? openerFrom(address.threadId);
            // A Chief answers, for the person, the question a teammate it manages waits on in a thread the Chief did not open.
            const forPerson = EXTERNAL || room || fresh || call.answers || mode !== "work" || call.thread === "standing" || !teammatePrompts.actsForPerson(internalSender, internalCapability.threadId) || !canManage(internalSender, recipient) || !threadReadableFrom(internalCapability.threadId)(call.thread) ? undefined : await questionRouting.answerForPerson({ sender: internalSender, senderThreadId: address.threadId, target: recipient, threadId: call.thread, message: call.message });
            if (forPerson) { if (forPerson.outcome === "failed") refused.push(forPerson.detail); receipts.push(forPerson); continue; }
            const continued = room || fresh ? undefined : workThreadFor(store, { botId: target.botId, botName: recipient.name, fromBotId: internalSender.id, fromThreadId: address.threadId, thread: call.thread, notice: mode === "notify",
              answering: coordinator.answersTo(internalCapability.roomHandoffId ?? generation), also: (task) => !CLOUD_TEAM || threadStarters.get(task.threadId) === opener, reach: (task) => outsideLineage.mayReach(address.threadId, task.threadId) });
            const relayed = EXTERNAL || (!call.answers && (room || fresh || mode === "consult")) ? undefined : await questionRouting.relay({ sender: internalSender, senderThreadId: address.threadId,
              senderNode: coordinator.node(internalCapability.roomHandoffId ?? generation), target: recipient, message: call.message, ...(call.answers ? { answers: call.answers } : {}), ...(continued ? { threadId: continued.threadId } : {}),
              ...(internalCapability.delegatedThisTurn ? { sentThisTurn: internalCapability.delegatedThisTurn } : {}) });
            if (relayed) { if (relayed.outcome === "failed") refused.push(relayed.detail); receipts.push(relayed); continue; }
            const lane = room && lanes ? roomJobs.openLane(room, target.threadId, target.botId, internalSender, call.message) : undefined;
            const via = lane ? "lane" : room ? "room" : "direct";
            if (lane?.created) createdThread = lane.threadId;
            if (lane) delegatedLevel.apply(internalSender, internalCapability.threadId, internalCapability.roomHandoffId ?? generation, recipient, lane.threadId);
            if (!room) {
              const opened = { botId: internalSender.id, name: internalSender.name, threadId: address.threadId, at: Date.now() };
              const task = continued ?? (fresh
                ? store.createTask(target.botId, call.title ?? (call.message.replace(/\s+/g, " ").trim().slice(0, 60) || `From ${internalSender.name}`), false, call.projectId, opened, undefined, undefined, folder.cwd)
                : store.createTask(target.botId, `@${internalSender.name} · work`, false, undefined, { ...opened, kind: "work" }, undefined, undefined, folder.cwd));
              if (!task) throw new Error("The recipient no longer exists");
              target.threadId = task.threadId;
              if (!continued) createdThread = task.threadId;
              delegatedLevel.apply(internalSender, internalCapability.threadId, internalCapability.roomHandoffId ?? generation, recipient, target.threadId);
            }
            const routed = lane ? { botId: target.botId, threadId: lane.threadId } : target;
            outsideLineage.carry(address.threadId, routed.threadId);
            const { node, duplicate } = coordinator.enqueue(address, generation, internalCapability.roomHandoffId, routed, call.message, {
              mode, reply, thread: lane || fresh ? "new" : "standing", approvalGranted, rework: call.rework, ...(lane ? {} : { requestBatchKey }),
              ...(call.doneWhen ? { doneWhen: call.doneWhen } : {}),
              ...(call.acceptance ? { acceptance: call.acceptance } : {}),
            });
            usageTrace.link(node.id, node.parentId, { threadId: internalCapability.threadId, turnId: liveTurnByThread.get(internalCapability.threadId) ?? "" }); if (!duplicate) actingPeople.handOn(internalCapability, node);
            if (duplicate && createdThread) store.deleteTask(target.botId, createdThread);
            else if (createdThread) {
              threadStarters.set(createdThread, opener);
              if (fresh && !EXTERNAL) internalCapability.openedThreads += 1;
            }
            createdThread = undefined;
            const title = via === "room" ? undefined : store.taskByThread(node.botId, node.threadId)?.title;
            const finished: Partial<Record<HandoffView["status"], string>> = {
              completed: "it already finished and its result stands; send it with rework=true to run it again",
              failed: "it failed; send it with rework=true to retry", cancelled: "it was cancelled; send it with rework=true to retry",
            };
            const notSent = duplicate && finished[node.status] ? `not sent again: ${finished[node.status]}` : undefined;
            if (notSent) refused.push(notSent);
            receipts.push(peerDeliveryReceipt({
              botId: node.botId,
              botName: recipient.name,
              outcome: notSent ? "failed" : !duplicate || node.status === "queued" ? "queued" : "injected",
              detail: notSent ?? (duplicate
                ? `already sent: it is ${node.status === "queued" ? "queued" : "under way"} and ${returns}`
                : lane
                  ? `runs in its own thread "${lane.title}", in parallel with the other room jobs; its result posts in this room and ${returns}`
                  : title
                    ? `${outsideRoomNote(addressedRoom, via)}sent to "${title}"; it runs after anything still running there`
                    : "handed to the coordinator; the teammate's turn has not started yet"),
              requestId: node.id,
              ...(via === "room" ? {} : { threadId: node.threadId }),
            }));
            if (!duplicate) {
              if (!EXTERNAL) delegatedThisTurn(node.id);
              store.appendMessage(address.threadId, sentRow({ sender: internalSender, recipient, threadId: node.threadId, room: addressedRoom, via, language: threadLanguage(address.threadId),
                reason: call.reason, doneWhen: call.doneWhen ? redactSecretsInText(call.doneWhen) : undefined, title: store.taskByThread(recipient.id, node.threadId)?.title }));
            }
          } catch (error) {
            if (createdThread) store.deleteTask(target.botId, createdThread);
            const said = error instanceof Error ? error.message : String(error);
            refused.push(said);
              // A bot hidden since the call was admitted is not the sender's to see: keep the id, no current name.
            const current = store.bot(target.botId);
            receipts.push(peerDeliveryReceipt({ botId: target.botId, ...(current && !current.hidden ? { botName: current.name } : {}), outcome: "failed", detail: said }));
          }
        }
        const sent = refused.length < receipts.length;
        const lead = destination && sent ? roomJobs.describeRoomJobs(destination, roomThreadId!, receipts,
          { senderId: internalSender.id, returns, lanes, awaited: reply !== "none" }) : "";
        if (EXTERNAL) coordinator.endTurn(generation, { ok: sent, text: sent ? "" : refused.join("; ") });
        const message = reply === "none"
          ? "Sent one way. Nothing comes back and nothing resumes you; continue your turn."
          : reply === "poll"
            ? "Handed to the coordinator. Read each result with assignment_status (id: a receipt's requestId, or rootId for the whole call), long-polling with wait_ms."
            : "End your turn after sending all work. These actual teammates will reply and resume you automatically. Do not poll or wait.";
        return { status: sent ? 200 : 409, body: { receipts, ...(sent ? { message: lead ? `${lead} ${message}` : message } : { error: refused.join("; ") }),
          ...(EXTERNAL && sent ? { rootId: generation } : {}) } };
      };
      if (method === "GET" && path === "/api/internal/assignment-status") {
        const id = url.searchParams.get("id")?.trim() ?? "";
        const fromThreadId = internalCapability.threadId;
        if (!connectorThread(internalSender.id, fromThreadId)) return json(res, 403, { error: "source conversation does not belong to sender" });
        type Row = NonNullable<ReturnType<Coordinator["status"]>>["assignment"];
        const queuedWaiting = (id: string) => { const node = coordinator.node(id); return node?.status === "queued" ? { waiting: queuedStatus(node) } : {}; };
        const shape = (a: Row) => ({
          id: a.id, botId: a.assignee.botId, botName: store.bot(a.assignee.botId)?.name ?? a.assignee.botId, status: a.status,
          ...(a.outcome !== undefined ? { outcome: a.outcome } : {}), ...(a.outcomeDetail !== undefined ? { outcomeDetail: a.outcomeDetail } : {}),
          result: a.result, ...(a.question !== undefined ? { question: a.question } : {}), mode: a.mode, reply: a.reply, ...queuedWaiting(a.id),
          createdAt: a.createdAt, ...(a.startedAt !== undefined ? { startedAt: a.startedAt } : {}), ...(a.finishedAt !== undefined ? { finishedAt: a.finishedAt } : {}),
        });
          // Only this conversation's own tree; a row of another conversation is refused.
        const owned = (a: Row) => coordinator.node(a.rootId)?.threadId === fromThreadId;
        const reachable = (a: Row) => { const target = store.bot(a.assignee.botId); return !target || target.id === internalSender.id || canReach(internalSender, target); };
        if (!id) {
          const outstanding = coordinator.outstandingFor(fromThreadId).flatMap(n => { const row = coordinator.status(n.id)?.assignment; return row && reachable(row) ? [shape(row)] : []; });
          return json(res, 200, { outstanding });
        }
        if (internalCapability.delegatedThisTurn?.has(id)) {
          return json(res, 409, { error: `Assignment ${id} was handed out during this turn. Finish your response now so the teammate can work; its result returns to this conversation and resumes you. Do not check or wait for it until a later turn.` });
        }
        const waitMs = Math.min(Math.max(Number(url.searchParams.get("wait_ms")) || 0, 0), 240_000);
        const deadline = Date.now() + waitMs;
        const settled = new Set(["completed", "failed", "cancelled"]);
        for (;;) {
          requireActiveInternalCapability();
          const status = coordinator.status(id);
          if (!status) return json(res, 404, { error: "unknown assignment id" });
          if (!owned(status.assignment)) return json(res, 403, { error: "that assignment belongs to a different conversation" });
          if (!reachable(status.assignment)) return json(res, 403, { error: "Result withheld: team access changed while the teammate was working" });
          if (settled.has(status.assignment.status) || Date.now() >= deadline) {
            if (EXTERNAL && !status.assignment.parentId) {
              const lanes = new Map<string, { botId?: string; threadId?: string; runId?: string }>();
              for (const item of status.inbox) {
                if (item.deliveredAt !== undefined) continue;
                lanes.set(`${item.ownerBotId}\u0000${item.ownerThreadId}\u0000${item.ownerRunId}`, {
                  ...(item.ownerBotId !== undefined ? { botId: item.ownerBotId } : {}),
                  ...(item.ownerThreadId !== undefined ? { threadId: item.ownerThreadId } : {}),
                  ...(item.ownerRunId !== undefined ? { runId: item.ownerRunId } : {}),
                });
              }
              for (const lane of lanes.values()) coordinator.poll(lane);
            }
            const current = coordinator.status(id) ?? status;
            return json(res, 200, { assignment: shape(current.assignment), children: current.children.map(shape), inbox: current.inbox });
          }
          await new Promise((wake) => setTimeout(wake, 500));
        }
      }
      if (method === "POST" && path === "/api/internal/coordinate-bots") {
        const parsed = z.object({
          groupId: z.string().min(1).max(128).optional(),
          botIds: z.array(z.string().min(1).max(128)).min(1).max(4).refine(ids => new Set(ids).size === ids.length),
          message: z.string().trim().min(1).max(4000),
          reason: z.string().trim().max(200).optional(),
          rework: z.boolean().default(false),
          thread: z.string().trim().min(1).max(128).default("standing"), title: z.string().trim().max(80).refine(fitsOnOneLine).optional(),
          reply: z.enum(["resume", "none"]).default("resume"),
          consult: z.boolean().default(false),
          inMyFolder: z.boolean().optional(),
          done_when: z.string().trim().max(1000).optional(),
          // This route is how a bot's own turn hands work on. A `file` or `human` check only looks at a path or asks
          // the person; a `command` or `http` check would run a shell / fetch a URL with this machine's rights, which
          // is a privilege a bot without a computer surface must not gain by declaring one. Those stay owner-only.
          acceptance: z.object({
            kind: z.enum(["file", "human"]),
            spec: z.string().trim().min(1).max(500),
            timeoutMs: z.number().int().min(100).max(120_000).optional(),
          }).optional(),
          answers: z.string().trim().min(1).max(128).optional(),
        }).safeParse(await readInternalBody());
        if (!parsed.success) return json(res, 400, { error: "Provide 1-4 distinct botIds and a message of 1-4000 characters; thread is standing, new or the id of a thread you opened on that teammate, title one line of at most 80 characters, reply is resume or none, consult is a boolean, done_when at most 1000 characters." });
        const { groupId, botIds, message, reason, rework, thread, title, reply, consult, inMyFolder, done_when: doneWhen, acceptance, answers } = parsed.data;
        const result = await coordinateBots({ groupId, botIds, message, reason: reason || undefined, rework, thread, title: title || undefined, reply, consult, inMyFolder, doneWhen: doneWhen || undefined, ...(acceptance ? { acceptance } : {}), ...(answers ? { answers } : {}) }); refusedHandoffs.settled(internalCapability.threadId, internalSender, botIds, result.status);
        return json(res, result.status, result.body);
      }
      if (method === "GET" && path === "/api/internal/room-targets") {
        const source = store.groupByThread(internalCapability.threadId);
        if (source && (source.dm || !source.memberIds.includes(internalSender.id))) {
          return json(res, 403, { error: "Coordination needs a room you are a member of, or your own conversation." });
        }
        const address = { groupId: source?.id, threadId: internalCapability.threadId, botId: internalSender.id };
        const problem = roomHandoffProblem(address);
        if (problem) return json(res, 403, { error: problem });
        const rooms = store.groups.filter(g => !g.dm).map(g => ({
          id: g.id, name: g.name, workingFolder: g.cwd || null,
          members: g.memberIds.map(id => store.bot(id)).filter(b => b && b.id !== internalSender.id &&
            !roomHandoffProblem({ groupId: g.id, threadId: g.id === source?.id ? address.threadId : g.threadId, botId: b.id }, address))
            .map(b => ({ id: b!.id, name: b!.name, title: b!.title, busy: b!.busy })),
        })).filter(g => g.members.length);
        return json(res, 200, { currentRoom: source ? { id: source.id, name: source.name, workingFolder: source.cwd || null } : null,
          bots: reachablePeers(store.bots, internalSender).map(bot => ({ id: bot.id, name: bot.name, title: bot.title, section: bot.section, busy: bot.busy })),
          rooms, note: "Each bot uses its own environment and permissions. Files are not transferred: pass absolute paths only when accessible to the recipient, otherwise pass the content." });
      }
      if (method === "POST" && path === "/api/internal/retry-thread") {
        const body = await readInternalBody();
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        if (!chiefLevel(from) || from.hidden) return json(res, 403, { error: "only a Chief of Staff can retry a teammate's thread" });
        // `toBotId`/`toThreadId`: the guard above reads bare botId/threadId as the caller's own identity.
        const botId = typeof body.toBotId === "string" ? body.toBotId : "";
        const threadId = typeof body.toThreadId === "string" ? body.toThreadId : "";
        const note = typeof body.note === "string" ? body.note.trim() : "";
        const target = store.bot(botId);
        if (!target || target.id === from.id) return json(res, 404, { error: "no such teammate" });
        if (!canManage(from, target)) {
          return json(res, 403, { error: "that bot is not on this Chief's team — call list_bots for the ones you can reach" });
        }
        if (store.groupByThread(threadId)) return json(res, 400, { error: "that is a room thread — use coordinate_bots in the room instead" });
        const task = store.taskByThread(target.id, threadId);
        if (!task || (CLOUD_TEAM && !teamHost.readableFrom(fromThreadId)(threadId))) return json(res, 404, { error: "no such thread on that bot" });
        if (!outsideLineage.mayReach(fromThreadId, threadId)) return json(res, 403, { error: OUTSIDE_STAYS_HERE });
        requireActiveInternalCapability();
        try {
          await retryThread({ chief: from, bot: target, threadId, note, unattended: isUnattended(from.id, fromThreadId) });
        } catch (error) {
          return json(res, 409, { error: error instanceof Error ? error.message : String(error) });
        }
        store.appendMessage(fromThreadId, {
          role: "bot",
          kind: "activity",
          tool: { name: `Retried ${target.name}'s thread #${task.title}`, ok: true },
          threadRef: { botId: target.id, threadId, title: task.title },
        });
        return json(res, 200, { started: true, message: `${target.name}'s thread #${task.title} is running again. Its result stays in that thread; you are not woken for it — check later with list_threads or session_search if you need to.` });
      }
      if (await dispatchRoutes([createInternalEscalateRoutes({
        readBody: readInternalBody, requireActive: requireActiveInternalCapability,
        report: (reason) => reportEscalation({ kind: "raised", bot: internalSender, threadId: internalCapability.threadId, gate: RAISED_GATE, reason, alreadyNotified: false }),
      })], { req, res, url, path, method, auth, json, readBody })) return;
      // post_to_room appends role "bot", never "user" (which would start a round of real turns), starts no turn, and takes membership from the record.
      if (method === "POST" && path === "/api/internal/post-to-room") {
        const body = await readInternalBody();
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        const owner = connectorThread(from.id, fromThreadId);
        if (!owner) return json(res, 403, { error: "source conversation does not belong to sender" });
        const groupId = String(body.groupId ?? "").trim();
        const message = String(body.message ?? "").trim();
        const attachVoiceNote = body.attachVoiceNote === true;
        if (body.attachVoiceNote !== undefined && typeof body.attachVoiceNote !== "boolean") {
          return json(res, 400, { error: "attachVoiceNote must be true or false" });
        }
        if (!groupId || !message) {
          return json(res, 400, { error: "post_to_room needs group_id (from list_rooms) and message" });
        }
        if ((internalCapability.roomPosts ?? 0) >= MAX_ROOM_POSTS_PER_TURN) {
          return json(res, 429, { error: `You have already posted ${MAX_ROOM_POSTS_PER_TURN} times this turn, which is the limit. Do not retry — finish your turn and say anything further to the user directly.` });
        }
        if (message.length > ROOM_POST_MAX_CHARS) {
          return json(res, 400, {
            error: `a room post is at most ${ROOM_POST_MAX_CHARS} characters — post the short version and keep the detail in your own reply`,
          });
        }
        let room = store.group(groupId);
        if (!room) return json(res, 404, { error: "no such room — call list_rooms and copy the exact id from the result" });
        if (!outsideLineage.mayReach(fromThreadId, room.threadId)) return json(res, 403, { error: OUTSIDE_STAYS_HERE });
        if (room.id === owner.group?.id) {
          return json(res, 409, { error: "you are already speaking in that room — say it in your reply instead" });
        }
        const eligibility = roomPostEligibility(from, room, fromThreadId);
        if (!eligibility.ok) return json(res, eligibility.status, { error: eligibility.error });
        const sameName = roomPostRefusal(body.mentionIds, message, room, (id) => store.bot(id)); if (sameName) return json(res, sameName.status, { error: sameName.error });
        // The budget is read BEFORE any approval card and CHARGED only on the path that actually appends.
        const askBudget = (bot: BotRecord, group: GroupRecord) => {
          const attempt: RoomPostAttempt = {
            botId: bot.id,
            botName: bot.name,
            text: message,
            now: Date.now(),
          };
          const askedAt = owner.group ? undefined : personAskAt.get(fromThreadId);
          const spokeAt = Math.max(lastHumanRoomMessageAt(group) ?? -Infinity, askedAt ?? -Infinity);
          if (Number.isFinite(spokeAt)) attempt.lastHumanAt = spokeAt;
          return decideRoomPost(roomPostBudgets.get(group.id) ?? emptyRoomPostBudget(), attempt);
        };
        // A refusal is stored, an allowance is not: losing a refusal would let a ring re-form one call later.
        const preflight = askBudget(from, room);
        if (!preflight.allowed) {
          roomPostBudgets.set(room.id, preflight.budget);
          return json(res, 429, { error: preflight.message });
        }
        let poster = from;
        if (peerReviewRequired(from, fromThreadId)) {
          // A bot the user asked to be consulted about is consulted here too, or this would be the one way round it.
          const verdict = await requestPeerApproval(
            approvalBus,
            from,
            { id: room.id, name: room.name },
            message,
            "post_to_room",
            fromThreadId,
          );
          requireActiveInternalCapability();
          if (verdict !== "allow") return json(res, 200, peerApprovalFailure(verdict));
          // Re-read both records, so nothing is posted through on a stale decision.
          const freshFrom = store.bot(internalSender.id);
          const freshRoom = store.group(groupId);
          if (!freshFrom || !freshRoom) return json(res, 404, { error: "that bot or room no longer exists" });
          const stillEligible = roomPostEligibility(freshFrom, freshRoom, fromThreadId);
          if (!stillEligible.ok) return json(res, stillEligible.status, { error: stillEligible.error });
          poster = freshFrom;
          room = freshRoom;
        }
        const decision = askBudget(poster, room);
        roomPostBudgets.set(room.id, decision.budget);
        if (!decision.allowed) return json(res, 429, { error: decision.message });
        // Reading the mark keeps its window alive through a turn that only posts; an aged-out mark would hand the next hop to auto-approve.
        const unattended = isUnattended(poster.id, internalCapability.threadId);
        let attachedVoiceNote = false;
        let stagedAttachments: NonNullable<Message["attachments"]> = [];
        let detachParkedAudio: (() => void) | undefined;
        if (attachVoiceNote) {
          const parkedKey = turnAttachmentKey(fromThreadId, liveTurnByThread.get(fromThreadId));
          const parked = turnAttachmentsByTurn.get(parkedKey) ?? [];
          const audio = parked.filter((attachment) => attachment.kind === "audio");
          if (!audio.length) {
            return json(res, 400, { error: "no voice note to attach — call send_voice_note in this turn first" });
          }
          stagedAttachments = audio.map((attachment) => ({
            kind: "audio" as const,
            path: attachment.path,
            mime: attachment.mime,
            ...(attachment.text?.trim() ? { text: redactSecretsInText(attachment.text.trim()) } : {}),
          }));
          attachedVoiceNote = true;
          // Unpark only after the append lands: a persistence failure must leave the clip parked.
          detachParkedAudio = () =>
            turnAttachmentsByTurn.set(
              parkedKey,
              parked.filter((attachment) => attachment.kind !== "audio"),
            );
        }
        const posted = store.appendMessage(room.threadId, {
          role: "bot",
          kind: "text",
          text: message,
          from: { botId: poster.id, name: poster.name, color: poster.color },
          peerPost: unattended ? { unattended: true } : {},
          ...(attachedVoiceNote ? { attachments: stagedAttachments } : {}),
        });
        internalCapability.roomPosts = (internalCapability.roomPosts ?? 0) + 1;
        detachParkedAudio?.();
        store.patchGroup(room.id, { unread: true });
        const chip: Omit<Message, "id" | "at"> = {
          role: "bot",
          kind: "activity",
          tool: { name: serverLine(threadLanguage(fromThreadId), "server.rooms.postedIn", { room: room.name }), ok: true },
          comm: { groupId: room.id, withBotId: poster.id, withName: room.name, withColor: poster.color },
        };
        if (owner.group) chip.from = { botId: poster.id, name: poster.name, color: poster.color };
        store.appendMessage(fromThreadId, chip);
        return json(res, 201, { ok: true, messageId: posted.id, roomName: room.name, attachedVoiceNote });
      }
      // start_thread never activates: a bot must not move what the person is looking at.
      if (method === "POST" && path === "/api/internal/threads") {
        const body = await readInternalBody();
        const from = internalSender;
        const fromThreadId = internalCapability.threadId;
        const owner = connectorThread(from.id, fromThreadId);
        if (!owner) return json(res, 403, { error: "source conversation does not belong to sender" }); if (outsideWorkStaysHere(fromThreadId)) return json(res, 403, { error: "This work came in from outside, so it can't open a new thread. Finish it here." });
        if (
          body.depth !== undefined &&
          (!Number.isInteger(body.depth) || body.depth < 0 || body.depth !== internalCapability.depth)
        ) {
          return json(res, 403, { error: "the recursion depth does not match this turn" });
        }
        const title = String(body.title ?? "").trim();
        const message = String(body.message ?? "").trim();
        if (!title || !message) return json(res, 400, { error: "title and message are required" });
        if (title.length > 80) return json(res, 400, { error: "title must be at most 80 characters" });
        if (!fitsOnOneLine(title)) return json(res, 400, { error: "title must fit on one line" });
        if (internalCapability.openedThreads >= MAX_THREADS_OPENED_PER_TURN) {
          return json(res, 429, { error: `You have already opened ${MAX_THREADS_OPENED_PER_TURN} threads this turn, which is the limit. Do not retry — finish your turn and tell the person which threads you still wanted to open, so they can open them or ask you again.` });
        }
        const toBotId = typeof body.toBotId === "string" && body.toBotId.trim() ? body.toBotId.trim() : from.id;
        const target = store.bot(toBotId);
        if (!target) return json(res, 404, { error: "no such bot" });
        const folder = typeof body.folder === "string" ? body.folder.trim() : "";
        let projectId: string | undefined;
        if (folder) {
          const project = (target.projects ?? []).find(
            (candidate) => candidate.id === folder || candidate.name.trim().toLowerCase() === folder.toLowerCase(),
          );
          if (!project) {
            const names = (target.projects ?? []).map((candidate) => candidate.name).join(", ");
            return json(res, 400, { error: `@${target.name} has no folder named "${folder}"${names ? ` — the folders are: ${names}` : " — it has no folders; leave folder out"}` });
          }
          projectId = project.id;
        }
        const sourceTitle = owner.group ? owner.group.name : (store.taskByThread(from.id, fromThreadId)?.title ?? "");
        const picked = body.modelSelection === undefined ? null : checkedModelSelection(body.modelSelection, undefined, true); const refused = !picked ? null : target.id !== from.id ? "model_selection is only for threads on yourself" : !picked.ok ? picked.error : validateModelProposal(picked.selection, from); if (refused) return json(res, 400, { error: refused });
        if (target.id === from.id) { const selfRefused = selfThreadRefusal({ handoff: Boolean(internalCapability.roomHandoffId), requestLine: store.activePath(fromThreadId).findLast((line) => line.role === "user" && line.kind === "text") }); if (selfRefused) return json(res, 409, { error: selfRefused });
          const inherited = picked?.ok ? { modelSelection: picked.selection, approvalMode: undefined } : parentThreadModel(from.id, fromThreadId);
          const task = store.createTask(from.id, title, false, projectId, { botId: from.id, name: from.name, at: Date.now() }, inherited.approvalMode, inherited.modelSelection);
          if (!task) return json(res, 500, { error: "couldn't create that thread" });
          threadStarters.set(task.threadId, (CLOUD_TEAM ? teamConnections.handOnFor(internalCapability.threadId, internalCapability.generation) : null) ?? openerFrom(fromThreadId));
          internalCapability.openedThreads += 1;
          const chip: Omit<Message, "id" | "at"> = {
            role: "bot",
            kind: "activity",
            tool: { name: serverLine(threadLanguage(fromThreadId), "server.rooms.openedThread", { title: task.title }), ok: true },
            threadRef: { botId: from.id, threadId: task.threadId, title: task.title },
          };
          if (owner.group) chip.from = { botId: from.id, name: from.name, color: from.color };
          store.appendMessage(fromThreadId, chip);
          // Mark the bot's own words, so a later turn never mistakes the request for the person's.
          const opening = `[Thread you opened yourself${sourceTitle ? ` from #${sourceTitle}` : ""}. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\n${message}`;
          const outcome = await startOrQueueOpenedThread(from.id, task.threadId, opening, isUnattended(from.id, fromThreadId), withPerson(turnOrigin(internalCapability), actingPeople.requester(internalCapability.threadId, internalCapability.generation)));
          return json(res, 201, {
            threadId: task.threadId,
            title: task.title,
            botId: from.id,
            botName: from.name,
            self: true,
            limit: maxConcurrentBotThreads(cfg, botThreadsHost(cloudPlanTier.starter())),
            ...outcome,
          });
        }
        const result = await coordinateBots({ botIds: [target.id], message, rework: false, thread: "new", reply: "resume", consult: false, title, projectId });
        return json(res, result.status, result.body);
      }
      if (method === "POST" && path === "/api/internal/create-bot") {
        const body = await readInternalBody();
        const chief = internalSender;
        const fromThreadId = internalCapability.threadId;
        const owner = connectorThread(chief.id, fromThreadId);
        if (!owner) {
          return json(res, 403, { error: "source conversation does not belong to sender" });
        }
        if (!chiefLevel(chief)) {
          return json(res, 403, { error: "only a section's Chief of Staff can create operator bots" });
        }
        if (internalCapability.createdBots >= MAX_CREATED_BOTS_PER_TURN) {
          return json(res, 429, { error: `You can create at most ${MAX_CREATED_BOTS_PER_TURN} bots in one turn. Use the team you have before adding more.` });
        }
        if (store.bots.length >= MAX_WORKSPACE_BOTS) {
          return json(res, 409, { error: `this workspace is limited to ${MAX_WORKSPACE_BOTS} bots` });
        }
        const name = String(body.name ?? "").trim();
        const role = String(body.role ?? "").trim();
        const instructions = String(body.instructions ?? "").trim();
        if (!name || !role || !instructions) {
          return json(res, 400, { error: "name, role, and instructions are required" });
        }
        if (name.length > 80) return json(res, 400, { error: "name must be at most 80 characters" });
        if (role.length > 120) return json(res, 400, { error: "role must be at most 120 characters" });
        // Both fields are quoted into every other room member's system prompt, one line each.
        if (!fitsOnOneLine(name)) return json(res, 400, { error: "name must fit on one line" });
        if (!fitsOnOneLine(role)) return json(res, 400, { error: "role must fit on one line" });
        if (instructions.length > MAX_CREATED_BOT_INSTRUCTIONS) {
          return json(res, 400, { error: `instructions must be at most ${MAX_CREATED_BOT_INSTRUCTIONS} characters; these are ${instructions.length}. Shorten them to what this bot does and how it works, or create it with propose_team_setup, where soul takes up to ${BOT_PROFILE_LIMITS.soul} bytes.` });
        }
        let selection: ModelSelection;
        if (body.modelSelection === undefined) {
          selection = await defaultSelection();
        } else {
          const checked = checkedModelSelection(body.modelSelection, undefined, true);
          if (!checked.ok) return json(res, checked.status, { error: checked.error });
          selection = checked.selection;
        }
        if (hostedModels && !hostedModels.allows(selection)) return json(res, 400, { error: hostedModels.error() });
        let cwd: string | undefined;
        if (body.cwd !== undefined) {
          const checkedCwd = validateBotCwd(body.cwd);
          if (!checkedCwd.ok) return json(res, 400, { error: checkedCwd.error });
          cwd = checkedCwd.cwd ?? undefined;
        }
        // Discovery can yield; check current authority and capacity again before writing.
        if (store.bot(chief.id) !== chief || chief.hidden || !chiefLevel(chief) || !connectorThread(chief.id, fromThreadId)) {
          return json(res, 403, { error: "only an active Chief of Staff can create operator bots" });
        }
        if (internalCapability.createdBots >= MAX_CREATED_BOTS_PER_TURN) {
          return json(res, 429, { error: `You can create at most ${MAX_CREATED_BOTS_PER_TURN} bots in one turn. Use the team you have before adding more.` });
        }
        if (store.bots.length >= MAX_WORKSPACE_BOTS) return json(res, 409, { error: `this workspace is limited to ${MAX_WORKSPACE_BOTS} bots` });
        const duplicate = store.bots.find(
          (candidate) =>
            !candidate.hidden &&
            sectionKey(candidate.section) === sectionKey(chief.section) &&
            candidate.name.trim().toLowerCase() === name.toLowerCase(),
        );
        if (duplicate) {
          return json(res, 409, { error: `@${duplicate.name} already exists in this section; use list_bots` });
        }
        const summary = instructions.split("\n").find((line) => line.trim())?.trim() ?? "";
        const setup = {
          botId: chief.id,
          threadId: fromThreadId,
          canCommit: () => internalCapabilityIsActive(internalCapability),
          ...(owner.group ? { from: { botId: chief.id, name: chief.name, color: chief.color } } : {}),
          plan: {
            reason: `Add @${name} (${role}) to the team.`,
            operations: [{
              action: "create",
              key: "create_bot",
              fields: {
                name,
                title: role,
                description: summary.length > 200 ? `${summary.slice(0, 199).trimEnd()}…` : summary,
                soul: instructions,
                modelSelection: selection,
                ...(cwd !== undefined ? { cwd } : {}),
              },
            }],
          },
        };
        const proposed = await teamSetupRequests.submit(setup);
        if (proposed.state === "applied" || proposed.state === "pending") {
          internalCapability.createdBots += 1;
          appendDecision(DATA_DIR, { threadId: fromThreadId, requestId: proposed.requestId, botId: chief.id,
            tool: "create_bot", summary: proposed.detail, decision: proposed.state === "applied" ? "auto-approved" : "card-shown",
            source: "appliedBy" in proposed ? proposed.appliedBy : "profile" });
        }
        if (proposed.state === "pending") return json(res, 201, proposed);
        const createdId = "result" in proposed ? proposed.result.bots.find((bot) => bot.action === "created")?.id : undefined;
        const created = createdId ? store.bot(createdId) : undefined;
        if (!created) return json(res, 201, proposed);
        return json(res, 201, {
          ...proposed,
          id: created.id,
          name: created.name,
          title: created.title,
          section: created.section || "General",
          model: created.modelSelection.model,
          modelSelection: created.modelSelection, ...(botNameClash.warning(created.name) ? { warning: botNameClash.warning(created.name) } : {}),
        });
      }
      if (method === "POST" && (path === "/api/internal/create-room" || path === "/api/internal/manage-room")) {
        const body = await readInternalBody();
        const chief = store.bot(internalCapability.botId)!;
        if (chief.hidden || !chiefLevel(chief) || !connectorThread(chief.id, internalCapability.threadId)) {
          return json(res, 403, { error: "only an active section Chief of Staff can manage rooms" });
        }
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return json(res, 400, { error: "room request must be a JSON object" });
        }
        if (peerReviewRequired(chief, internalCapability.threadId)) {
          return json(res, 403, { error: "peer approval is required; ask the user to make this room change" });
        }
        // A Chief gathers only bots it can reach; which department a room is filed in is the person's choice.
        const allowedIds = new Set([chief.id, ...reachablePeers(store.bots, chief).map((bot) => bot.id)]);
        const allowedRoster = (ids: string[]) => ids.includes(chief.id) && ids.every((id) => allowedIds.has(id));
        if (body.section !== undefined && (typeof body.section !== "string" || sectionKey(body.section) !== sectionKey(chief.section))) {
          return json(res, 403, { error: "rooms stay in your own department; ask the person to move them" });
        }
        if (path === "/api/internal/create-room") {
          if ((internalCapability.createdRooms ?? 0) >= 4) {
            return json(res, 429, { error: "you can create at most 4 rooms in one turn" });
          }
          const parsed = z.object({
            fromBotId: z.string().optional(), fromThreadId: z.string().optional(),
            name: z.string().trim().min(1).max(100), memberIds: z.array(z.string()).min(1).max(100),
            section: z.string().optional(), bulletin: z.string().max(12_000).optional(),
          }).strict().safeParse(body);
          if (!parsed.success) return json(res, 400, { error: "provide a room name, memberIds, and optional bulletin (at most 12000 characters)" });
          const memberIds = [...new Set([chief.id, ...parsed.data.memberIds])];
          if (!allowedRoster(memberIds)) {
            return json(res, 403, { error: "include yourself and only active bots you can reach (list_bots)" });
          }
          const group = createChannel({
            name: redactSecretsInText(parsed.data.name), memberIds, section: chief.section,
            setup: {
              bulletin: redactSecretsInText(parsed.data.bulletin ?? ""),
              defaultResponder: deciderReady(cfg, "roomRouting") ? { kind: "auto", fallbackBotId: chief.id } : { kind: "member", botId: chief.id },
            },
          });
          internalCapability.createdRooms = (internalCapability.createdRooms ?? 0) + 1;
          return json(res, 201, { id: group.id, name: group.name, section: group.section || "General", memberIds: group.memberIds, memberCount: group.memberIds.length });
        }
        const parsed = z.object({
          fromBotId: z.string().optional(), fromThreadId: z.string().optional(),
          roomId: z.string(), action: z.enum(["add_members", "remove_members", "set_members", "rename", "set_bulletin", "new_thread"]),
          memberIds: z.array(z.string()).min(1).max(100).optional(),
          name: z.string().trim().min(1).max(100).optional(), bulletin: z.string().max(12_000).optional(),
        }).strict().safeParse(body);
        if (!parsed.success) return json(res, 400, { error: "provide roomId and a supported room action; section moves are user-only" });
        const room = store.group(parsed.data.roomId);
        if (!room || room.dm || sectionKey(room.section) !== sectionKey(chief.section) || !allowedRoster(room.memberIds)) {
          return json(res, 403, { error: "you can only manage rooms you belong to in your own department, whose members you can all reach; no bot needs adding to get work, since coordinate_bots reaches bots outside the room directly" });
        }
        const { action, memberIds, name, bulletin } = parsed.data;
        if (cloudGuestDriven(internalCapability.threadId)) {
          if (action !== "set_bulletin" || bulletin === undefined) return json(res, 403, { error: OUTSIDE_STAYS_HERE });
          const proposed = outsideWrites.submitBulletin(chief, internalCapability.threadId, room, redactSecretsInText(bulletin));
          return json(res, proposed.status, proposed.body);
        }
        if (action === "new_thread") {
          const opened = openRoomThread({ store, turn: internalCapability, room, name, savingCredential: phoneSecretSubmissions.hasGroup(room.id) });
          return json(res, opened.status, opened.body);
        }
        const patch: Record<string, unknown> = {};
        if (action === "rename") {
          if (name === undefined) return json(res, 400, { error: "rename requires a name" });
          patch.name = redactSecretsInText(name);
        } else if (action === "set_bulletin") {
          if (bulletin === undefined) return json(res, 400, { error: "set_bulletin requires bulletin text; use an empty string to clear it" });
          patch.bulletin = redactSecretsInText(bulletin);
        } else {
          if (!memberIds || memberIds.some((id) => !allowedIds.has(id))) {
            return json(res, 403, { error: "memberIds must name only yourself or active bots you can reach (list_bots)" });
          }
          const next = action === "add_members" ? [...new Set([...room.memberIds, ...memberIds])]
            : action === "remove_members" ? room.memberIds.filter((id) => !memberIds.includes(id)) : memberIds;
          if (!allowedRoster(next)) return json(res, 403, { error: "keep yourself in the room; only the user can remove its managing Chief" });
          patch.memberIds = next;
        }
        const updated = updateChannel(room.id, patch);
        return json(res, 200, { ok: true, memberIds: updated.memberIds, memberCount: updated.memberIds.length, message: `Updated room “${updated.name}”.` });
      }
      if (await dispatchRoutes([createInternalMcpRoutes({
        ...mcpServerDeps(internalSender, internalCapability.threadId, internalCapability.generation), readBody: readInternalBody,
      })], { req, res, url, path, method, auth, json, readBody })) return;
      if (await dispatchRoutes([createInternalCredentialRequestRoutes({ readBody: readInternalBody, request: (body) => secretCards.requestCredential(internalSender, internalCapability.threadId, body) })], { req, res, url, path, method, auth, json, readBody })) return;
      if (await dispatchRoutes([createInternalSignInRoutes({
        readBody: readInternalBody,
        request: (site, reason) => requestSignIn(internalSender, internalCapability.threadId, site, reason),
      })], { req, res, url, path, method, auth, json, readBody })) return;
      if (method === "POST" && path === "/api/internal/fill-login") {
        const body = await readInternalBody();
        const outcome = await fillLoginForTurn(internalSender, internalCapability, body.username, body.submit);
        // A turn stopped while the page was filled receives no answer.
        requireActiveInternalCapability();
        return json(res, 200, outcome);
      }
      if (method === "POST" && path === "/api/internal/voice-note") {
        const body = await readInternalBody();
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) return json(res, 400, { error: "text required" });
        if (text.length > 1000) return json(res, 413, { error: "voice notes are limited to 1000 characters" });
        // Advertisement is presentation only: re-check the capability here.
        const voiceBot = botForThread(internalSender.id, internalCapability.threadId) ?? internalSender;
        if (voiceBot.voiceNotes === false) {
          return json(res, 403, { error: "voice notes are turned off for this bot" });
        }
        try {
          const audio = await tts.speak(cfg, text, voiceBot.voice);
          // Synthesis can outlive its turn: re-check before saving, so the clip never parks onto a later turn.
          requireActiveInternalCapability();
          const turnId = liveTurnByThread.get(internalCapability.threadId);
          if (!turnId) {
            return json(res, 409, { error: "this turn has not started yet or already ended" });
          }
          const saved = saveAudio(Buffer.from(audio.bytes), audio.mime);
          // Speech is billed by the character, not by tokens: book the length the vendor charged for.
          bookTurnUsage({
            botId: voiceBot.id, botName: voiceBot.name, threadId: internalCapability.threadId,
            instanceId: "tts", driverKind: "tts",
            model: tts.billingModel(cfg),
            input: 0, output: 0, unit: "character", units: tts.billingUnits(cfg, text), costUsd: null,
            trigger: turnTriggers.get(internalCapability.threadId) ?? { kind: "owner" },
          }, false);
          const key = turnAttachmentKey(internalCapability.threadId, turnId);
          const current = turnAttachmentsByTurn.get(key) ?? [];
          current.push({ kind: "audio", path: saved.path, mime: saved.mime, text });
          turnAttachmentsByTurn.set(key, current);
          return json(res, 201, { attached: true });
        } catch (error) {
          if (error instanceof tts.NoVoiceConfigured) return json(res, 409, { error: error.message });
          const status = (error as { status?: number }).status;
          if (typeof status === "number" && status >= 400 && status < 500) {
            return json(res, status, { error: error instanceof Error ? error.message : "voice note failed" });
          }
          throw error;
        }
      }
      if (method === "POST" && path === "/api/internal/generate-media") {
        const body = await readInternalBody();
        // The switch is re-read here: turning pictures or clips off wins over a tool the model still remembers.
        requireActiveInternalCapability();
        const kind = body.kind === "video" ? "video" as const : "image" as const;
        const result = await mediaGenerator.generate({
          kind,
          prompt: typeof body.prompt === "string" ? body.prompt : "",
          ...(typeof body.size === "string" ? { size: body.size } : {}),
          ...(typeof body.durationSeconds === "number" ? { durationSeconds: body.durationSeconds } : {}),
          ...(typeof body.ratio === "string" ? { ratio: body.ratio } : {}),
          ...(typeof body.image === "string" ? { image: body.image } : {}),
        });
        if (result.ok) {
          // One picture is one image; a clip is billed by the second it actually asked for, never a guessed default.
          const media = mediaSettings(cfg);
          const video = kind === "video";
          bookTurnUsage({
            botId: internalCapability.botId, botName: internalSender.name, threadId: internalCapability.threadId,
            instanceId: video ? "video" : "image", driverKind: video ? "video" : "image",
            // A picture's or clip's usage row names the model that was actually asked, not whichever model the settings show now.
            model: result.attachment.model ?? (video ? media.video.model : media.image.model),
            input: 0, output: 0, unit: video ? "second" : "image",
            units: video ? (typeof body.durationSeconds === "number" ? body.durationSeconds : 0) : 1,
            costUsd: null,
            trigger: turnTriggers.get(internalCapability.threadId) ?? { kind: "owner" },
          }, false);
          // Park it with this turn, so the picture or clip shows up beside the reply like any other attachment.
          const turnId = liveTurnByThread.get(internalCapability.threadId);
          const name = result.attachment.url.split("/").pop() ?? "";
          if (turnId && name) {
            const key = turnAttachmentKey(internalCapability.threadId, turnId);
            const current = turnAttachmentsByTurn.get(key) ?? [];
            current.push(parkGeneratedMedia(kind, result.attachment, join(ATTACHMENTS_DIR, name), name));
            turnAttachmentsByTurn.set(key, current);
          }
        }
        return json(res, 200, result);
      }
      if (method === "POST" && path === "/api/internal/connectors/mcp") {
        const body = await readInternalBody();
        // Re-read the live bot right before relay, so turning Connected Apps off wins over a request authenticated under the old value.
        let currentSender = store.bot(internalCapability.botId);
        if (!currentSender || currentSender.composio === false || !composio.configured(cfg)) {
          return json(res, 403, { error: "connected apps are not enabled for this bot" });
        }
        // Security: a member's own bridge reaches only their own installation, and only in their own turn.
        const actor = teamConnections.relayActor(internalCapability); if (actor.refusal) return json(res, 200, { jsonrpc: "2.0", id: (body as { id?: unknown }).id ?? null, result: { content: [{ type: "text", text: actor.refusal }], isError: true } });
        // Verdict every tools/call frame against connectorTools; a grants record makes every unrecognized shape a deny.
        const call = connectorCallFromFrame(body);
        let serviceSlugs: readonly string[] = [];
        if (call.kind === "unrecognized" && currentSender.connectorTools !== undefined) {
          appendDecision(DATA_DIR, {
            threadId: internalCapability.threadId,
            botId: currentSender.id,
            botName: currentSender.name,
            tool: call.invoked,
            summary: call.reason,
            decision: "auto-denied",
            source: "connector-scope",
            rule: "connectorTools",
          });
          const refusal = connectorUnrecognizedText(call.invoked, call.reason);
          res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
          return res.end(JSON.stringify({
            jsonrpc: "2.0",
            id: (body as { id?: unknown }).id ?? null,
            result: { content: [{ type: "text", text: refusal }], isError: true },
          }));
        }
        if (call.kind === "tools") {
          // Real connected-service slugs, so an underscored service (bland_ai) is not captured by a plain-prefix grant (bland).
          serviceSlugs = await composio.connectedServiceSlugs(cfg, actor.access);
          requireActiveInternalCapability();
          currentSender = store.bot(internalCapability.botId);
          if (!currentSender || currentSender.composio === false || !composio.configured(cfg)) return json(res, 403, { error: "connected apps are no longer enabled for this bot" });
          const verdict = evaluateConnectorTools(call.names, currentSender.connectorTools, serviceSlugs);
          if (!verdict.allowed) {
            for (const denial of verdict.denials) {
              appendDecision(DATA_DIR, {
                threadId: internalCapability.threadId,
                botId: currentSender.id,
                botName: currentSender.name,
                tool: denial.tool,
                summary: denial.service === null
                  ? "tool name does not name a service"
                  : denial.onGrantedService
                    ? "tool is not in this service's grant"
                    : "service is not granted",
                decision: "auto-denied",
                source: "connector-scope",
                rule: denial.service ? "connectorTools." + denial.service : "connectorTools",
              });
            }
            const refusal = connectorRefusalText(verdict.denials);
            res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
            return res.end(JSON.stringify({
              jsonrpc: "2.0",
              id: (body as { id?: unknown }).id ?? null,
              result: { content: [{ type: "text", text: refusal }], isError: true },
            }));
          }
          appendDecision(DATA_DIR, {
            threadId: internalCapability.threadId,
            botId: currentSender.id,
            botName: currentSender.name,
            tool: call.names[0],
            summary: ("allowed " + call.names.join(", ")).slice(0, 240),
            decision: "auto-approved",
            source: "connector-scope",
            rule: verdict.rule,
          });
        }
        const rpc = body && typeof body === "object" && !Array.isArray(body)
          ? (body as { id?: unknown; method?: unknown; params?: unknown })
          : null;
        const rpcParams = rpc?.params && typeof rpc.params === "object" && !Array.isArray(rpc.params)
          ? (rpc.params as { name?: unknown; arguments?: unknown })
          : null;
        const outboundCalls = rpc?.method === "tools/call" && typeof rpcParams?.name === "string"
          ? outboundCallsIn(rpcParams.name, rpcParams.arguments)
          : [];
        const outboundTool = outboundCalls.length ? outboundCalls[0].slug : null;
        const refuseOutbound = (text: string) => {
          res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
          return res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc?.id ?? null, result: { content: [{ type: "text", text }], isError: true } }));
        };
        // An app this bot may not touch is refused outright, never turned into a question for the person.
        const connectorCalls = rpc?.method === "tools/call" && typeof rpcParams?.name === "string"
          ? connectorCallsIn(rpcParams.name, rpcParams.arguments)
          : [];
        if (proactive.fence.refusesConnectorCall(currentSender, internalCapability.threadId, body)) return refuseOutbound(READ_AND_DRAFT_REFUSAL);
        const scopeRefusal = managedPolicy.appsCallRefusal(connectorCalls, serviceSlugs) ?? await teamConnections.callRefusal(internalCapability, connectorCalls); if (scopeRefusal) return refuseOutbound(scopeRefusal);
        const access = connectorAccessDecision(currentSender.connectorScopes, connectorCalls, serviceSlugs);
        if (!access.ok) {
          const described = describeTool(access.slug);
          const appName = described.app ?? access.toolkit;
          appendDecision(DATA_DIR, {
            threadId: internalCapability.threadId, botId: currentSender.id, botName: currentSender.name,
            tool: access.slug, decision: "auto-denied", source: "connector-scope", rule: `scope:${access.toolkit}:${access.reason}`,
          });
          return refuseOutbound(connectorScopeRefusalText(call, access.reason, currentSender.name, appName, described.label));
        }
        const opaque = connectorCalls.some(call => call.slug === "COMPOSIO_PROXY_EXECUTE");
        if (opaque && currentSender.connectorTools !== undefined) return refuseOutbound("MengBot cannot verify this code against this bot's tool grants. Use a direct app tool.");
        // At Full access a send asks nobody (outbound-hold.ts sets its daily cap). A room turn can run at a Chief's delegated level, which only the room handoff carries.
        const sendsFreely = () => roomTurnLevels.forRequest(internalCapability.threadId, internalCapability.botId,
          () => sourceApprovalMode(internalCapability.botId, internalCapability.threadId)) === "full";
        const fullAccess = outboundTool !== null && sendsFreely();
        const held: OutboundHoldAnswer = outboundTool
          ? await outboundHold.hold({
            bot: currentSender, threadId: internalCapability.threadId, tool: outboundTool, calls: outboundCalls, opaque, fullAccess,
            active: () => internalCapabilityIsActive(internalCapability),
          })
          : { ok: true, approved: false };
        if (!held.ok) return refuseOutbound(held.text);
        const outboundApproved = held.approved;
        if (outboundApproved) requireActiveInternalCapability();
        let dispatchRefusal: string | undefined;
        const refuseDispatch: (text: string) => never = (text) => {
          dispatchRefusal = text;
          throw new Error(text);
        };
        let upstream: Awaited<ReturnType<typeof composio.relayMcp>>;
        try { upstream = await composio.relayMcp(
          cfg,
          body,
          Array.isArray(req.headers["mcp-session-id"])
            ? req.headers["mcp-session-id"][0]
            : req.headers["mcp-session-id"],
          () => {
            requireActiveInternalCapability();
            const fresh = store.bot(internalCapability.botId);
            if (!fresh || fresh.composio === false || !composio.configured(cfg) || managedPolicy.appsCallRefusal(connectorCalls, serviceSlugs)) refuseDispatch("Connected apps were disabled while this call waited.");
            const freshAccess = connectorAccessDecision(fresh.connectorScopes, connectorCalls, serviceSlugs);
            if (!freshAccess.ok || (opaque && fresh.connectorTools !== undefined) ||
                (call.kind === "tools" && !evaluateConnectorTools(call.names, fresh.connectorTools, serviceSlugs).allowed) ||
                (call.kind === "unrecognized" && fresh.connectorTools !== undefined)) {
              refuseDispatch("This bot's connected-app permissions changed. The call was not run.");
            }
            const reservedDrafts = internalCapability.gmailDrafts ??= new Set();
            const nextDrafts = new Set(reservedDrafts);
            const draftReservation = reserveGmailDrafts(connectorCalls, nextDrafts);
            if (draftReservation) refuseDispatch(draftReservation);
            if (outboundTool) {
              try {
                outboundHold.reserve({
                  bot: fresh, threadId: internalCapability.threadId, tool: outboundTool, calls: outboundCalls, opaque,
                  fullAccess: fullAccess && sendsFreely(), approved: outboundApproved,
                });
              } catch (error) {
                refuseDispatch(error instanceof Error ? error.message : String(error));
              }
            }
            for (const key of nextDrafts) reservedDrafts.add(key);
          }, undefined, actor.access,
        ); } catch (error) {
          if (dispatchRefusal) return refuseOutbound(dispatchRefusal);
          throw error;
        }
        const headers: Record<string, string> = {
          "content-type": upstream.contentType,
          "cache-control": "no-store",
        };
        if (upstream.transportSessionId) headers["mcp-session-id"] = upstream.transportSessionId;
        res.writeHead(upstream.status, headers);
        return res.end(Buffer.from(withScopeHint(proactive.fence.confines(internalCapability.threadId) ? recordsAnswer(upstream.bytes, upstream.contentType) : upstream.bytes, upstream.contentType, connectorCalls.map((call) => call.slug))));
      }
      if (path === "/api/internal/computer-control") {
        const botId = url.searchParams.get("botId") ?? "";
        const bot = store.bot(botId);
        if (!bot) return json(res, 404, { error: "no such bot" });
        if (method === "GET") { savedSteps.gateChecked(internalCapability);
          const abort = new AbortController();
          res.once("close", () => { if (!res.writableEnded) abort.abort(); });
          return json(res, 200, await computerCallGate(internalCapability, abort.signal, yourComputerCallFrom(url.searchParams)));
        }
        return json(res, 405, { error: "method not allowed" });
      }
      if (method === "POST" && path === "/api/internal/connectors/request") {
        const body = await readInternalBody();
        const botId = String(body.botId ?? "");
        const threadId = String(body.threadId ?? "");
        const resumeKey = String(body.resumeKey ?? "");
        const items = connectorRequestItems(Array.isArray(body.items) ? body.items : Array.isArray(body.slugs) ? body.slugs : []);
        const slugs = [...new Set(items.map((item) => item.slug))];
        const owner = connectorThread(botId, threadId);
        if (!owner) return json(res, 403, { error: "conversation does not belong to this bot" });
        if (!/^[\w-]{8,100}$/.test(resumeKey)) return json(res, 400, { error: "invalid resume key" });
        if (!items.length || items.length > 12) return json(res, 400, { error: "one to twelve valid connection requests are required" });
        if (!composio.configured(cfg) || owner.bot.composio === false) {
          return json(res, 409, { error: "connected apps are not enabled for this bot" });
        }
        if (owner.bot.connectorScopes) {
          const outside = slugs.find((slug) => !owner.bot.connectorScopes?.apps[slug]);
          if (outside) {
            appendDecision(DATA_DIR, {
              threadId, botId: owner.bot.id, botName: owner.bot.name,
              tool: "COMPOSIO_MANAGE_CONNECTIONS", summary: outside, decision: "auto-denied", source: "connector-scope", rule: `scope:${outside}:app`,
            });
            return json(res, 403, { error: `${owner.bot.name} has not been given access to ${outside}; allow it under the bot's Access settings first` });
          }
        }
        const scopedLine = managedPolicy.appsConnectRefusal(slugs) ?? teamConnections.connectRefusal(internalCapability, slugs); if (scopedLine) return json(res, 409, { error: scopedLine });
        const authConfigNote = await composio.prepareConnectionAuthConfigs(cfg, items);
        const connectionState: Record<string, { connected?: boolean }> = await composio.connectionStatus(cfg, slugs).catch(() => ({}));
        requireActiveInternalCapability();
        const messageIds: string[] = [];
        for (const item of items) {
          const existing = store.messagesFor(threadId).find(
            (message) => message.connector?.resumeKey === resumeKey && message.connector.slug === item.slug
              && (message.connector.alias ?? "").toLowerCase() === (item.alias ?? "").toLowerCase(),
          );
          if (existing) {
            messageIds.push(existing.id);
            continue;
          }
          const toolkit = await composio.toolkitCard(cfg, item.slug);
          requireActiveInternalCapability();
          const connected = connectionState[item.slug]?.connected === true;
          const status = item.alias ? "required" : connected ? "connected" : "required";
          const language = threadLanguage(threadId);
          // The app catalog's own words, when it has some, are English; ours are in the person's language.
          const description = item.alias ? connectorCardDescription(toolkit.label, item.alias, language) : toolkit.blurb || connectorCardDescription(toolkit.label, undefined, language);
          const message = store.appendMessage(threadId, {
            role: "bot",
            kind: "connector",
            text: connectorCardText(toolkit.label, item.alias, language),
            ...(owner.group ? { from: { botId: owner.bot.id, name: owner.bot.name, color: owner.bot.color } } : {}),
            connector: {
              slug: item.slug,
              label: toolkit.label,
              description,
              status,
              resumeKey,
              ...(item.alias ? { alias: item.alias } : {}),
            },
          });
          messageIds.push(message.id);
        }
        maybeResumeConnectors(threadId, resumeKey);
        return json(res, 200, { messageIds, ...(authConfigNote ? { authConfigNote } : {}) });
      }
      return json(res, 404, { error: "unknown internal endpoint" });
    }

    // Prompts and replies never leave their transcripts: this projection carries only ids, relationships, labels and timestamps.
    if (method === "GET" && path === "/api/team-map") {
      const mapped = new Set(store.bots.filter((bot) => !bot.hidden && visible.bot(bot.id)).map((bot) => bot.id));
      const collaborations = store.groups
        .filter(
          (group) =>
            group.dm === true &&
            group.memberIds.length === 2 &&
            group.memberIds.every((botId) => mapped.has(botId)),
        )
        .map((group) => ({
          groupId: group.id,
          botIds: [group.memberIds[0], group.memberIds[1]] as [string, string],
          lastAt: lastRowAt(group.threadId) ?? group.createdAt,
        }))
        .sort((a, b) => b.lastAt - a.lastAt);
      const handoffs = coordinator.liveEdges()
        .filter((edge) =>
          mapped.has(edge.sourceBotId)
          && mapped.has(edge.targetBotId)
          && (!edge.groupId || visible.group(edge.groupId)));
      const links = (state: "queued" | "running") =>
        handoffs.flatMap(({ state: edgeState, ...link }) => edgeState === state ? [link] : []);
      return json(res, 200, {
        collaborations,
        queued: links("queued"),
        running: links("running"),
      });
    }

    if (path === "/api/routines" && method === "GET") {
      return json(res, 200, {
        routines: state.routines!.listRoutines().filter((routine) => routineVisible(routine, visible)),
        runs: routineRunsFor((from, to) => state.routines!.listRuns(from, to), url.searchParams).filter((run) => routineRunVisible(run, visible)),
      });
    }
    const routineResultsRefusal = (body: unknown): string | null =>
      body && typeof body === "object" && typeof (body as { resultsThreadId?: unknown }).resultsThreadId === "string"
        ? cloudThreadRefusal(auth, (body as { resultsThreadId: string }).resultsThreadId) : null;
    if (path === "/api/routines" && method === "POST") {
      const body = await readBody(req);
      const taskCap = unlockStore.tasksCap();
      if (typeof taskCap === "number" && state.routines!.listRoutines().length >= taskCap) {
        return json(res, 409, { error: `你的解锁包含 ${taskCap} 个定时任务，已经用完。升级解锁可以创建更多。`, code: "task_limit" });
      }
      const hidden = hiddenRoutineTarget(body, visible);
      if (hidden) return json(res, 404, { error: hidden });
      const notYours = routineResultsRefusal(body);
      if (notYours) return json(res, 403, { error: notYours });
      const writer = auth.kind === "session" ? actorKey(auth) : CLOUD_NOBODY_KEY;
      const routine = withRoutineWriter(writer, () => state.routines!.create(body));
      if (cloudRoutineAuthors && cloudOwnerSession(auth)) cloudRoutineAuthors.record(routine.id, routine);
      cloudRoutineAuthors?.wrote(routine.id, writer);
      if (ownerOrAdmin(auth)) phones.routineAuthors?.record(routine.id, routine);
      return json(res, 201, { routine });
    }
    if (path === "/api/routines/wake" && method === "GET") {
      return json(res, 200, moveFreeze.frozen() ? { hold: false } : state.routines!.wakeHold());
    }
    let routineMatch = path.match(/^\/api\/routines\/([\w-]+)\/run$/);
    if (routineMatch && method === "POST") {
      const run = state.routines!.runNow(routineMatch[1]);
      if (run && (CLOUD_HOME ? cloudOwnerSession(auth) : ownerOrAdmin(auth))) ownerStartedRoutineRuns.add(run.id);
      return run ? json(res, 201, { run }) : json(res, 404, { error: "no such routine" });
    }
    routineMatch = path.match(/^\/api\/routines\/([\w-]+)$/);
    if (routineMatch && method === "PATCH") {
      const body = await readBody(req);
      const hidden = hiddenRoutineTarget(body, visible);
      if (hidden) return json(res, 404, { error: hidden });
      const notYours = routineResultsRefusal(body);
      if (notYours) return json(res, 403, { error: notYours });
      const authors = cloudRoutineAuthors ?? phones.routineAuthors;
      const before = authors ? state.routines!.listRoutines().find((candidate) => candidate.id === routineMatch![1]) : undefined;
      const wasOwners = Boolean(before && authors?.authored(before.id, before));
      const previous = cloudRoutineAuthors?.writer(routineMatch[1]);
      // A fingerprint that no longer matches means someone else changed what the routine runs; only the owner rewriting its instructions renews it.
      const ownerWriterOnly = CLOUD_OWNER_KEY !== null && previous === CLOUD_OWNER_KEY && !cloudRoutineAuthors?.recorded(routineMatch[1]);
      const ownerAuthors = cloudOwnerSession(auth) && (wasOwners || ownerWriterOnly ||
        (body && typeof body === "object" && "prompt" in body));
      const writer = ownerAuthors && CLOUD_OWNER_KEY ? CLOUD_OWNER_KEY
        : previous === CLOUD_OUTSIDE_KEY && !(body && typeof body === "object" && "prompt" in body) ? previous
        : auth.kind === "session" && (!cloudOwnerSession(auth) || (CLOUD_TEAM && previous === CLOUD_OUTSIDE_KEY)) ? actorKey(auth)
          : previous && !cloudOwnerPerson(previous) ? previous : CLOUD_NOBODY_KEY;
      const routine = withRoutineWriter(writer, () => state.routines!.update(routineMatch![1], body));
      // Anyone else's edit, of any field, makes the routine no longer the owner's until the owner rewrites it; off a Cloud home the same for the desktop owner's phones.
      if (routine) phones.routineEdited(auth, routine, wasOwners || Boolean(body && typeof body === "object" && "prompt" in body));
      if (routine && cloudRoutineAuthors) {
        if (!cloudOwnerSession(auth)) cloudRoutineAuthors.forget(routine.id);
        else if (ownerAuthors) cloudRoutineAuthors.record(routine.id, routine);
        cloudRoutineAuthors.wrote(routine.id, writer);
      }
      return routine ? json(res, 200, { routine }) : json(res, 404, { error: "no such routine" });
    }
    if (routineMatch && method === "DELETE") {
      const removed = state.routines!.remove(routineMatch[1]);
      if (removed) (cloudRoutineAuthors ?? phones.routineAuthors)?.remove(routineMatch[1]);
      return removed ? json(res, 200, { ok: true }) : json(res, 404, { error: "no such routine" });
    }
    if (path === "/api/routine-runs/seen-all" && method === "POST") {
      return json(res, 200, { runs: state.routines!.markAllSeen((run) => routineVisible(run, visible)) });
    }
    const runMatch = path.match(/^\/api\/routine-runs\/([\w-]+)\/(cancel|seen)$/);
    if (runMatch && method === "POST") {
      const run = runMatch[2] === "cancel"
        ? await state.routines!.cancelRun(runMatch[1])
        : state.routines!.markSeen(runMatch[1]);
      return run ? json(res, 200, { run }) : json(res, 404, { error: "no such active run" });
    }

    if (path === "/api/calendar-calls" && method === "GET") {
      return json(res, 200, { calls: state.calendarCalls!.list() });
    }
    if (path === "/api/calendar-calls" && method === "POST") {
      try {
        const body = await readBody(req);
        const conflict = calendarAudienceConflict(body);
        if (conflict) return json(res, 400, { error: conflict });
        return json(res, 201, { call: state.calendarCalls!.create(body) });
      } catch (error) {
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), { status: 400 });
      }
    }
    const calendarCallRoomMatch = path.match(/^\/api\/calendar-calls\/([\w-]+)\/room$/);
    if (calendarCallRoomMatch && method === "POST") {
      const call = state.calendarCalls!.get(calendarCallRoomMatch[1]);
      if (!call) return json(res, 404, { error: "no such scheduled call" });
      if (call.botIds.length < 2) {
        return json(res, 400, { error: "single-bot events open that bot's chat directly" });
      }
      const group = ensureCalendarCallRoom(call);
      return json(res, 200, { group: { ...personRooms.groupForAuth(auth, publicGroupState(group)), messages: store.messagesFor(group.threadId) } });
    }
    const calendarCallMatch = path.match(/^\/api\/calendar-calls\/([\w-]+)$/);
    if (calendarCallMatch && method === "PATCH") {
      if (!state.calendarCalls!.get(calendarCallMatch[1])) return json(res, 404, { error: "no such scheduled call" });
      try {
        const body = await readBody(req);
        const conflict = calendarAudienceConflict(body);
        if (conflict) return json(res, 400, { error: conflict });
        return json(res, 200, { call: state.calendarCalls!.update(calendarCallMatch[1], body) });
      } catch (error) {
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), { status: 400 });
      }
    }
    if (calendarCallMatch && method === "DELETE") {
      return state.calendarCalls!.remove(calendarCallMatch[1])
        ? json(res, 200, { ok: true })
        : json(res, 404, { error: "no such scheduled call" });
    }

    if (method === "GET" && path === "/api/events") {
      const visibleNow = visibleTo(viewer);
      const client: SseClient = {
        res,
        admin: auth.scopes.includes("admin"),
        screens: url.searchParams.get("screens") !== "off",
        backpressured: false,
        viewer, ask: teamOwners.viewer(auth),
        seen: viewer.kind === "all" && !visibleNow.filtersThreads ? { bots: new Set(), groups: new Set() } : {
          bots: new Set(store.bots.filter((bot) => visibleNow.bot(bot.id)).map((bot) => bot.id)),
          groups: new Set(store.groups.filter((group) => visibleNow.group(group.id)).map((group) => group.id)),
        },
        // A comment frame keeps intermediaries from idling the connection; a data frame resets EventSource's own liveness watchdog. Heartbeats carry no id.
        close: openSseHeartbeat(res, {
          everyMs: SSE_HEARTBEAT_MS,
          live: () => !client.sessionId || sessions.isLive(client.sessionId),
          onClose: () => sseClients.delete(client),
        }),
      };
      if (auth.kind === "session") client.sessionId = auth.session.id;
      if (CLOUD_TEAM && auth.kind === "session") client.person = auth.session;
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
        // Honoured by nginx-compatible reverse proxies; harmless elsewhere.
        "x-accel-buffering": "no",
      });

      // EventSource reconnects with a newer Last-Event-ID while the URL keeps an older ?since=: prefer the header, or the stale query replays forever.
      const since =
        cursorSeq(req.headers["last-event-id"]) ??
        cursorSeq(url.searchParams.get("since") ?? undefined);
      // A cursor that fell off the buffer gets no partial replay: it would leave a permanent hole.
      const resumed =
        since !== null &&
        since <= state.lastSeq &&
        replayBuffer.covers(since, state.lastSeq) &&
        // A replay is judged by today's audience and cannot withdraw what an audience change hid: snapshot instead.
        !(viewer.kind === "member" && state.audienceChangedAt > 0 && since <= state.audienceChangedAt);
      res.write(
        `data: ${JSON.stringify({
          kind: "hello",
          cursor: `${STREAM_ID}:${state.lastSeq}`,
          resumed,
        })}\n\n`,
      );
      if (resumed) {
        for (const buffered of replayBuffer) {
          if (buffered.seq <= since || !wants(client, buffered.kind) || (buffered.payload && !teamOwners.reaches(client.ask, buffered.payload)) || !streamFor(client, buffered.person)) continue;
          const frame = CLOUD_TEAM && buffered.kind === "config" && buffered.clientFrame !== null && buffered.payload
            ? teamConfigFrame(client, buffered.seq, buffered.payload, configForAccess as never)
            : buffered.payload
              ? memberFrame(client, buffered.seq, buffered.payload, client.admin ? buffered.frame : buffered.clientFrame)
              : client.admin
                ? buffered.frame
                : buffered.clientFrame;
          if (frame) res.write(frame);
        }
      }

      sseClients.add(client);
      req.socket.setTimeout(0);
      req.on("close", client.close);
      return;
    }

    if (method === "GET" && path === "/api/bot-defaults") {
      const defaults = structuredClone(cfg.newBotDefaults ?? newBotDefaultsSchema.parse({}));
      const selection = await defaultSelection();
      // A template that still names a switched-off provider or model is replaced with one that is on, so the next
      // employee never inherits it. With nothing on, it carries no model and creation resolves one itself.
      const saved = defaults.profile.modelSelection;
      const savedEntry = saved ? cfg.instances?.[saved.instanceId] : undefined;
      if (saved && (savedEntry?.enabled === false || savedEntry?.disabledModels?.includes(saved.model))) {
        const replacement = selection.instanceId && selection.model ? selection : await defaultSelection(null);
        if (replacement.instanceId && replacement.model) defaults.profile.modelSelection = replacement;
        else delete defaults.profile.modelSelection;
      }
      return json(res, 200, { defaults, modelSelection: selection, suggestedName: pickBotName(store.bots.map(bot => bot.name), appLanguage() ?? Intl.DateTimeFormat().resolvedOptions().locale) });
    }
    if (method === "POST" && path === "/api/bot-defaults/skills/preview") {
      const checked = z.object({ source: z.string().min(1).max(2000) }).strict().safeParse(await readBody(req));
      if (!checked.success) return json(res, 400, { error: checked.error.message });
      const input = checked.data;
      const fetched = await fetchSkillFromSource(input.source);
      if ("error" in fetched) return json(res, 422, { error: fetched.error });
      const skills = [];
      for (const skill of fetched.skills) {
        const file = skill.files.find(file => file.path === "SKILL.md" || file.path.endsWith("/SKILL.md"));
        if (!file) continue;
        const parsed = parseSkillMd(file.content);
        if ("error" in parsed) return json(res, 422, { error: parsed.error });
        const skippedWarnings = skill.files.filter(candidate => candidate !== file)
          .map(candidate => `skipped supporting file "${candidate.path}" — v1 imports only SKILL.md`);
        const template = botSkillTemplateSchema.safeParse({ name: parsed.name, description: parsed.description, source: skill.source, text: file.content,
          enabled: false, warnings: [...scanSkillText(file.content), ...skippedWarnings] });
        if (!template.success) return json(res, 422, { error: template.error.message });
        skills.push(template.data);
      }
      return json(res, 200, { skills });
    }
    if (method === "POST" && path === "/api/bot-defaults/avatar") {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "avatar preview must be a JSON object" });
      const profile = parseBotProfilePatch(body.profile, true);
      if (!profile.ok) return json(res, 400, { error: profile.error });
      const checked = avatarGenerationRequestSchema.safeParse({ prompt: body.prompt });
      if (!checked.success) return json(res, 400, { error: checked.error.message });
      const { prompt } = checked.data;
      const generated = await generateAvatarImage(cfg, {
        name: profile.patch.name ?? "", title: profile.patch.title ?? "", description: profile.patch.description ?? "",
      }, prompt);
      return json(res, 200, { dataUrl: `data:${generated.mime};base64,${generated.bytes.toString("base64")}` });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/soul$/);
    if (m && method === "GET") {
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      const soul = bot.soul ?? "";
      const drift = readSoulDrift(bot.id, soul, bot.soulHash ?? "");
      return json(res, 200, {
        soul,
        revision: profileRevision(bot),
        bytes: Buffer.byteLength(soul, "utf8"),
        limit: BOT_PROFILE_LIMITS.soul,
        file: soulFile(bot.id),
        drift: drift.drift,
        ...(drift.drift ? { fileText: drift.fileText } : {}),
      });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/soul\/apply-file$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (body?.expectedRevision !== profileRevision(bot)) {
        return json(res, 409, { error: "This bot's profile changed; reload and look again" });
      }
      const drift = readSoulDrift(bot.id, bot.soul ?? "", bot.soulHash ?? "");
      if (!drift.drift) return json(res, 409, { error: "SOUL.md matches the record; nothing to apply" });
      if (typeof body?.fileText !== "string" || body.fileText !== drift.fileText) {
        return json(res, 409, { error: "SOUL.md changed since you read it; reload and look again" });
      }
      const parsed = parseBotProfilePatch({ soul: drift.fileText });
      if (!parsed.ok) return json(res, 400, { error: parsed.error });
      // store.bot() returns the live record and setSoul mutates it in place: snapshot before the call.
      const beforeProfile = profileSnapshot(bot);
      const updated = store.setSoul(bot.id, parsed.patch.soul ?? "");
      if (!updated) return json(res, 404, { error: "no such bot" });
      recordProfileChange(bot.id, "file", "ui", beforeProfile, profileSnapshot(updated));
      const visible = wireBot(updated);
      broadcast({ kind: "bot", bot: visible });
      return json(res, 200, { bot: visible });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/soul\/discard-file$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (body?.expectedRevision !== profileRevision(bot)) {
        return json(res, 409, { error: "This bot's profile changed; reload and look again" });
      }
      const drift = readSoulDrift(bot.id, bot.soul ?? "", bot.soulHash ?? "");
      if (!drift.drift || typeof body?.fileText !== "string" || body.fileText !== drift.fileText) {
        return json(res, 409, { error: "SOUL.md changed since you read it; reload and look again" });
      }
      writeSoulMirror(bot.id, bot.soul ?? "");
      const updated = store.patchBot(bot.id, { soulDrift: false }) ?? bot;
      const visible = wireBot(updated);
      broadcast({ kind: "bot", bot: visible });
      return json(res, 200, { bot: visible });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/system-prompt$/);
    if (m && method === "GET") {
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      return json(res, 200, previewSystemPrompt(bot));
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/overview$/);
    if (m && method === "GET") {
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      return json(res, 200, await botOverview(bot));
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/history$/);
    if (m && method === "GET") {
      if (!store.bot(m[1])) return json(res, 404, { error: "no such bot" });
      // Profile rows land asynchronously; flush so a client sees its own change.
      await flushProfileHistory(m[1]);
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 100));
      const full = url.searchParams.get("full") === "1";
      const rows = readHistory(m[1], limit).map((row) => {
        if (full || row.field !== "soul") return row;
        const rest: typeof row = { ...row };
        delete rest.before;
        delete rest.after;
        return rest;
      });
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      return json(res, 200, { rows, revision: profileRevision(bot) });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/history\/rollback$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      await flushProfileHistory(m[1]);
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (body?.expectedRevision !== profileRevision(bot)) {
        return json(res, 409, { error: "This bot's profile changed; reload history before undoing" });
      }
      const row = typeof body?.id === "string"
        ? readHistory(bot.id, Number.MAX_SAFE_INTEGER).find((r) => r.id === body.id && r.field === "soul")
        : undefined;
      if (!row || row.field !== "soul" || typeof row.before !== "string") {
        return json(res, 400, { error: "rollback is available for SOUL.md entries only" });
      }
      if (!row.canRestore) {
        return json(res, 400, { error: row.restoreUnavailableReason });
      }
      const parsed = parseBotProfilePatch({ soul: row.before });
      if (!parsed.ok) return json(res, 400, { error: parsed.error });
      const before = profileSnapshot(bot);
      const updated = store.setSoul(bot.id, parsed.patch.soul ?? "");
      if (!updated) return json(res, 404, { error: "no such bot" });
      recordProfileChange(bot.id, "user", "rollback", before, profileSnapshot(updated));
      const visible = wireBot(updated);
      broadcast({ kind: "bot", bot: visible });
      return json(res, 200, { bot: visible });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/cards\/([\w-]+)$/);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json(res, 400, { error: "body must be a JSON object" });
      }
      const bot = requestedTaskBot(m[1], body.threadId);
      const existing = store.messagesFor(bot.threadId).find((msg) => msg.id === m![2]);
      if (!existing?.card) return json(res, 404, { error: "no such card" });
      if (existing.card.requestId) {
        return json(res, 409, { error: "request cards must be answered through the approval endpoint" });
      }
      const cloudRefusal = CLOUD_HOME && body.answered !== undefined && auth.kind === "session" ? cloudCardRefusal(auth) : null;
      if (cloudRefusal) return json(res, 403, { error: cloudRefusal });
      if (Object.keys(body).some((key) => key !== "answered" && key !== "dismissed" && key !== "threadId")) {
        return json(res, 400, { error: "only answered and dismissed may be changed" });
      }
      if (body.answered !== undefined && typeof body.answered !== "string") {
        return json(res, 400, { error: "answered must be a string" });
      }
      if (body.dismissed !== undefined && typeof body.dismissed !== "boolean") {
        return json(res, 400, { error: "dismissed must be true or false" });
      }
      const patched = store.patchMessage(bot.threadId, m[2], {
        card: {
          ...existing.card,
          ...(body.answered !== undefined ? { answered: body.answered } : {}),
          ...(body.dismissed !== undefined ? { dismissed: body.dismissed } : {}),
          ...(body.answered !== undefined ? { answeredBy: cardAnswererFor(auth) } : {}),
        },
      });
      return json(res, 200, { message: patched });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/requests\/([A-Za-z0-9_-]{16,80})(\/interrupt)?$/);
    if (m && ((method === "GET" && !m[3]) || (method === "POST" && m[3]))) {
      const body = method === "GET" ? { threadId: url.searchParams.get("threadId") } : await readBody(req);
      const id = z.string().regex(/^[\w-]+$/);
      const parsed = (method === "GET" ? z.object({ threadId: id }).strict() : z.object({
        threadId: id, messageId: id, expectedActiveLeafId: id.nullable(),
        expectedTurnId: z.string().min(1).max(200).nullable(), expectedExecutionId: id.nullable(),
      }).strict()).safeParse(body);
      if (!parsed.success) return json(res, 400, { error: "A pinned thread and exact request snapshot are required" });
      const threadId = parsed.data.threadId;
      const snapshot = guardedRequestSnapshot(m[1], threadId, m[2]);
      res.setHeader("cache-control", "private, no-store");
      if (method === "GET") return json(res, 200, snapshot);
      assertRequestTarget(snapshot, body);
      const owner = directRequestOwners.get(threadId);
      if (snapshot.phase === "untracked" || !owner || owner.messageId !== snapshot.messageId) {
        return json(res, 409, { error: "This continuation cannot be safely stopped from this interface", code: "guarded_request_untracked" });
      }
      if (snapshot.phase === "settled") throw requestConflict("This request has already settled");
      // No await between comparing the exact lease and revoking it.
      owner.stopped = true;
      handoffs.stoppedByPerson(threadId); personStops.stop(threadId, liveTurns.running(threadId), directTurnDispatchClaims.has(threadId));
      await interruptDirectThread(m[1], threadId);
      return json(res, 200, { ok: true, outcome: "stopped" });
    }

    if (method === "GET" && path === "/api/connectors/catalog") {
      const { cards, source, pagination } = await composio.listToolkits(cfg);
      return json(res, 200, {
        region: appsRegion(),
        configured: composio.configured(cfg),
        mode: composio.connectionMode(cfg),
        setup: composio.connectorSetup(cfg, DESKTOP_MANAGED || CLOUD_HOME !== null),
        source,
        cards,
        ...(pagination ? { pagination } : {}),
      });
    }
    if (method === "GET" && path === "/api/connectors/connected") {
      const availability = composio.connectorAvailability(cfg);
      if (availability !== "configured") {
        return json(res, 200, {
          configured: false,
          credentialStore: availability === "unreadable" ? "unavailable" : "ok",
          services: {},
        });
      }
      const inventory = await composio.connectedServicesInventory(cfg);
      return json(res, 200, {
        configured: true,
        credentialStore: "ok",
        inventoryComplete: inventory.complete,
        services: inventory.services,
      });
    }
    if (method === "GET" && path === "/api/connectors/tools") {
      const availability = composio.connectorAvailability(cfg);
      const highlevelTools = { ...highlevelHost.toolListing(), ...emailHost.toolListing(), ...phones.toolListing() };
      if (availability !== "configured") {
        return json(res, 200, { configured: Object.keys(highlevelTools).length > 0, services: highlevelTools });
      }
      try {
        return json(res, 200, { configured: true, services: { ...await composio.listConnectorTools(cfg), ...highlevelTools } });
      } catch (e) {
        return json(res, 502, { configured: true, services: {}, error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (method === "GET" && path === "/api/connectors") {
      const services = (url.searchParams.get("services") ?? "").split(",").filter(Boolean);
      const availability = composio.connectorAvailability(cfg);
      if (availability !== "configured") {
        return json(res, 200, {
          configured: false,
          credentialStore: availability === "unreadable" ? "unavailable" : "ok",
          services: {},
        });
      }
      const status = await composio.connectionStatus(cfg, services.length ? services : composio.CURATED_SLUGS);
      return json(res, 200, { configured: true, services: status });
    }
    m = path.match(/^\/api\/connectors\/([\w-]+)\/authorize$/);
    if (m && method === "POST") {
      const body = await readBody(req); const refused = managedPolicy.appRefusal(m[1]); if (refused) return json(res, 403, { error: refused, code: "managed_policy" });
      const appRefusal = await appLimitRefusal({ cap: () => mergeCaps(unlockStore.appsCap(), capFromPlan(planCaps(), "apps")), connected: () => composio.connectedServiceSlugs(cfg), slug: m[1] });
      if (appRefusal) return json(res, 409, appRefusal);
      const started = await composio.authorizeService(cfg, m[1], body.alias); void routineHolds?.connections("added"); return json(res, 200, started);
    }
    m = path.match(/^\/api\/connectors\/([\w-]+)\/accounts\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})$/);
    if (m && method === "DELETE") { const removed = await composio.removeAccount(cfg, m[1], m[2]); void routineHolds?.connections("removed"); return json(res, 200, removed); }
    m = path.match(/^\/api\/connectors\/([\w-]+)$/);
    if (m && method === "DELETE") { const removed = await composio.removeService(cfg, m[1]); void routineHolds?.connections("removed"); return json(res, 200, removed); }

    // The browser auth URL goes only to this local UI and is never stored in the transcript.
    m = path.match(/^\/api\/bots\/([\w-]+)\/connector-cards\/([\w-]+)\/(authorize|status|resume|dismiss)$/);
    if (m) {
      const body = method === "POST" ? await readBody(req) : {};
      const threadId = String(method === "GET" ? url.searchParams.get("threadId") ?? "" : body.threadId ?? "");
      const message = connectorMessage(m[1], threadId, m[2]);
      if (!message?.connector) return json(res, 404, { error: "no such connection request" });
      if (isMcpSignInCard(message)) {
        res.setHeader("Cache-Control", "no-store");
        const answer = await mcpSignInCards.route(m[3], method, { auth, req, threadId, message });
        return json(res, answer.status, answer.body);
      }
      const connector = message.connector;
      // Members reach authorize for an MCP server's Sign in card; connecting an app stays an admin's.
      if (m[3] === "authorize" && !auth.scopes.includes("admin")) return json(res, 403, { error: "forbidden: this session lacks the admin scope" });
      if (m[3] === "authorize" && method === "POST") { const refused = managedPolicy.appRefusal(connector.slug); if (refused) return json(res, 403, { error: refused, code: "managed_policy" });
        const alias = composio.normalizeAccountAlias(typeof body.alias === "string" ? body.alias : undefined) ?? connector.alias;
        store.patchMessage(threadId, message.id, { connector: { ...connector, alias, status: "authorizing", error: undefined, dismissed: false } });
        try {
          const started = await composio.authorizeService(cfg, connector.slug, alias); void routineHolds?.connections("added"); return json(res, 200, started);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          store.patchMessage(threadId, message.id, {
            connector: { ...connector, status: "failed", error: detail.slice(0, 180) },
          });
          throw error;
        }
      }
      if (m[3] === "status" && method === "GET") {
        const service = (await composio.connectionStatus(cfg, [connector.slug]))[connector.slug];
        // A different active account must never complete a second-account card; missing alias metadata stays pending.
        const account = connector.alias
          ? service?.accounts?.find((item) => item.alias?.trim().toLowerCase() === connector.alias!.toLowerCase())
          : undefined;
        const state = connector.alias ? {
          connected: /^active$/i.test(account?.status ?? ""),
          pending: /^(initiated|initializing|pending)$/i.test(account?.status ?? ""),
          status: account?.status ?? "not_connected",
        } : service;
        const failed = /failed|expired|revoked|error/i.test(state?.status ?? "");
        const next = {
          ...connector,
          status: state?.connected ? ("connected" as const) : failed ? ("failed" as const) : ("authorizing" as const),
          error: failed ? `Connection ${state?.status ?? "failed"}` : undefined,
        };
        store.patchMessage(threadId, message.id, { connector: next });
        if (state?.connected) maybeResumeConnectors(threadId, connector.resumeKey);
        return json(res, 200, { connected: Boolean(state?.connected), pending: Boolean(state?.pending), status: state?.status });
      }
      if (m[3] === "resume" && method === "POST") {
        const resumed = maybeResumeConnectors(threadId, connector.resumeKey);
        return resumed
          ? json(res, 200, { resumed: true })
          : json(res, 409, { error: "finish connecting every requested app first" });
      }
      if (m[3] === "dismiss" && method === "POST") {
        store.patchMessage(threadId, message.id, { connector: { ...connector, dismissed: true } });
        releaseCardNode(threadId, message.id, "The connection request was dismissed");
        return json(res, 200, { dismissed: true });
      }
      return json(res, 405, { error: "method not allowed" });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/computer$/);
    if (m && method === "GET") {
      const bot = computerPreviewBot(m[1], url);
      if (!bot) return json(res, 404, { error: "no such bot" });
      const surface = url.searchParams.has("threadId") ? await computerPreviewSurface(bot, bot.threadId) : "cloud";
      if (surface !== "cloud") return json(res, 200, { surface, configured: false, backend: bot.cloudBackend === "vps" ? "vps" : "box" });
      const teamComputer = inheritedTeamComputer(bot);
      if (teamComputer) return json(res, 200, { surface, backend: "box", teamComputer: { id: teamComputer.id, name: teamComputer.name }, ...(await boat.boatStatus(cfg, teamComputerOwner(teamComputer.id))) });
      return bot.cloudBackend === "vps"
        ? json(res, 200, { surface, backend: "vps", ...(await vps.vpsComputerStatus(vpsConfigForBot(cfg, bot), bot.id)) })
        : json(res, 200, { surface, backend: "box", ...(await boat.boatStatus(cfg, bot.id)) });
    }
    // The person's take and release; the bot has no verb here, only a sign-in request its card settles.
    m = path.match(/^\/api\/bots\/([\w-]+)\/computer\/control$/);
    if (m) {
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (method === "GET") return json(res, 200, botComputerControlSnapshot(bot.id));
      if (method === "POST") {
        if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          return json(res, 415, { error: "content-type must be application/json" });
        }
        const body = await readBody(req);
        const action = String(body.action ?? "");
        const currentBot = store.bot(bot.id);
        if (!currentBot) return json(res, 404, { error: "no such bot" });
        const controlKey = botComputerControlKey(currentBot);
        const leaseResult =
          body.controlLeaseId === undefined
            ? null
            : controlLeaseIdSchema.safeParse(body.controlLeaseId);
        if (leaseResult && !leaseResult.success) {
          return json(res, 400, { error: "controlLeaseId is invalid" });
        }
        const controlLeaseId = leaseResult?.data;
        if (action === "release") cloudComputerPower.renew(controlKey);
        if (action === "take" && (boatLifecycleBusyBots.has(bot.id) || boatLifecycleBusyBots.has(controlKey))) {
          return json(res, 409, { error: "this bot's cloud computer is being changed — wait before taking control" });
        }
        if (action === "take" && controlLeaseId) {
          const result = computerControl.acquireLease(controlKey, controlLeaseId);
          return json(res, 200, {
            ...result.snapshot,
            owned: result.owned,
            acquired: result.acquired,
          });
        }
        if (action === "release" && controlLeaseId) {
          const result = computerControl.releaseLease(controlKey, controlLeaseId);
          return json(res, 200, { ...result.snapshot, released: result.released });
        }
        if (action === "check" && controlLeaseId) {
          return json(res, 200, { ...computerControl.snapshot(controlKey), owned: computerControl.ownsLease(controlKey, controlLeaseId) });
        }
        if (action === "take") return json(res, 200, computerControl.take(controlKey));
        if (action === "release") return json(res, 200, computerControl.release(controlKey));
        return json(res, 400, { error: "action must be take, release, or check" });
      }
      return json(res, 405, { error: "method not allowed" });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/computer\/viewer-close$/);
    if (m && method === "POST") {
      const bot = computerPreviewBot(m[1], url);
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const closedViewers = auth.kind === "session" ? desktopViewer.closeForOwner(auth.session.id, bot.id) : 0;
      if (bot.cloudBackend === "vps") return json(res, 200, vps.closeVpsDesktopTunnel(bot.id));
      return json(res, 200, { closed: closedViewers > 0 });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/computer\/(provision|join|sleep|exec|screenshot|remove)$/);
    if (m && method === "POST") {
      const botId = m[1];
      const previewOnly = m[2] === "screenshot" || m[2] === "join";
      const bot = previewOnly ? computerPreviewBot(botId, url) : store.bot(botId);
      if (!bot) return json(res, 404, { error: "no such bot" });
      const threadPreview = previewOnly && url.searchParams.has("threadId");
      if (threadPreview && await computerPreviewSurface(bot, bot.threadId) !== "cloud") {
        return json(res, 409, { error: "This conversation is not using the cloud computer" });
      }
      // JSON only makes every computer mutation a non-simple request: a hostile page cannot submit it with a form.
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      if (m[2] === "join" && bot.cloudBackend === "vps") {
        for (let pending; (pending = vpsJoinRequests.get(botId));) await pending;
      }
      const remoteProvider: RemoteComputerProvider = bot.cloudBackend === "vps" ? "vps" : "box";
      if (computerProviderConfigTransitions.has(remoteProvider)) {
        return json(res, 409, { error: providerTransitionMessage(remoteProvider) });
      }
      if (boatLifecycleBusyBots.has(botId)) {
        return json(res, 409, { error: "this bot's cloud computer is being changed — wait for it to finish" });
      }
      const teamComputer = inheritedTeamComputer(bot);
      if (teamComputer) {
        const key = teamComputerOwner(teamComputer.id);
        if (boatLifecycleBusyBots.has(key)) return json(res, 409, { error: "This team computer is being changed; wait for it to finish" });
        if (m[2] === "provision" || m[2] === "remove") return json(res, 409, { error: "Manage this shared computer from the Team map" });
        if (m[2] === "exec") return json(res, 409, { error: "Use the bot's scoped computer tools for this shared desktop" });
        if (m[2] === "join" && !computerControl.snapshot(key).held) return json(res, 409, { error: "Take control before opening this shared desktop" });
        if (m[2] === "screenshot") {
          res.setHeader("cache-control", "private, no-store");
          try { return json(res, 200, await computerPreviews.capture(key, () => boat.screenshotBoat(cfg, key))); }
          finally { cloudComputerPower.used(key); }
        }
        const release = m[2] === "sleep" ? claimTeamComputerLifecycle(teamComputer) : claimBotComputerLifecycle(key, true);
        try {
          if (m[2] === "join") return json(res, 200, await boat.joinReadyBoat(cfg, key));
          return json(res, 200, await boat.sleepBoat(cfg, key));
        } finally { release(); if (m[2] !== "sleep") cloudComputerPower.used(key); }
      }
      if (bot.cloudBackend === "vps") {
        if (m[2] === "screenshot") {
          res.setHeader("cache-control", "private, no-store");
          return json(res, 200, await computerPreviews.capture(botId, () => vps.vpsComputerScreenshot(vpsConfigForBot(cfg, bot), botId)));
        }
        const releaseComputerLifecycle = claimBotComputerLifecycle(botId, m[2] === "join");
        // Settles only after the lane is released, so a waiter can claim it.
        let joinSettled: (() => void) | undefined;
        if (m[2] === "join") vpsJoinRequests.set(botId, new Promise(resolve => { joinSettled = resolve; }));
        try {
          if (m[2] === "exec") {
            return json(res, 409, { error: "the VPS console is available to the bot through its scoped computer tools" });
          }
          if (m[2] === "provision" && bot.computer !== "cloud" && !bot.autoStartVps) {
            return json(res, 409, { error: "Auto may start this VPS only after Start VPS automatically is enabled" });
          }
          if ((m[2] === "sleep" || m[2] === "remove") && (bot.busy || activeVpsThreads.has(botId))) {
            return json(res, 409, { error: "the VPS computer is being used by this bot — interrupt the turn first" });
          }
          if (m[2] === "join") {
            const remote = auth.kind !== "loopback";
            const result = await vps.vpsComputerJoin(vpsConfigForBot(cfg, bot), botId, undefined, remote);
            return json(res, 200, { ...result, joinUrl: remote
              ? desktopViewerUrl(`vps/${botId}`, bot.threadId) : result.joinUrl });
          }
          const action = m[2] === "provision" ? "provision" : m[2] === "remove" ? "remove" : "stop";
          return json(res, 200, await vps.vpsComputerAction(action, vpsConfigForBot(cfg, bot), botId));
        } finally {
          releaseComputerLifecycle();
          if (joinSettled) {
            vpsJoinRequests.delete(botId);
            joinSettled();
          }
        }
      }
      const activeBoatTurn = botHasActiveTurn(botId);
      if (["provision", "sleep"].includes(m[2]) && activeBoatTurn) {
        return json(res, 409, {
          error: CLOUD_COMPUTER_BUSY_ERROR,
        });
      }
      let boatCommand: string | undefined;
      if (m[2] === "exec") {
        const body = await readBody(req);
        boatCommand = String(body?.command ?? "");
        if (boatCommand.length > boat.MAX_REMOTE_COMMAND_LENGTH) {
          return json(res, 400, {
            error: `command is too long (maximum ${boat.MAX_REMOTE_COMMAND_LENGTH} characters)`,
          });
        }
      }
      if (bot.computer !== "cloud" && !threadPreview) {
        return json(res, 409, {
          error: "Choose Cloud computer before changing or opening this cloud computer. Auto only checks existing computer state.",
        });
      }
      if (m[2] === "remove") {
        return json(res, 409, { error: "a cloud computer has no container to remove — put it to sleep instead" });
      }
      if (m[2] === "screenshot") {
        res.setHeader("cache-control", "private, no-store");
        try { return json(res, 200, await computerPreviews.capture(botId, () => boat.screenshotBoat(cfg, botId))); }
        finally { cloudComputerPower.used(botId); }
      }
      const releaseComputerLifecycle = claimBotComputerLifecycle(botId, m[2] === "join");
      try {
        switch (m[2]) {
          case "provision":
            return json(res, 200, await boat.provisionBoat(cfg, botId, bot.name));
          case "join":
            return json(res, 200, await (activeBoatTurn || (threadPreview && bot.computer !== "cloud") ? boat.joinReadyBoat(cfg, botId) : boat.joinBoat(cfg, botId)));
          case "sleep":
            return json(res, 200, await boat.sleepBoat(cfg, botId));
          case "exec":
            return json(res, 200, await boat.execOnBoat(cfg, botId, boatCommand ?? ""));
        }
      } finally {
        releaseComputerLifecycle();
        if (m[2] !== "sleep") cloudComputerPower.used(botId);
      }
    }

    return json(res, 404, { error: `no route: ${method} ${path}` });
  } catch (e) {
    const status = (e as any)?.status ?? 500;
    const candidateCode = (e as { code?: unknown })?.code;
    const code = typeof candidateCode === "string" && ["guarded_busy", "guarded_branch", "guarded_permissions", "guarded_request_changed", "guarded_request_untracked", "outside_workspace", "no_ai", BOT_LIMIT_CODE].includes(candidateCode)
      ? candidateCode : undefined;
    return json(res, status, { error: e instanceof Error ? e.message : String(e), ...(code ? { code } : {}) });
  } finally {
    releaseWorkspaceRequest?.();
  }
};

const server = createServer(IDLE_HTTP_SERVER, handleRequest);
upgrades.attach(server, handleRequest);

moveFreeze.hold(() => state.calendarCalls!.start(), () => state.calendarCalls!.stop());

// Resolve the edition before accepting requests so /api/edition is never a guess.
console.log(describeEdition(await loadEnterpriseLayer()));
const startupLicenseWarning = licenseWarning(editionStatus());
if (startupLicenseWarning) console.warn(startupLicenseWarning);
console.log(LOOPBACK.trust === "service"
  ? `local requests: service trust (${LOOPBACK.reason}); without a session, loopback may use only health and capability routes; the Slack worker's routes need x-mengbot-relay`
  : `local requests: owner trust (${LOOPBACK.reason})`);
if (LOOPBACK.warning) console.warn(`local requests: ${LOOPBACK.warning}`);
if (LOOPBACK.trust === "service" && SERVICE_RELAY_TOKEN.length < 24) {
  console.warn("local requests: MB_RELAY_TOKEN is not set (or shorter than 24 chars); session-less Slack-worker routes will be refused");
}
// Every room's floor once, before any request: a room already mixed at start keeps its narrowest audience.
for (const group of store.groups) settleRoomFloor(group);
const pruneDecisionLog = () => {
  void pruneDecisions(DATA_DIR, decisionRetentionDays(cfg.decisions?.retentionDays));
  void pruneAdminActivity(DATA_DIR, decisionRetentionDays(cfg.decisions?.retentionDays));
};
pruneDecisionLog();
setInterval(pruneDecisionLog, 6 * 60 * 60_000).unref();
state.workspaceAccess = createWorkspaceAccess({ sessions, cookieName: SESSION_COOKIE, closeSessionStreams });
// With the bridge's five-second deadline, this bounds stale portal access on quiet streams to fifteen seconds.
workspaceAccessTimer?.unref();
console.log(describeBrand(loadBrand()));

// Before any row below settles: an interrupted dispatch's words come back with a review notice, never to a model a second time.
followupAtBoot("");
for (const row of chatFollowups()) {
  if (row.kind === "aside") { settleChatFollowups([row.id], null); continue; }
  if (row.status !== "dispatching" && row.status !== "interrupted") continue;
  const owned = row.kind === "channel"
    ? Boolean(store.groupByThread(row.threadId)?.id === row.ownerId)
    : Boolean(store.taskByThread(row.ownerId, row.threadId));
  if (!owned) { settleChatFollowups([row.id], "cancelled"); continue; }
  settleChatFollowups([row.id], "interrupted");
  const messages = store.messagesFor(row.threadId);
  const recovered = messages.find((message) => message.queueId === row.id && message.role === "user") ?? store.appendMessage(row.threadId, {
    role: "user", kind: "text", text: row.payload.text, replyToId: row.payload.replyToId,
    sendId: row.payload.sendId, queueId: row.id, sender: row.payload.sender,
    ...(row.kind === "channel" ? { channelMode: row.payload.mode, via: row.payload.via } : {}),
    ...(row.kind === "bot" ? spokenLineFields(row.payload.via, row.payload.callId) : {}),
  });
  const recoveredTask = row.kind !== "channel" ? store.taskByThread(row.ownerId, row.threadId) : undefined;
  const order = store.activePath(row.threadId).filter(isContextMessage).map((m) => m.id);
  for (const [instanceId, state] of Object.entries(recoveredTask?.handedMessages ?? {})) {
    if (state.session !== undefined) store.setHandedMessages(row.ownerId, row.threadId, instanceId, recordHanded(state, order, [recovered.id]));
  }
  if (!messages.some((message) => message.queueId === row.id && message.kind === "activity")) {
    store.appendMessage(row.threadId, {
      role: "bot", kind: "activity", queueId: row.id,
      tool: { name: "Queued follow-up interrupted by restart or restore — it may have already run. Review the result before sending it again.", ok: false },
    });
  }
  settleChatFollowups([row.id], null);
}
restoreSteeredMessages();
restoreChannelMessages();

{
  let movedAutoPins = 0;
  for (const bot of store.bots) {
    if (bot.computer !== undefined) movedAutoPins += store.clearAutoSurfacePins(bot.id, bot.computer);
  }
  if (movedAutoPins) console.log(`Works on: moved ${movedAutoPins} auto-pinned thread(s) to their bot's current Works on`);
}

if (CLOUD_HOME) registerCloudPower(state.cloudPower = createCloudPower({ dataDir: DATA_DIR, team: CLOUD_TEAM !== null, broadcast: (payload) => broadcast(payload), log: (line) => console.warn(line), probes: {
  turn: () => store.bots.some((bot) => botHasActiveTurn(bot.id)) || store.groups.some(groupIsWorking), run: () => Boolean(state.routines?.hasActiveRuns()),
  liveCall: () => liveCalls.current() !== null, computer: () => cloudComputerPower.awake() || boatLifecycleBusyBots.size > 0, nextDueAt: () => { const due = [state.routines?.nextDueAt() ?? null, proactive.brief.nextWakeAt(), botWaits.nextWakeAt()].filter((at): at is number => at !== null); return due.length ? Math.min(...due) : null; },
  maintenance: () => workspaceMaintenance.active || state.providerFleetReloading || providerAuthSessions.active || state.browserEngineInstall !== null } }));

server.listen(PORT, "127.0.0.1", async () => {
  state.companyRuntimeReady();
  console.log(`mengbot server on http://127.0.0.1:${PORT}`);
  personWaits.boot(); browserSweep.start(); startCloudTeamPolicy({ cloudHome: CLOUD_HOME, dataDir: DATA_DIR, managed: managedPolicy, sessions }); moveFreeze.hold(() => appTriggers.start(), () => void appTriggers.stop()); startCloudHomeConnectedApps({ cloudHome: CLOUD_HOME !== null, dataDir: DATA_DIR, cloudGrant: CLOUD_ENV.MB_CLOUD_CONNECTED_APPS_GRANT, apply: (access) => { composio.setManagedBrokerAccess(access); broadcast({ kind: "config", ...configStatus() }); } });
  void afterFirstEngineRead().then(() => { if (builtInBrowserEnabled(cfg)) chromeLauncher.start(); });
  state.followupsReady = true;
  drainQueuedSends();
  drainQueuedChannelSends();
  void cloudComputerPower.armRunning();
  startUpkeep({ bots: () => store.bots, retentionDays: () => threadEventLogRetentionDays(cfg), busy: threadBusy, openDirectHandoff: (threadId) => coordinator.activeDirect(threadId) });
  if (state.enginesRead) {
    await state.enginesRead;
    if (state.companyShutdown) return;
  }
  // Only once every registry is initialized and the endpoint listens: earlier dispatch can hit uninitialized bindings.
  moveFreeze.hold(() => { state.routines!.start(); botWaits.start(); proactive.start(); }, () => { state.routines!.stop(); botWaits.stop(); proactive.stop(); });
  limitClock.start();
  moveFreeze.hold(() => memoryUpkeep.start(), () => memoryUpkeep.stop());
});

// Tunnel requests have no peer address, which request-auth treats as proxied: a session is required, never loopback trust.
if (TUNNEL_SOCKET) {
  if (process.platform !== "win32") rmSync(TUNNEL_SOCKET, { force: true });
  state.tunnelListener = createServer(IDLE_HTTP_SERVER, gzipTunnelReplies(handleRequest));
  upgrades.attach(state.tunnelListener, handleRequest);
  state.tunnelListener.listen(TUNNEL_SOCKET, () => {
    console.log(`mengbot tunnel listener on ${TUNNEL_SOCKET}`);
  });
}

/** A root the runtime holds is the runtime's to account for at the next start: a line here, with Retry, would start the job a second time. */
function noteTurnsCutByShutdown(): void {
  const cut = (threadId: string) => !coordinator.continuesAfterRestart(threadId) && !runtimeHoldsRoot(threadId);
  for (const bot of store.bots) {
    for (const task of store.tasks(bot.id)) {
      if (threadBusy(bot.id, task.threadId) && cut(task.threadId)) {
        store.appendMessage(task.threadId, { role: "bot", kind: "activity", tool: failedTurnTool("turn interrupted — MengBot restarted") });
      }
    }
  }
  for (const group of store.groups) {
    for (const threadId of group.dm ? [group.threadId] : store.groupTasks(group.id).map((task) => task.threadId)) {
      if (!groupThreadIsWorking(group.id, threadId) || !cut(threadId)) continue;
      const speaker = groupSpeakers.get(threadId);
      store.appendMessage(threadId, { role: "bot", kind: "activity", ...(speaker ? { from: speaker } : {}), tool: failedTurnTool("turn interrupted — MengBot restarted") });
    }
  }
}

function runtimeHoldsRoot(threadId: string): boolean {
  return coordinator.active().some((n) => !n.parentId && n.threadId === threadId && !ENDED.has(n.status));
}

const gracefulShutdown = createGracefulShutdown({
  cleanup: [
    () => {
      state.followupsReady = false;
      state.companyShutdown = true;
      // Before any provider is torn down, so what the teardown fails stays cut for the next start.
      coordinator.close();
      noteTurnsCutByShutdown();
      if (workspaceAccessTimer) clearInterval(workspaceAccessTimer);
      // Invalidate turn bearers before any cleanup reaches an await: child MCP processes and the listener may outlive it.
      revokeAllInternalCapabilities();
      sharedComputers.close(); deviceLinks.close(); stopCloudTeamPolicy();
      phones.close();
      sharedComputerControl.close();
      browserLive.closeAll();
      desktopViewer.closeAll();
      upgrades.close();
      apikeyUsageCalibration.stop();
      for (const idle of localVmIdles.values()) idle.cancel();
      cloudComputerPower.close();
      vps.closeAllVpsDesktopTunnels();
      watchdog.stop();
      state.routines?.close(); void appTriggers.stop();
      state.calendarCalls?.stop(); botWaits.stop();
      memoryUpkeep.stop();
      cacheKeepWarm.dispose(); warmSummaries.dispose();
      skillReview.stop();
      state.webhookIngress?.server.close();
      state.tunnelListener?.close(); stopCloudHomeConnectedApps();
    },
    async () => { await managedDesktop.close(); await registry.disposeAll(); },
    async () => { await dataEngine.closeAll().catch((error) => console.warn("data: close failed", error)); },
    async () => {
      const temporaries = [...temporaryBrowserSessions.keys()].map((botId) => forgetTemporaryBrowser(botId));
      await Promise.all([...temporaries, browserSweep.closeAll()]);
      await browserRuntime.closeAll();
    },
    () => liveCalls.shutdown(),
    () => flushAllProfileHistory(),
    () => flushAllMemoryJournals(),
    () => flushUsageLedger(DATA_DIR),
    () => flushDecisionLog(DATA_DIR),
    () => flushAdminActivity(DATA_DIR),
    () => bus.flush(),
    () => closeMessageSearch(),
  ],
  // Release only after the concurrent cleanup jobs settle, right before exit, so no new server overlaps a still-mutating old one.
  exit: (code) => {
    let finished = false;
    const finish = (exitCode: number) => {
      if (finished) return;
      finished = true;
      try { sessions.close(); }
      catch {
        // An uncleared marker makes saved sessions require sign-in next boot: never label failed persistence a clean shutdown.
        console.error("Session persistence failed during shutdown; account sign-in will be required again.");
        exitCode = 1;
      }
      closeMessageDb();
      mcpOAuth.dispose();
      releaseDataDirLeaseAtExit();
      process.exit(state.restartRequested && exitCode === 0 ? RESTART_EXIT_CODE : exitCode);
    };
    // Streamed text and lines queued after the cleanup flush reach disk before exit; the deadline already elapsed, so the wait is short.
    void bus.flushWithin(1_000).then((done) => {
      if (!done) console.error("bus: the canonical event log did not finish writing at exit; the newest thread history may be incomplete.");
      finish(code);
    }, (error: unknown) => {
      console.error("bus: canonical event log flush failed; the newest thread history may be incomplete.", error);
      finish(code);
    });
  },
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, gracefulShutdown);
}
