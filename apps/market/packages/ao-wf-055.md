---
botmrr: 1
id: ao-wf-055
release: 1.0.0
name: 短剧流水线（3 镜）
tagline: 一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。
summary: 一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。
category: 内容创作
author:
  name: jnMetaCode
  url: https://github.com/jnMetaCode/agency-orchestrator
license: Apache-2.0
tags:
  - 内容创作
outcomes:
  - 一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。
setupMinutes: 3
requirements:
  apps: []
  capabilities:
    - agents
  platforms:
    - any
agents:
  - key: narrative-designer
    name: 叙事设计师
    title: 叙事设计师
    description: 故事系统与对话架构师——精通 GDD 对齐的叙事设计、分支对话、世界观架构和环境叙事，跨引擎通用
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
  - key: design-image-prompt-engineer
    name: 图像提示词工程师
    title: 图像提示词工程师
    description: 精通摄影美学和 AI 图像生成的提示词专家，擅长把视觉概念转化为精准的文字描述，生成专业级摄影作品。
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
  - key: agent
    name: 主角定妆图
    title: 主角定妆图
    description: 负责 主角定妆图 相关工作。
    appearance:
      color: blue
      mascotExpression: curious
    playbooks:
      - main
  - key: "1"
    name: 镜 1 配音
    title: 镜 1 配音
    description: 负责 镜 1 配音 相关工作。
    appearance:
      color: blue
      mascotExpression: curious
    playbooks:
      - main
  - key: "2"
    name: 镜 2 配音
    title: 镜 2 配音
    description: 负责 镜 2 配音 相关工作。
    appearance:
      color: blue
      mascotExpression: curious
    playbooks:
      - main
  - key: "3"
    name: 镜 3 配音
    title: 镜 3 配音
    description: 负责 镜 3 配音 相关工作。
    appearance:
      color: blue
      mascotExpression: curious
    playbooks:
      - main
  - key: design-visual-storyteller
    name: 视觉叙事师
    title: 视觉叙事师
    description: 视觉传达专家，擅长把复杂信息转化成有吸引力的视觉故事，通过多媒体内容和品牌叙事打动受众。
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
chiefOfStaff: narrative-designer
rooms:
  - key: ao-wf-055-room
    name: 短剧流水线（3 镜）
    members:
      - narrative-designer
      - design-image-prompt-engineer
      - agent
      - "1"
      - "2"
      - "3"
      - design-visual-storyteller
    bulletin: 一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。
    defaultResponder:
      kind: agent
      agent: narrative-designer
routines: []
playbooks:
  - key: main
    name: 编剧
    summary: 编剧
    triggers:
      - 编剧
    instructions: |-
      把这个故事写成一部 **3 镜微短剧**的剧本：{{story}}
      类型：{{genre}}（按这个类型的常规节奏与冲突写：广告片要有产品露出与记忆点，悬疑要有悬念钩子，搞笑要有反转，Vlog 要像真实记录）
      视觉风格：{{style}}

      输出严格按下面结构，不要多余解释：

      ## 主角
      一段 60 字以内的外形描述：性别/年龄感、面部特征、服装（写质地不写品类）、两处**与题材相称**的瑕疵。
      末世/动作/悬疑这类写磨损、尘土、伤痕；治愈日常、亲情、宠物、纪实这类写**岁月痕迹**——补丁、洗旧起球、
      旧物包浆、磨圆的鞋头——**不要伤痕、血污、脏渍**。（真实翻车 2026-09-15：治愈题材下编剧照着"伤痕"写了
      "袖口面粉尘土 + 指关节旧伤痕"，定妆图出成满身黄渍、双手像受伤，整条片子重跑。瑕疵是为了真实，不是为了惨。）
      **三镜里主角外形不变**，后面定妆图和每一镜都引用这段。

      ## 镜头 1（建立）
      场景 / 主角在做什么 / 情绪 / 这一镜结束时的画面（各一行）

      ## 镜头 2（冲突）
      同上结构

      ## 镜头 3（转折或收束）
      同上结构

      硬要求：不出现任何影视 IP、角色名、明星姓名；三镜发生在不超过两个场景里；每镜能在 {{video_duration}} 秒内演完。
  - key: step-2
    name: 氛围锁定块
    summary: 氛围锁定块
    triggers:
      - 氛围锁定块
    instructions: |-
      给这部 3 镜微短剧写**一段**【氛围与画质】锁定块——全片只写这一次，之后三镜提示词逐字粘贴它，
      不许每镜重新组织说法（那是多镜作品色调断裂的头号原因；方法论见 skill 里的"氛围锁定"）。
      类型：{{genre}}；视觉风格：{{style}}
      剧本（只取它的时代、地点、情绪，别把具体动作写进来）：
      {{script}}

      只输出**一段话**（一行，120 字以内，不加解释、不加标签），依次写四件事、用分号隔开：
      具体机身 + 镜头型号 + 焦段/光圈；色彩与影调（含胶片/LUT 倾向与对比度）；主光性质与方向；颗粒度 + 一句风格锚点。
      例：Sony Venice + Canon K-35 35mm f/2.8；漂白工艺低饱和、硬对比；有动机的实景钨丝灯侧逆光；细腻 35mm 颗粒，克制写实不做游戏 CG 感
  - key: step-3
    name: 定妆图提示词
    summary: 定妆图提示词
    triggers:
      - 定妆图提示词
    instructions: |-
      根据剧本里的【主角】段落，写一条**角色定妆图**的文生图提示词（正面全身、干净浅灰背景、柔和棚光）。
      视觉风格「{{style}}」**只取它的色调、胶片质感与镜头语言**，不要把它的场景元素（街道、霓虹、雨、招牌）搬进定妆图——定妆图必须是棚拍单色背景，否则图生视频拿它当首帧会把整段戏锁死在这个场景里：

      {{script}}

      色调、胶片质感、机身镜头**照抄这段氛围锁定块**（三镜也用它，定妆图不能是另一套色）：
      {{atmosphere}}

      要求：把主角外形描述逐项落实到画面（面部、服装质地、两处瑕疵都要在，**照剧本写的那两处，不要替人物添剧本里没有的伤痕、污渍或脏痕**）；写明摄影机与镜头型号；
      全文 150 字以内；只输出提示词本身。
  - key: step-4
    name: 主角定妆图
    summary: 主角定妆图
    triggers:
      - 主角定妆图
    instructions: "{{character_prompt}}"
  - key: step-5
    name: 镜头 1 提示词
    summary: 镜头 1 提示词
    triggers:
      - 镜头 1 提示词
    instructions: |-
      只针对剧本的【镜头 1】写一条 {{video_duration}} 秒视频提示词（5 段式：核心主题 tag | 人物与设定 | 氛围与画质 | 运镜 | 按秒分镜+声音）。
      类型：{{genre}}——【运镜规则】与【分镜】的节拍按 skill 里"按类型的默认运镜与节拍"该类型那一行来写。
      【氛围与画质】**逐字粘贴**下面这段氛围锁定块（三镜共用，一个字都不要改写；机身镜头色调光源都在里面，不要再另写一套；它不计入 220 字）：
      {{atmosphere}}
      人物外形必须与【主角】段落一致（首帧会用定妆图，提示词里重点写动作和运镜，不要重新描述长相）。视觉风格已经融在氛围锁定块里，不要再另写"视觉风格：…"一行。
      220 字以内，只输出提示词本身。
      **五段必须以【核心主题】【人物与设定】【氛围与画质】【运镜规则】【分镜】开头，一字不差**，
      【运镜规则】里固定带上"手持拍摄，全程保持极其轻微的、如呼吸般的镜头浮动"，末尾单独一行【声音】。

      {{script}}
  - key: step-6
    name: 镜头 2 提示词
    summary: 镜头 2 提示词
    triggers:
      - 镜头 2 提示词
    instructions: |-
      只针对剧本的【镜头 2】写一条 {{video_duration}} 秒视频提示词（5 段式：核心主题 tag | 人物与设定 | 氛围与画质 | 运镜 | 按秒分镜+声音）。
      类型：{{genre}}——【运镜规则】与【分镜】的节拍按 skill 里"按类型的默认运镜与节拍"该类型那一行来写。
      【氛围与画质】**逐字粘贴**下面这段氛围锁定块（三镜共用，一个字都不要改写；机身镜头色调光源都在里面，不要再另写一套；它不计入 220 字）：
      {{atmosphere}}
      人物外形必须与【主角】段落一致（首帧会用定妆图，重点写动作和运镜）。视觉风格已经融在氛围锁定块里，不要再另写"视觉风格：…"一行。
      220 字以内，只输出提示词本身。
      **五段必须以【核心主题】【人物与设定】【氛围与画质】【运镜规则】【分镜】开头，一字不差**，
      【运镜规则】里固定带上"手持拍摄，全程保持极其轻微的、如呼吸般的镜头浮动"，末尾单独一行【声音】。

      {{script}}
  - key: step-7
    name: 镜头 3 提示词
    summary: 镜头 3 提示词
    triggers:
      - 镜头 3 提示词
    instructions: |-
      只针对剧本的【镜头 3】写一条 {{video_duration}} 秒视频提示词（5 段式：核心主题 tag | 人物与设定 | 氛围与画质 | 运镜 | 按秒分镜+声音）。
      类型：{{genre}}——【运镜规则】与【分镜】的节拍按 skill 里"按类型的默认运镜与节拍"该类型那一行来写。
      【氛围与画质】**逐字粘贴**下面这段氛围锁定块（三镜共用，一个字都不要改写；机身镜头色调光源都在里面，不要再另写一套；它不计入 220 字）：
      {{atmosphere}}
      人物外形必须与【主角】段落一致（首帧会用定妆图，重点写动作和运镜）。视觉风格已经融在氛围锁定块里，不要再另写"视觉风格：…"一行。
      220 字以内，只输出提示词本身。
      **五段必须以【核心主题】【人物与设定】【氛围与画质】【运镜规则】【分镜】开头，一字不差**，
      【运镜规则】里固定带上"手持拍摄，全程保持极其轻微的、如呼吸般的镜头浮动"，末尾单独一行【声音】。

      {{script}}
  - key: step-8
    name: 镜 1 旁白
    summary: 镜 1 旁白
    triggers:
      - 镜 1 旁白
    instructions: |-
      只给【镜头 1】写一条**旁白**（画外音）。

      {{script}}

      硬要求：
      - **必须能在 {{video_duration}} 秒内不赶地念完**：中文口播约每秒 4–5 字，
        所以全文不超过 {{video_duration}} × 4 个字。念不完会被截断，成片里就是半句话
      - 旁白补的是**画面之外**的信息（人物在想什么、时间过去了多久、这件事的分量），
        不复述画面里已经看得见的动作
      - 口语、短句；不要"命运的齿轮开始转动"这类旁白腔空话
      - 不含任何影视 IP、角色名、明星姓名
      - 只输出这一句旁白本身，不要引号、不要解释、不要"镜1："这类前缀
  - key: step-9
    name: 镜 1 配音
    summary: 镜 1 配音
    triggers:
      - 镜 1 配音
    instructions: "{{narration1}}"
  - key: step-10
    name: 镜 2 旁白
    summary: 镜 2 旁白
    triggers:
      - 镜 2 旁白
    instructions: |-
      只给【镜头 2】写一条**旁白**（画外音）。

      {{script}}

      已经写好的前面几镜旁白（不要重复它们说过的信息）：
      镜1：{{narration1}}

      硬要求：
      - **必须能在 {{video_duration}} 秒内不赶地念完**：中文口播约每秒 4–5 字，
        所以全文不超过 {{video_duration}} × 4 个字。念不完会被截断，成片里就是半句话
      - 旁白补的是**画面之外**的信息（人物在想什么、时间过去了多久、这件事的分量），
        不复述画面里已经看得见的动作
      - 口语、短句；不要"命运的齿轮开始转动"这类旁白腔空话
      - 不含任何影视 IP、角色名、明星姓名
      - 只输出这一句旁白本身，不要引号、不要解释、不要"镜2："这类前缀
  - key: step-11
    name: 镜 2 配音
    summary: 镜 2 配音
    triggers:
      - 镜 2 配音
    instructions: "{{narration2}}"
  - key: step-12
    name: 镜 3 旁白
    summary: 镜 3 旁白
    triggers:
      - 镜 3 旁白
    instructions: |-
      只给【镜头 3】写一条**旁白**（画外音）。

      {{script}}

      已经写好的前面几镜旁白（不要重复它们说过的信息）：
      镜1：{{narration1}}

      已经写好的前面几镜旁白（不要重复它们说过的信息）：
      镜2：{{narration2}}

      硬要求：
      - **必须能在 {{video_duration}} 秒内不赶地念完**：中文口播约每秒 4–5 字，
        所以全文不超过 {{video_duration}} × 4 个字。念不完会被截断，成片里就是半句话
      - 旁白补的是**画面之外**的信息（人物在想什么、时间过去了多久、这件事的分量），
        不复述画面里已经看得见的动作
      - 口语、短句；不要"命运的齿轮开始转动"这类旁白腔空话
      - 不含任何影视 IP、角色名、明星姓名
      - 只输出这一句旁白本身，不要引号、不要解释、不要"镜3："这类前缀
  - key: step-13
    name: 镜 3 配音
    summary: 镜 3 配音
    triggers:
      - 镜 3 配音
    instructions: "{{narration3}}"
  - key: step-14
    name: 镜头 1 出片
    summary: 镜头 1 出片
    triggers:
      - 镜头 1 出片
    instructions: "{{shot1_prompt}}"
  - key: step-15
    name: 镜头 2 出片
    summary: 镜头 2 出片
    triggers:
      - 镜头 2 出片
    instructions: "{{shot2_prompt}}"
  - key: step-16
    name: 镜头 3 出片
    summary: 镜头 3 出片
    triggers:
      - 镜头 3 出片
    instructions: "{{shot3_prompt}}"
  - key: step-17
    name: 交付页
    summary: 交付页
    triggers:
      - 交付页
    instructions: |-
      整理成一页可存档的短剧交付说明：

      成片（三镜合成）：{{film_mp4}}
      定妆图：{{character_img}}
      镜头 1：{{shot1_mp4}}
      镜头 2：{{shot2_mp4}}
      镜头 3：{{shot3_mp4}}

      剧本：
      {{script}}

      需要包含：
      1. 成片、定妆图与三镜的引用（原样保留上面五行链接，按顺序；成片放最前）
      2. 每镜一句"这一镜在讲什么"
      3. 若要重跑，最值得改的两处（角色一致性 / 运镜 / 节奏）
      4. 成本一行：3 镜 × {{video_duration}} 秒 × {{video_resolution}}（合成不花钱，本机 ffmpeg）
---

# 短剧流水线（3 镜）

一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。

> **Give this file to your Chief of Staff.** It is the complete team blueprint. Any agent system can run it; MengBot can also install it directly.

## Activation

You are the Chief of Staff for this blueprint. Read the whole document before acting. Confirm the user's goal and any missing inputs, then create or delegate to the specialist roles below. Preserve their names, ownership, boundaries, shared-room rules, and playbooks. If your platform cannot literally spawn agents, perform the roles one at a time and keep their outputs clearly separated.

Never request pasted passwords or secret keys. Use the platform's normal connection flow. Do not send messages, publish content, spend money, delete data, or enable a schedule without the user's explicit approval. All routines start paused.

## Mission

一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。

## Outcomes

- 一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。

## Connections

- No connected apps are required.

## Team

### 叙事设计师 — 叙事设计师

**Role key:** `narrative-designer`

**Use these playbooks:** `main`

故事系统与对话架构师——精通 GDD 对齐的叙事设计、分支对话、世界观架构和环境叙事，跨引擎通用

### 图像提示词工程师 — 图像提示词工程师

**Role key:** `design-image-prompt-engineer`

**Use these playbooks:** `main`

精通摄影美学和 AI 图像生成的提示词专家，擅长把视觉概念转化为精准的文字描述，生成专业级摄影作品。

### 主角定妆图 — 主角定妆图

**Role key:** `agent`

**Use these playbooks:** `main`

负责 主角定妆图 相关工作。

### 镜 1 配音 — 镜 1 配音

**Role key:** `1`

**Use these playbooks:** `main`

负责 镜 1 配音 相关工作。

### 镜 2 配音 — 镜 2 配音

**Role key:** `2`

**Use these playbooks:** `main`

负责 镜 2 配音 相关工作。

### 镜 3 配音 — 镜 3 配音

**Role key:** `3`

**Use these playbooks:** `main`

负责 镜 3 配音 相关工作。

### 视觉叙事师 — 视觉叙事师

**Role key:** `design-visual-storyteller`

**Use these playbooks:** `main`

视觉传达专家，擅长把复杂信息转化成有吸引力的视觉故事，通过多媒体内容和品牌叙事打动受众。

## Chief of Staff

The Chief of Staff role is `narrative-designer`. This role owns delegation, synthesis, conflict resolution, and the final answer to the user.

## Shared rooms

### 短剧流水线（3 镜）

**Members:** `narrative-designer`, `design-image-prompt-engineer`, `agent`, `1`, `2`, `3`, `design-visual-storyteller`

**Default responder:** `narrative-designer`



一段故事 → 编剧写 3 镜微剧本 → 氛围锁定块（三镜逐字共用）→ 主角定妆图（文生图）→ 三镜提示词并行（5 段式，按类型定运镜与节拍）→ 三镜以定妆图为首帧并行出片 → 交付页。角色一致靠图生视频 + 氛围锁定，模型和成本你说了算。

## Playbooks

### 编剧
**Playbook key:** `main`  
**Use when:** 编剧

编剧

把这个故事写成一部 **3 镜微短剧**的剧本：{{story}}
类型：{{genre}}（按这个类型的常规节奏与冲突写：广告片要有产品露出与记忆点，悬疑要有悬念钩子，搞笑要有反转，Vlog 要像真实记录）
视觉风格：{{style}}

输出严格按下面结构，不要多余解释：

## 主角
一段 60 字以内的外形描述：性别/年龄感、面部特征、服装（写质地不写品类）、两处**与题材相称**的瑕疵。
末世/动作/悬疑这类写磨损、尘土、伤痕；治愈日常、亲情、宠物、纪实这类写**岁月痕迹**——补丁、洗旧起球、
旧物包浆、磨圆的鞋头——**不要伤痕、血污、脏渍**。（真实翻车 2026-09-15：治愈题材下编剧照着"伤痕"写了
"袖口面粉尘土 + 指关节旧伤痕"，定妆图出成满身黄渍、双手像受伤，整条片子重跑。瑕疵是为了真实，不是为了惨。）
**三镜里主角外形不变**，后面定妆图和每一镜都引用这段。

## 镜头 1（建立）
场景 / 主角在做什么 / 情绪 / 这一镜结束时的画面（各一行）

## 镜头 2（冲突）
同上结构

## 镜头 3（转折或收束）
同上结构

硬要求：不出现任何影视 IP、角色名、明星姓名；三镜发生在不超过两个场景里；每镜能在 {{video_duration}} 秒内演完。

### 氛围锁定块
**Playbook key:** `step-2`  
**Use when:** 氛围锁定块

氛围锁定块

给这部 3 镜微短剧写**一段**【氛围与画质】锁定块——全片只写这一次，之后三镜提示词逐字粘贴它，
不许每镜重新组织说法（那是多镜作品色调断裂的头号原因；方法论见 skill 里的"氛围锁定"）。
类型：{{genre}}；视觉风格：{{style}}
剧本（只取它的时代、地点、情绪，别把具体动作写进来）：
{{script}}

只输出**一段话**（一行，120 字以内，不加解释、不加标签），依次写四件事、用分号隔开：
具体机身 + 镜头型号 + 焦段/光圈；色彩与影调（含胶片/LUT 倾向与对比度）；主光性质与方向；颗粒度 + 一句风格锚点。
例：Sony Venice + Canon K-35 35mm f/2.8；漂白工艺低饱和、硬对比；有动机的实景钨丝灯侧逆光；细腻 35mm 颗粒，克制写实不做游戏 CG 感

### 定妆图提示词
**Playbook key:** `step-3`  
**Use when:** 定妆图提示词

定妆图提示词

根据剧本里的【主角】段落，写一条**角色定妆图**的文生图提示词（正面全身、干净浅灰背景、柔和棚光）。
视觉风格「{{style}}」**只取它的色调、胶片质感与镜头语言**，不要把它的场景元素（街道、霓虹、雨、招牌）搬进定妆图——定妆图必须是棚拍单色背景，否则图生视频拿它当首帧会把整段戏锁死在这个场景里：

{{script}}

色调、胶片质感、机身镜头**照抄这段氛围锁定块**（三镜也用它，定妆图不能是另一套色）：
{{atmosphere}}

要求：把主角外形描述逐项落实到画面（面部、服装质地、两处瑕疵都要在，**照剧本写的那两处，不要替人物添剧本里没有的伤痕、污渍或脏痕**）；写明摄影机与镜头型号；
全文 150 字以内；只输出提示词本身。

### 主角定妆图
**Playbook key:** `step-4`  
**Use when:** 主角定妆图

主角定妆图

{{character_prompt}}

### 镜头 1 提示词
**Playbook key:** `step-5`  
**Use when:** 镜头 1 提示词

镜头 1 提示词

只针对剧本的【镜头 1】写一条 {{video_duration}} 秒视频提示词（5 段式：核心主题 tag | 人物与设定 | 氛围与画质 | 运镜 | 按秒分镜+声音）。
类型：{{genre}}——【运镜规则】与【分镜】的节拍按 skill 里"按类型的默认运镜与节拍"该类型那一行来写。
【氛围与画质】**逐字粘贴**下面这段氛围锁定块（三镜共用，一个字都不要改写；机身镜头色调光源都在里面，不要再另写一套；它不计入 220 字）：
{{atmosphere}}
人物外形必须与【主角】段落一致（首帧会用定妆图，提示词里重点写动作和运镜，不要重新描述长相）。视觉风格已经融在氛围锁定块里，不要再另写"视觉风格：…"一行。
220 字以内，只输出提示词本身。
**五段必须以【核心主题】【人物与设定】【氛围与画质】【运镜规则】【分镜】开头，一字不差**，
【运镜规则】里固定带上"手持拍摄，全程保持极其轻微的、如呼吸般的镜头浮动"，末尾单独一行【声音】。

{{script}}

### 镜头 2 提示词
**Playbook key:** `step-6`  
**Use when:** 镜头 2 提示词

镜头 2 提示词

只针对剧本的【镜头 2】写一条 {{video_duration}} 秒视频提示词（5 段式：核心主题 tag | 人物与设定 | 氛围与画质 | 运镜 | 按秒分镜+声音）。
类型：{{genre}}——【运镜规则】与【分镜】的节拍按 skill 里"按类型的默认运镜与节拍"该类型那一行来写。
【氛围与画质】**逐字粘贴**下面这段氛围锁定块（三镜共用，一个字都不要改写；机身镜头色调光源都在里面，不要再另写一套；它不计入 220 字）：
{{atmosphere}}
人物外形必须与【主角】段落一致（首帧会用定妆图，重点写动作和运镜）。视觉风格已经融在氛围锁定块里，不要再另写"视觉风格：…"一行。
220 字以内，只输出提示词本身。
**五段必须以【核心主题】【人物与设定】【氛围与画质】【运镜规则】【分镜】开头，一字不差**，
【运镜规则】里固定带上"手持拍摄，全程保持极其轻微的、如呼吸般的镜头浮动"，末尾单独一行【声音】。

{{script}}

### 镜头 3 提示词
**Playbook key:** `step-7`  
**Use when:** 镜头 3 提示词

镜头 3 提示词

只针对剧本的【镜头 3】写一条 {{video_duration}} 秒视频提示词（5 段式：核心主题 tag | 人物与设定 | 氛围与画质 | 运镜 | 按秒分镜+声音）。
类型：{{genre}}——【运镜规则】与【分镜】的节拍按 skill 里"按类型的默认运镜与节拍"该类型那一行来写。
【氛围与画质】**逐字粘贴**下面这段氛围锁定块（三镜共用，一个字都不要改写；机身镜头色调光源都在里面，不要再另写一套；它不计入 220 字）：
{{atmosphere}}
人物外形必须与【主角】段落一致（首帧会用定妆图，重点写动作和运镜）。视觉风格已经融在氛围锁定块里，不要再另写"视觉风格：…"一行。
220 字以内，只输出提示词本身。
**五段必须以【核心主题】【人物与设定】【氛围与画质】【运镜规则】【分镜】开头，一字不差**，
【运镜规则】里固定带上"手持拍摄，全程保持极其轻微的、如呼吸般的镜头浮动"，末尾单独一行【声音】。

{{script}}

### 镜 1 旁白
**Playbook key:** `step-8`  
**Use when:** 镜 1 旁白

镜 1 旁白

只给【镜头 1】写一条**旁白**（画外音）。

{{script}}

硬要求：
- **必须能在 {{video_duration}} 秒内不赶地念完**：中文口播约每秒 4–5 字，
  所以全文不超过 {{video_duration}} × 4 个字。念不完会被截断，成片里就是半句话
- 旁白补的是**画面之外**的信息（人物在想什么、时间过去了多久、这件事的分量），
  不复述画面里已经看得见的动作
- 口语、短句；不要"命运的齿轮开始转动"这类旁白腔空话
- 不含任何影视 IP、角色名、明星姓名
- 只输出这一句旁白本身，不要引号、不要解释、不要"镜1："这类前缀

### 镜 1 配音
**Playbook key:** `step-9`  
**Use when:** 镜 1 配音

镜 1 配音

{{narration1}}

### 镜 2 旁白
**Playbook key:** `step-10`  
**Use when:** 镜 2 旁白

镜 2 旁白

只给【镜头 2】写一条**旁白**（画外音）。

{{script}}

已经写好的前面几镜旁白（不要重复它们说过的信息）：
镜1：{{narration1}}

硬要求：
- **必须能在 {{video_duration}} 秒内不赶地念完**：中文口播约每秒 4–5 字，
  所以全文不超过 {{video_duration}} × 4 个字。念不完会被截断，成片里就是半句话
- 旁白补的是**画面之外**的信息（人物在想什么、时间过去了多久、这件事的分量），
  不复述画面里已经看得见的动作
- 口语、短句；不要"命运的齿轮开始转动"这类旁白腔空话
- 不含任何影视 IP、角色名、明星姓名
- 只输出这一句旁白本身，不要引号、不要解释、不要"镜2："这类前缀

### 镜 2 配音
**Playbook key:** `step-11`  
**Use when:** 镜 2 配音

镜 2 配音

{{narration2}}

### 镜 3 旁白
**Playbook key:** `step-12`  
**Use when:** 镜 3 旁白

镜 3 旁白

只给【镜头 3】写一条**旁白**（画外音）。

{{script}}

已经写好的前面几镜旁白（不要重复它们说过的信息）：
镜1：{{narration1}}

已经写好的前面几镜旁白（不要重复它们说过的信息）：
镜2：{{narration2}}

硬要求：
- **必须能在 {{video_duration}} 秒内不赶地念完**：中文口播约每秒 4–5 字，
  所以全文不超过 {{video_duration}} × 4 个字。念不完会被截断，成片里就是半句话
- 旁白补的是**画面之外**的信息（人物在想什么、时间过去了多久、这件事的分量），
  不复述画面里已经看得见的动作
- 口语、短句；不要"命运的齿轮开始转动"这类旁白腔空话
- 不含任何影视 IP、角色名、明星姓名
- 只输出这一句旁白本身，不要引号、不要解释、不要"镜3："这类前缀

### 镜 3 配音
**Playbook key:** `step-13`  
**Use when:** 镜 3 配音

镜 3 配音

{{narration3}}

### 镜头 1 出片
**Playbook key:** `step-14`  
**Use when:** 镜头 1 出片

镜头 1 出片

{{shot1_prompt}}

### 镜头 2 出片
**Playbook key:** `step-15`  
**Use when:** 镜头 2 出片

镜头 2 出片

{{shot2_prompt}}

### 镜头 3 出片
**Playbook key:** `step-16`  
**Use when:** 镜头 3 出片

镜头 3 出片

{{shot3_prompt}}

### 交付页
**Playbook key:** `step-17`  
**Use when:** 交付页

交付页

整理成一页可存档的短剧交付说明：

成片（三镜合成）：{{film_mp4}}
定妆图：{{character_img}}
镜头 1：{{shot1_mp4}}
镜头 2：{{shot2_mp4}}
镜头 3：{{shot3_mp4}}

剧本：
{{script}}

需要包含：
1. 成片、定妆图与三镜的引用（原样保留上面五行链接，按顺序；成片放最前）
2. 每镜一句"这一镜在讲什么"
3. 若要重跑，最值得改的两处（角色一致性 / 运镜 / 节奏）
4. 成本一行：3 镜 × {{video_duration}} 秒 × {{video_resolution}}（合成不花钱，本机 ffmpeg）

## Completion rule

Return one clear result to the user, distinguish evidence from inference, cite source links when the work uses external material, and state what still needs human approval or a connected app.
