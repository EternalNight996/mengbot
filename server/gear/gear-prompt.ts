// 装备（gear）段落：与破甲台注入 AutoKill 的 slot、注入 DSH 的 persona 段同构，三个宿主说同一套话。
// 只描述"按哪套阶段工作、每阶段先查哪个库"，不授予任何权限，也不改工具清单。
import { gearPreset, parseGear, type BotGear, type GearId } from "../../shared/gear.ts";

/** 阶段表的取法：同步，已是最新就用破甲台那份，否则用镜像（见 gear-table.ts）。 */
export type GearSectionSource = (gear: GearId) => string;

const DISCIPLINES = [
  "### 三条纪律",
  "1. 每个阶段先查库取命令与易错点，命中就引用，别重复造轮子。",
  "2. 查到的卡是**别的目标**上的经验，要拿本项目证据对一遍才能用。",
  "3. 阶段结论用 `purge_absorb` 回灌（落 pending，等人工审核，不要当成已通过）。",
].join("\n");

/** 没挂破甲台的 MCP 时别让 bot 空转：关键词照样是检索方向。 */
const WITHOUT_TOOL = "这一轮的工具里没有 purge_search 时，把引号里的词当成检索方向，用你现有的检索手段查同一批资料。";

/**
 * gear 非空时追加给系统提示词的一段；空、缺字段、或认不出的值都返回 ""（提示词与没有这个功能时逐字节相同）。
 * 纯函数：不读网络、不看配置，段落内容全由参数决定，便于测试与提示词缓存稳定。
 */
export function gearSystemPrompt(gear: BotGear | undefined, section: GearSectionSource): string {
  const mounted = parseGear(gear);
  if (!mounted) return "";
  const preset = gearPreset(mounted);
  if (!preset) return "";
  const stages = (section(mounted) || "").trim();
  return [
    "\n\n## 装备（按任务选用；动手前先 purge_search 查，不凭记忆编命令）",
    `本次装配：${preset.name}。${preset.description}`,
    stages,
    WITHOUT_TOOL,
    DISCIPLINES,
  ]
    .filter((line) => line.length > 0)
    .join("\n\n")
    .concat("\n");
}

/** 预览与测试用：一段装备段落的骨架（不含阶段表内容）。 */
export function gearHeading(gear: BotGear | undefined): string {
  const mounted = parseGear(gear);
  const preset = mounted ? gearPreset(mounted) : undefined;
  return preset ? `本次装配：${preset.name}。${preset.description}` : "";
}
