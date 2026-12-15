// Types for the acknowledged Electron main <-> utility-process private-state handoff.
export declare const DESKTOP_PRIVATE_SYNC_REQUEST: "mengbot:desktop-private-sync-request";
export declare const DESKTOP_PRIVATE_SYNC_ACK: "mengbot:desktop-private-sync-ack";
export declare const DESKTOP_PRIVATE_TOKEN_KIND: "desktop-token";
export declare const DESKTOP_PRIVATE_PHONE_KEY_KIND: "phone-secret-key";
export declare const DESKTOP_PRIVATE_PHONE_KEY_MESSAGE: "mengbot:phone-secret-key";
export declare function desktopPrivateSyncRequestMessage(): { type: typeof DESKTOP_PRIVATE_SYNC_REQUEST };
export declare function isDesktopPrivateSyncRequest(raw: unknown): boolean;
export declare function desktopPrivateSyncAckMessage(kind: string, requestId: unknown): { type: typeof DESKTOP_PRIVATE_SYNC_ACK; requestId: string; kind: string; applied: true } | null;
export interface DesktopPrivateSyncPart { kind: string; message: Record<string, unknown>; }
export interface DesktopPrivateSyncDeps {
  isCurrent: (proc: any) => boolean;
  post: (proc: any, message: Record<string, unknown>) => void;
  messages: () => DesktopPrivateSyncPart[];
  log?: (line: string) => void;
  retryDelaysMs?: number[];
  newRequestId?: () => string;
  setTimer?: (fn: () => void, ms: number) => any;
  clearTimer?: (handle: any) => void;
}
export interface DesktopPrivateSync {
  sync(proc: any): boolean;
  receive(proc: any, raw: unknown): boolean;
  cancel(): void;
  pending(): { proc: any; requestId: string; awaiting: string[]; attempt: number } | null;
}
export declare function createDesktopPrivateSync(deps: DesktopPrivateSyncDeps): DesktopPrivateSync;
