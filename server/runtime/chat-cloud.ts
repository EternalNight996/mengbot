// server/runtime/chat-cloud.ts
// chat.ts 的 cloud 域小簇。
import { type RequestAuth } from "../request-auth.ts";
import { CLOUD_HOME } from "./context.ts";
import { threadStarters } from "./persons.ts";
import { actorKey, cloudCardAnswersInFlight } from "./cards.ts";
import { settleCloudHome } from "../cloud/cloud-home-settle.ts";
import { CLOUD_OWNER_KEY } from "./routines.ts";
import { state } from "./state.ts";
import { sessions } from "./computers.ts";
import { personKey } from "../person/person-key.ts";

export function cloudThreadRefusal(auth: RequestAuth, threadId: string): string | null {
  if (!CLOUD_HOME || cloudOwnerSession(auth)) return null;
  if (auth.kind === "session" && threadStarters.get(threadId) === actorKey(auth)) return null;
  return "On this Cloud you can only change conversations you started.";
}


export function setCloudHome(value: ReturnType<typeof settleCloudHome> | null): void {
  state.cloudHome = value;
}

export function cloudOwnerSession(auth: RequestAuth): boolean {
  return auth.kind === "session" && auth.scopes.includes("admin");
}

export function cloudOwnerPerson(person: string | undefined): boolean {
  if (!person) return false;
  if (person === CLOUD_OWNER_KEY || state.cloudEarlierOwners.adopted.has(person)) return true;
  return cloudOwnerDevice(person);
}

export function cloudProvenOwnerPerson(person: string | undefined): boolean {
  if (!person) return false;
  if (person === CLOUD_OWNER_KEY || state.cloudEarlierOwners.proven.has(person)) return true;
  return cloudOwnerDevice(person);
}

export function cloudOwnerDevice(person: string): boolean {
  return sessions.list().some((session) => session.scopes.includes("admin") && personKey(session) === person);
}

export function cloudCardRefusal(auth: RequestAuth & { kind: "session" }): string | null {
  return auth.scopes.includes("admin") ? null : "Only the owner of this Cloud can answer this card.";
}

export function cloudCardAnswerer(card: { requestId?: string; answeredBy?: { kind: string; person?: string } }): string | undefined {
  if (card.answeredBy) return card.answeredBy.kind === "session" ? card.answeredBy.person : undefined;
  return card.requestId ? cloudCardAnswersInFlight.get(card.requestId) : undefined;
}
