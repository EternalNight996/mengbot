// server/runtime/tunnel.ts
// 隧道与 WebSocket 升级挂载点。
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { createUpgrades } from "../routes/upgrades.ts";

export const phoneProxyPath = SPAWNED_PROXIES.phone;

export const upgrades = createUpgrades();

export const TUNNEL_SOCKET = process.env.MB_TUNNEL_SOCKET?.trim() || null;
