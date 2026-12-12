/** Gear modes (装备模式): the six ids AutoKill's EQUIP_PRESETS uses, so one bot's gear means the same
 * stages in AutoKill, DSH and MengBot. "" mounts nothing and is the stored default.
 *
 * The names, one-line descriptions and stage queries below mirror
 * autokill-purge/web/presets.mjs (EQUIP_PRESETS) and autokill-purge/web/stage-hints.mjs (STAGE_HINTS).
 * The server prefers that app's live GET /api/gear/<id> (see server/gear/gear-table.ts) and falls back
 * to this copy when it is not running; a change there must land here too. */
export const GEAR_IDS = ["redteam", "recon", "lateral", "radio", "re", "custom"] as const;

export type GearId = (typeof GEAR_IDS)[number];

/** A bot's mounted gear: one of the six, or "" for none. */
export type BotGear = GearId | "";

const GEAR_ID_SET: ReadonlySet<string> = new Set(GEAR_IDS);

export function isGearId(value: unknown): value is GearId {
  return typeof value === "string" && GEAR_ID_SET.has(value);
}

/** Format check only, like AutoKill's gear(): a missing field, a number or a typo all read as no gear, so an
 * older bots.json needs no migration. */
export function parseGear(value: unknown): BotGear {
  return isGearId(value) ? value : "";
}

export interface GearStage {
  /** The stage's id inside its gear, e.g. "fingerprint" in "recon:fingerprint". */
  id: string;
  name: string;
  /** The words purge_search takes for this stage. */
  query: string;
}

export interface GearPreset {
  id: GearId;
  name: string;
  /** One line: what the gear is for, and how far it reaches. */
  description: string;
  /** Empty for "custom": the person picks stages themselves. */
  stages: readonly GearStage[];
}

/** Stage order is the order the work happens in; the prompt lists them in it. */
export const GEAR_PRESETS: readonly GearPreset[] = [
  {
    id: "redteam",
    name: "红队全装",
    description: "侦察、打点、横向、权限维持，一条链的默认装备。",
    stages: [
      { id: "recon", name: "侦察与资产测绘", query: "子域枚举 指纹识别 资产测绘" },
      { id: "vuln", name: "漏洞验证与打点", query: "未授权 注入 上传 越权 逻辑漏洞" },
      { id: "shell", name: "WebShell 与隧道", query: "webshell suo5 隧道 冰蝎 哥斯拉" },
      { id: "lateral", name: "内网横向", query: "内网 fscan gogo 提权 域" },
      { id: "report", name: "战果与报告", query: "攻击链 证据 报告 复现" },
    ],
  },
  {
    id: "recon",
    name: "侦察刀",
    description: "被动收集、资产测绘、指纹识别；只读，不碰目标。",
    stages: [
      { id: "passive", name: "被动收集", query: "FOFA crt.sh 备案 被动DNS 子域" },
      { id: "fingerprint", name: "指纹识别", query: "指纹 框架 中间件 CMS 版本" },
      { id: "asset-graph", name: "资产图谱", query: "资产图谱 C段 证书 关联" },
      { id: "surface", name: "攻击面清单", query: "边缘资产 未备案 暴露服务 攻击面" },
    ],
  },
  {
    id: "lateral",
    name: "内网横向",
    description: "隧道、凭据、域内枚举；要求受控权限。",
    stages: [
      { id: "tunnel", name: "隧道代理", query: "suo5 chisel frp 隧道 出网" },
      { id: "cred", name: "凭据获取与复用", query: "凭据 喷洒 PtH hash 复用" },
      { id: "ad-enum", name: "域内枚举", query: "域 BloodHound Kerberoast ACL 委派" },
      { id: "privesc", name: "提权", query: "提权 SUID UAC 内核 配置" },
    ],
  },
  {
    id: "radio",
    name: "无线电 / IoT",
    description: "BLE、RFID、固件；偏硬件，动作小。",
    stages: [
      { id: "ble", name: "BLE 抓包与重放", query: "BLE 蓝牙 HCI 抓包 重放" },
      { id: "rfid", name: "RFID / 门禁", query: "RFID 门禁 读卡 克隆" },
      { id: "firmware", name: "固件解包", query: "固件 ubifs squashfs 解包 CGI" },
    ],
  },
  {
    id: "re",
    name: "逆向研究",
    description: "样本、二进制、协议；本地隔离，只读原件。",
    stages: [
      { id: "static", name: "静态逆向", query: "逆向 反汇编 符号 交叉引用" },
      { id: "dynamic", name: "动态调试", query: "动态调试 断点 hook Frida" },
      { id: "unpack", name: "脱壳与样本", query: "脱壳 dump IAT 加壳 识别" },
      { id: "protocol", name: "协议还原", query: "协议 C2 加密字段 重放" },
    ],
  },
  {
    id: "custom",
    name: "自定义",
    description: "自己选智能体、权限与备注。",
    stages: [],
  },
];

export function gearPreset(gear: BotGear): GearPreset | undefined {
  return GEAR_PRESETS.find((preset) => preset.id === gear);
}
