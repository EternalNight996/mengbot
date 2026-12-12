---
botmrr: 1
id: ao-wf-011
release: 1.0.0
name: 内容发布流程
tagline: 选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单
summary: 选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单
category: 团队
author:
  name: jnMetaCode
  url: https://github.com/jnMetaCode/agency-orchestrator
license: Apache-2.0
tags:
  - 团队
outcomes:
  - 选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单
setupMinutes: 3
requirements:
  apps: []
  capabilities:
    - agents
  platforms:
    - any
agents:
  - key: marketing-content-creator
    name: 内容创作者
    title: 内容创作者
    description: 擅长多平台内容策划与创作的内容专家，能在不同渠道用不同语言讲同一个好故事，让每一篇内容都带来可衡量的价值。
    appearance:
      color: orange
      mascotExpression: curious
    playbooks:
      - main
  - key: design-brand-guardian
    name: 品牌守护者
    title: 品牌守护者
    description: 专精品牌形象开发、一致性维护和战略品牌定位的品牌策略师和品牌守护专家
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
  - key: support-legal-compliance-checker
    name: 法务合规员
    title: 法务合规员
    description: 专业的法律合规专家，确保业务运营、数据处理和内容创作符合多个司法管辖区的相关法律法规和行业标准。
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
chiefOfStaff: marketing-content-creator
rooms:
  - key: ao-wf-011-room
    name: 内容发布流程
    members:
      - marketing-content-creator
      - design-brand-guardian
      - support-legal-compliance-checker
    bulletin: 选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单
    defaultResponder:
      kind: agent
      agent: marketing-content-creator
routines: []
playbooks:
  - key: main
    name: 内容创作者
    summary: 内容创作者
    triggers:
      - 内容创作者
    instructions: |-
      请为以下主题制定内容策划方案：

      主题：{{topic}}
      平台：{{platform}}

      请输出：
      1. 选题角度
      2. 目标受众
      3. 内容大纲
      4. 预期效果
  - key: step-2
    name: 内容创作者
    summary: 内容创作者
    triggers:
      - 内容创作者
    instructions: |-
      根据以下策划方案撰写完整文案：

      {{content_plan}}

      平台：{{platform}}
      要求：符合平台调性，有吸引力
  - key: step-3
    name: 品牌守护者
    summary: 品牌守护者
    triggers:
      - 品牌守护者
    instructions: |-
      请审核以下文案是否符合品牌规范：

      {{copy}}

      审核要点：
      1. 品牌调性一致性
      2. 用语规范性
      3. 视觉建议
      如合格请回复「通过」，否则给出具体修改意见。
  - key: step-4
    name: 内容创作者
    summary: 内容创作者
    triggers:
      - 内容创作者
    instructions: |-
      根据品牌审核反馈修改文案（第 {{_loop_iteration}} 轮修改）：

      原稿：
      {{copy}}

      审核意见：
      {{brand_feedback}}

      请输出修改后的完整文案。
  - key: step-5
    name: 法务合规员
    summary: 法务合规员
    triggers:
      - 法务合规员
    instructions: |-
      请对以下即将发布的内容进行法务合规审查：

      {{copy}}

      审查要点：
      1. 广告法合规性
      2. 知识产权风险
      3. 敏感词检查
      4. 免责声明建议
  - key: step-6
    name: 内容创作者
    summary: 内容创作者
    triggers:
      - 内容创作者
    instructions: |-
      综合以下信息，输出最终发布清单：

      最终文案：
      {{copy}}

      法务审查：
      {{legal_report}}

      平台：{{platform}}

      请输出：
      1. 发布时间建议
      2. 标签/话题建议
      3. 注意事项
---

# 内容发布流程

选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单

> **Give this file to your Chief of Staff.** It is the complete team blueprint. Any agent system can run it; MengBot can also install it directly.

## Activation

You are the Chief of Staff for this blueprint. Read the whole document before acting. Confirm the user's goal and any missing inputs, then create or delegate to the specialist roles below. Preserve their names, ownership, boundaries, shared-room rules, and playbooks. If your platform cannot literally spawn agents, perform the roles one at a time and keep their outputs clearly separated.

Never request pasted passwords or secret keys. Use the platform's normal connection flow. Do not send messages, publish content, spend money, delete data, or enable a schedule without the user's explicit approval. All routines start paused.

## Mission

选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单

## Outcomes

- 选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单

## Connections

- No connected apps are required.

## Team

### 内容创作者 — 内容创作者

**Role key:** `marketing-content-creator`

**Use these playbooks:** `main`

擅长多平台内容策划与创作的内容专家，能在不同渠道用不同语言讲同一个好故事，让每一篇内容都带来可衡量的价值。

### 品牌守护者 — 品牌守护者

**Role key:** `design-brand-guardian`

**Use these playbooks:** `main`

专精品牌形象开发、一致性维护和战略品牌定位的品牌策略师和品牌守护专家

### 法务合规员 — 法务合规员

**Role key:** `support-legal-compliance-checker`

**Use these playbooks:** `main`

专业的法律合规专家，确保业务运营、数据处理和内容创作符合多个司法管辖区的相关法律法规和行业标准。

## Chief of Staff

The Chief of Staff role is `marketing-content-creator`. This role owns delegation, synthesis, conflict resolution, and the final answer to the user.

## Shared rooms

### 内容发布流程

**Members:** `marketing-content-creator`, `design-brand-guardian`, `support-legal-compliance-checker`

**Default responder:** `marketing-content-creator`



选题策划 → 文案撰写 → 品牌审核（不通过打回修改，最多 3 轮）→ 法务合规 → 发布清单

## Playbooks

### 内容创作者
**Playbook key:** `main`  
**Use when:** 内容创作者

内容创作者

请为以下主题制定内容策划方案：

主题：{{topic}}
平台：{{platform}}

请输出：
1. 选题角度
2. 目标受众
3. 内容大纲
4. 预期效果

### 内容创作者
**Playbook key:** `step-2`  
**Use when:** 内容创作者

内容创作者

根据以下策划方案撰写完整文案：

{{content_plan}}

平台：{{platform}}
要求：符合平台调性，有吸引力

### 品牌守护者
**Playbook key:** `step-3`  
**Use when:** 品牌守护者

品牌守护者

请审核以下文案是否符合品牌规范：

{{copy}}

审核要点：
1. 品牌调性一致性
2. 用语规范性
3. 视觉建议
如合格请回复「通过」，否则给出具体修改意见。

### 内容创作者
**Playbook key:** `step-4`  
**Use when:** 内容创作者

内容创作者

根据品牌审核反馈修改文案（第 {{_loop_iteration}} 轮修改）：

原稿：
{{copy}}

审核意见：
{{brand_feedback}}

请输出修改后的完整文案。

### 法务合规员
**Playbook key:** `step-5`  
**Use when:** 法务合规员

法务合规员

请对以下即将发布的内容进行法务合规审查：

{{copy}}

审查要点：
1. 广告法合规性
2. 知识产权风险
3. 敏感词检查
4. 免责声明建议

### 内容创作者
**Playbook key:** `step-6`  
**Use when:** 内容创作者

内容创作者

综合以下信息，输出最终发布清单：

最终文案：
{{copy}}

法务审查：
{{legal_report}}

平台：{{platform}}

请输出：
1. 发布时间建议
2. 标签/话题建议
3. 注意事项

## Completion rule

Return one clear result to the user, distinguish evidence from inference, cite source links when the work uses external material, and state what still needs human approval or a connected app.
