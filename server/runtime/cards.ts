// server/runtime/cards.ts
// 卡片应答与提问者解析。
import { type SessionRecord } from "../sessions.ts";
import { CLOUD_TEAM, store, CLOUD_HOME } from "./context.ts";
import { teamHost } from "./persons.ts";
import { type RequestAuth } from "../request-auth.ts";
import { CLOUD_OWNER_KEY } from "./routines.ts";
import { personKey } from "../person/person-key.ts";
import { type DecisionActor, type DecisionVia, withDecisionActor } from "../decision-log.ts";
import { type CardAnswerer } from "../../shared/wire.ts";
import { NOT_THE_OWNER } from "../phones/owner.ts";

export function sessionPersonName(session: SessionRecord): string {
  const claimed = (session.email ?? session.label ?? "").trim();
  return (CLOUD_TEAM ? teamHost.memberProfile(session).name : "") || claimed;
}

export function actorKey(auth: RequestAuth & { kind: "session" }): string {
  return CLOUD_OWNER_KEY && auth.scopes.includes("admin") ? CLOUD_OWNER_KEY : personKey(auth.session);
}

export function decisionActorFor(auth: RequestAuth): DecisionActor {
  if (auth.kind === "loopback") return auth.trust === "service" ? { kind: "worker" } : { kind: "loopback" };
  const session = auth.session;
  return {
    kind: "session", sessionId: session.id, label: session.label,
    ...(session.email ? { email: session.email } : {}),
    // A portal session's id is its membership grant: never written down.
    ...(session.userId && !session.userId.startsWith("portal:") ? { userId: session.userId } : {}),
  };
}

export function cardAnswererFor(auth: RequestAuth): CardAnswerer {
  if (auth.kind === "loopback") return auth.trust === "service" ? { kind: "worker" } : { kind: "loopback" };
  return { kind: "session", name: sessionPersonName(auth.session) || "Signed-in user",
    person: actorKey(auth) };
}

export const cloudCardAnswersInFlight = new Map<string, string | undefined>();

export async function answeringCardAs(auth: RequestAuth, threadId: string, requestId: string, work: () => Promise<unknown>, via?: DecisionVia): Promise<void> {
  const open = (() => {
    const card = store.messagesFor(threadId).find((message) => message.card?.requestId === requestId)?.card;
    return Boolean(card && !card.answered && !card.dismissed && !card.expired);
  })();
  if (open) cloudCardAnswersInFlight.set(requestId, auth.kind === "session" ? actorKey(auth) : !CLOUD_HOME && auth.trust === "service" ? NOT_THE_OWNER : undefined);
  try {
    await withDecisionActor(decisionActorFor(auth), work, via);
  } finally {
    const message = open ? store.messagesFor(threadId).find((candidate) => candidate.card?.requestId === requestId) : undefined;
    const card = message?.card;
    if (message && card && !card.answeredBy && card.answered !== "unavailable" && (card.answered || card.dismissed)) {
      store.patchMessage(threadId, message.id, { card: { ...card, answeredBy: { ...cardAnswererFor(auth), ...(via ? { via } : {}) } } });
    }
    if (open) cloudCardAnswersInFlight.delete(requestId);
  }
}
