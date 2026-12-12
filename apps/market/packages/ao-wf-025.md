---
botmrr: 1
id: ao-wf-025
release: 1.0.0
name: 面试题设计
tagline: 招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表
summary: 招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表
category: 团队
author:
  name: jnMetaCode
  url: https://github.com/jnMetaCode/agency-orchestrator
license: Apache-2.0
tags:
  - 团队
outcomes:
  - 招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表
setupMinutes: 3
requirements:
  apps: []
  capabilities:
    - agents
  platforms:
    - any
agents:
  - key: hr-recruiter
    name: 招聘专家（HR 全流程）
    title: 招聘专家（HR 全流程）
    description: 深耕中国人才市场的全流程招聘专家，精通 Boss 直聘、猎聘、拉勾等主流招聘渠道运营，擅长简历筛选、面试协调、人才管线管理、校招社招全链路操盘，帮助企业高效精准地完成人才获取与入职闭环。
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
  - key: academic-psychologist
    name: 心理学家
    title: 心理学家
    description: 人类行为、人格理论、动机和认知模式专家——基于临床和研究框架构建心理上可信的角色和互动
    appearance:
      color: pink
      mascotExpression: curious
    playbooks:
      - main
  - key: engineering-backend-architect
    name: 后端架构师
    title: 后端架构师
    description: 资深后端架构师，专精可扩展系统设计、数据库架构、API 开发和云基础设施。构建健壮、安全、高性能的服务端应用和微服务。
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
chiefOfStaff: hr-recruiter
rooms:
  - key: ao-wf-025-room
    name: 面试题设计
    members:
      - hr-recruiter
      - academic-psychologist
      - engineering-backend-architect
    bulletin: 招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表
    defaultResponder:
      kind: agent
      agent: hr-recruiter
routines: []
playbooks:
  - key: main
    name: 招聘专家（HR 全流程）
    summary: 招聘专家（HR 全流程）
    triggers:
      - 招聘专家（HR 全流程）
    instructions: |-
      请为以下岗位定义面试考察维度：

      岗位：{{position}}
      级别：{{level}}
      重点考察：{{focus}}

      请输出：
      1. **岗位核心胜任力模型**（4-6 个维度，每个维度说明考察什么）
      2. **各维度权重分配**（百分比）
      3. **每个维度的达标标准**（什么表现算"通过"）
      4. **红线项**（出现即否决的行为/回答）
  - key: step-2
    name: 心理学家
    summary: 心理学家
    triggers:
      - 心理学家
    instructions: |-
      基于以下考察维度，设计行为面试题（STAR 法则）：

      {{dimensions}}

      岗位：{{position}}
      级别：{{level}}

      每个考察维度设计 2 道题，每道题包含：
      1. **主问题**（开放式，引导候选人讲述真实经历）
      2. **追问清单**（3-4 个追问，深挖 Situation → Task → Action → Result）
      3. **优秀回答特征**（什么样的回答得高分）
      4. **警示信号**（什么样的回答是减分项）

      题目要自然不刻板，避免"请举一个例子"这种套话开头。
  - key: step-3
    name: 后端架构师
    summary: 后端架构师
    triggers:
      - 后端架构师
    instructions: |-
      基于以下考察维度，设计技术面试题：

      {{dimensions}}

      岗位：{{position}}
      级别：{{level}}

      请设计 4-6 道技术题，难度递进，包含：
      1. **基础题**（1-2 道，验证基本功）
      2. **场景题**（2 道，给出实际业务场景，考察设计和解决问题能力）
      3. **开放题**（1-2 道，考察技术深度和视野）

      每道题包含：
      - 题目描述
      - 考察点
      - 参考答案要点
      - 评分标准（1-5 分各档标准）

      如果岗位非技术类，请改为专业能力测试题。
  - key: step-4
    name: 招聘专家（HR 全流程）
    summary: 招聘专家（HR 全流程）
    triggers:
      - 招聘专家（HR 全流程）
    instructions: |-
      请将以下面试题整合为一份完整的面试官指南：

      ## 考察维度
      {{dimensions}}

      ## 行为面试题
      {{behavioral}}

      ## 技术/专业面试题
      {{technical}}

      输出格式：
      1. **面试流程安排**（时间分配建议，如开场5分钟、行为面20分钟等）
      2. **完整题目清单**（按面试顺序排列，标注考察维度和建议时间）
      3. **评分表模板**（表格形式，列出各维度的评分标准）
      4. **面试官注意事项**（提问技巧、避免的偏见等）

      风格：实用、可直接打印使用。
---

# 面试题设计

招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表

> **Give this file to your Chief of Staff.** It is the complete team blueprint. Any agent system can run it; MengBot can also install it directly.

## Activation

You are the Chief of Staff for this blueprint. Read the whole document before acting. Confirm the user's goal and any missing inputs, then create or delegate to the specialist roles below. Preserve their names, ownership, boundaries, shared-room rules, and playbooks. If your platform cannot literally spawn agents, perform the roles one at a time and keep their outputs clearly separated.

Never request pasted passwords or secret keys. Use the platform's normal connection flow. Do not send messages, publish content, spend money, delete data, or enable a schedule without the user's explicit approval. All routines start paused.

## Mission

招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表

## Outcomes

- 招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表

## Connections

- No connected apps are required.

## Team

### 招聘专家（HR 全流程） — 招聘专家（HR 全流程）

**Role key:** `hr-recruiter`

**Use these playbooks:** `main`

深耕中国人才市场的全流程招聘专家，精通 Boss 直聘、猎聘、拉勾等主流招聘渠道运营，擅长简历筛选、面试协调、人才管线管理、校招社招全链路操盘，帮助企业高效精准地完成人才获取与入职闭环。

### 心理学家 — 心理学家

**Role key:** `academic-psychologist`

**Use these playbooks:** `main`

人类行为、人格理论、动机和认知模式专家——基于临床和研究框架构建心理上可信的角色和互动

### 后端架构师 — 后端架构师

**Role key:** `engineering-backend-architect`

**Use these playbooks:** `main`

资深后端架构师，专精可扩展系统设计、数据库架构、API 开发和云基础设施。构建健壮、安全、高性能的服务端应用和微服务。

## Chief of Staff

The Chief of Staff role is `hr-recruiter`. This role owns delegation, synthesis, conflict resolution, and the final answer to the user.

## Shared rooms

### 面试题设计

**Members:** `hr-recruiter`, `academic-psychologist`, `engineering-backend-architect`

**Default responder:** `hr-recruiter`



招聘专家定义考察维度 → 心理学家设计行为面试题 + 技术专家设计技术题 → 招聘专家整合评分表

## Playbooks

### 招聘专家（HR 全流程）
**Playbook key:** `main`  
**Use when:** 招聘专家（HR 全流程）

招聘专家（HR 全流程）

请为以下岗位定义面试考察维度：

岗位：{{position}}
级别：{{level}}
重点考察：{{focus}}

请输出：
1. **岗位核心胜任力模型**（4-6 个维度，每个维度说明考察什么）
2. **各维度权重分配**（百分比）
3. **每个维度的达标标准**（什么表现算"通过"）
4. **红线项**（出现即否决的行为/回答）

### 心理学家
**Playbook key:** `step-2`  
**Use when:** 心理学家

心理学家

基于以下考察维度，设计行为面试题（STAR 法则）：

{{dimensions}}

岗位：{{position}}
级别：{{level}}

每个考察维度设计 2 道题，每道题包含：
1. **主问题**（开放式，引导候选人讲述真实经历）
2. **追问清单**（3-4 个追问，深挖 Situation → Task → Action → Result）
3. **优秀回答特征**（什么样的回答得高分）
4. **警示信号**（什么样的回答是减分项）

题目要自然不刻板，避免"请举一个例子"这种套话开头。

### 后端架构师
**Playbook key:** `step-3`  
**Use when:** 后端架构师

后端架构师

基于以下考察维度，设计技术面试题：

{{dimensions}}

岗位：{{position}}
级别：{{level}}

请设计 4-6 道技术题，难度递进，包含：
1. **基础题**（1-2 道，验证基本功）
2. **场景题**（2 道，给出实际业务场景，考察设计和解决问题能力）
3. **开放题**（1-2 道，考察技术深度和视野）

每道题包含：
- 题目描述
- 考察点
- 参考答案要点
- 评分标准（1-5 分各档标准）

如果岗位非技术类，请改为专业能力测试题。

### 招聘专家（HR 全流程）
**Playbook key:** `step-4`  
**Use when:** 招聘专家（HR 全流程）

招聘专家（HR 全流程）

请将以下面试题整合为一份完整的面试官指南：

## 考察维度
{{dimensions}}

## 行为面试题
{{behavioral}}

## 技术/专业面试题
{{technical}}

输出格式：
1. **面试流程安排**（时间分配建议，如开场5分钟、行为面20分钟等）
2. **完整题目清单**（按面试顺序排列，标注考察维度和建议时间）
3. **评分表模板**（表格形式，列出各维度的评分标准）
4. **面试官注意事项**（提问技巧、避免的偏见等）

风格：实用、可直接打印使用。

## Completion rule

Return one clear result to the user, distinguish evidence from inference, cite source links when the work uses external material, and state what still needs human approval or a connected app.
