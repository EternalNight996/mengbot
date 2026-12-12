---
botmrr: 1
id: ao-wf-017
release: 1.0.0
name: API 文档生成
tagline: 分析代码生成 API 文档 → 验证完整性 → 输出最终文档
summary: 分析代码生成 API 文档 → 验证完整性 → 输出最终文档
category: 团队
author:
  name: jnMetaCode
  url: https://github.com/jnMetaCode/agency-orchestrator
license: Apache-2.0
tags:
  - 团队
outcomes:
  - 分析代码生成 API 文档 → 验证完整性 → 输出最终文档
setupMinutes: 3
requirements:
  apps: []
  capabilities:
    - agents
  platforms:
    - any
agents:
  - key: engineering-technical-writer
    name: 技术文档工程师
    title: 技术文档工程师
    description: 专精于开发者文档、API 参考、README 和教程的技术写作专家。把复杂的工程概念转化为清晰、准确、开发者真正会读也用得上的文档。
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
  - key: testing-api-tester
    name: API 测试员
    title: API 测试员
    description: 专注于全面 API 验证、性能测试和质量保证的 API 测试专家，覆盖所有系统和第三方集成
    appearance:
      color: purple
      mascotExpression: curious
    playbooks:
      - main
chiefOfStaff: engineering-technical-writer
rooms:
  - key: ao-wf-017-room
    name: API 文档生成
    members:
      - engineering-technical-writer
      - testing-api-tester
    bulletin: 分析代码生成 API 文档 → 验证完整性 → 输出最终文档
    defaultResponder:
      kind: agent
      agent: engineering-technical-writer
routines: []
playbooks:
  - key: main
    name: 技术文档工程师
    summary: 技术文档工程师
    triggers:
      - 技术文档工程师
    instructions: |-
      请分析以下 API 代码，生成完整的 API 文档：

      ## API 代码
      {{api_code}}

      ## 上下文信息
      {{api_context}}

      请按以下结构生成文档：

      ### 对每个 API 端点，请提供：
      1. **接口路径**：HTTP 方法 + URL
      2. **功能描述**：简洁说明接口用途
      3. **请求参数**：
         - Path 参数（类型、是否必填、说明）
         - Query 参数（类型、是否必填、默认值、说明）
         - Body 参数（完整的 JSON Schema，含嵌套结构）
      4. **请求头**：需要的认证头和自定义头
      5. **响应格式**：
         - 成功响应（状态码 + 示例 JSON）
         - 错误响应（各错误状态码 + 示例）
      6. **调用示例**：cURL 命令示例

      文档风格要求：清晰、准确、面向开发者。
  - key: step-2
    name: API 测试员
    summary: API 测试员
    triggers:
      - API 测试员
    instructions: |-
      请审查以下 API 文档的完整性和准确性：

      ## API 文档草稿
      {{api_doc_draft}}

      ## 原始 API 代码（供对照）
      {{api_code}}

      请检查以下方面：
      1. **完整性**：是否所有端点都已记录、是否有遗漏的参数或响应字段
      2. **准确性**：参数类型是否正确、必填/选填标注是否与代码一致
      3. **示例有效性**：请求和响应示例是否合法、是否能实际运行
      4. **错误处理**：是否记录了常见错误状态码和错误消息格式
      5. **一致性**：命名风格、描述格式是否全文一致

      请输出：
      - 发现的问题清单（按严重程度排序）
      - 每个问题的具体修改建议
  - key: step-3
    name: 技术文档工程师
    summary: 技术文档工程师
    triggers:
      - 技术文档工程师
    instructions: |-
      请根据审查反馈，修正并输出最终版 API 文档：

      ## 文档草稿
      {{api_doc_draft}}

      ## 审查反馈
      {{validation_report}}

      请：
      1. 逐条修复审查中指出的所有问题
      2. 确保文档格式统一、排版美观
      3. 在文档开头添加概览部分（API 列表、认证说明、通用错误码）
      4. 在文档末尾添加更新日志模板

      输出完整的、可直接使用的 API 文档。
---

# API 文档生成

分析代码生成 API 文档 → 验证完整性 → 输出最终文档

> **Give this file to your Chief of Staff.** It is the complete team blueprint. Any agent system can run it; MengBot can also install it directly.

## Activation

You are the Chief of Staff for this blueprint. Read the whole document before acting. Confirm the user's goal and any missing inputs, then create or delegate to the specialist roles below. Preserve their names, ownership, boundaries, shared-room rules, and playbooks. If your platform cannot literally spawn agents, perform the roles one at a time and keep their outputs clearly separated.

Never request pasted passwords or secret keys. Use the platform's normal connection flow. Do not send messages, publish content, spend money, delete data, or enable a schedule without the user's explicit approval. All routines start paused.

## Mission

分析代码生成 API 文档 → 验证完整性 → 输出最终文档

## Outcomes

- 分析代码生成 API 文档 → 验证完整性 → 输出最终文档

## Connections

- No connected apps are required.

## Team

### 技术文档工程师 — 技术文档工程师

**Role key:** `engineering-technical-writer`

**Use these playbooks:** `main`

专精于开发者文档、API 参考、README 和教程的技术写作专家。把复杂的工程概念转化为清晰、准确、开发者真正会读也用得上的文档。

### API 测试员 — API 测试员

**Role key:** `testing-api-tester`

**Use these playbooks:** `main`

专注于全面 API 验证、性能测试和质量保证的 API 测试专家，覆盖所有系统和第三方集成

## Chief of Staff

The Chief of Staff role is `engineering-technical-writer`. This role owns delegation, synthesis, conflict resolution, and the final answer to the user.

## Shared rooms

### API 文档生成

**Members:** `engineering-technical-writer`, `testing-api-tester`

**Default responder:** `engineering-technical-writer`



分析代码生成 API 文档 → 验证完整性 → 输出最终文档

## Playbooks

### 技术文档工程师
**Playbook key:** `main`  
**Use when:** 技术文档工程师

技术文档工程师

请分析以下 API 代码，生成完整的 API 文档：

## API 代码
{{api_code}}

## 上下文信息
{{api_context}}

请按以下结构生成文档：

### 对每个 API 端点，请提供：
1. **接口路径**：HTTP 方法 + URL
2. **功能描述**：简洁说明接口用途
3. **请求参数**：
   - Path 参数（类型、是否必填、说明）
   - Query 参数（类型、是否必填、默认值、说明）
   - Body 参数（完整的 JSON Schema，含嵌套结构）
4. **请求头**：需要的认证头和自定义头
5. **响应格式**：
   - 成功响应（状态码 + 示例 JSON）
   - 错误响应（各错误状态码 + 示例）
6. **调用示例**：cURL 命令示例

文档风格要求：清晰、准确、面向开发者。

### API 测试员
**Playbook key:** `step-2`  
**Use when:** API 测试员

API 测试员

请审查以下 API 文档的完整性和准确性：

## API 文档草稿
{{api_doc_draft}}

## 原始 API 代码（供对照）
{{api_code}}

请检查以下方面：
1. **完整性**：是否所有端点都已记录、是否有遗漏的参数或响应字段
2. **准确性**：参数类型是否正确、必填/选填标注是否与代码一致
3. **示例有效性**：请求和响应示例是否合法、是否能实际运行
4. **错误处理**：是否记录了常见错误状态码和错误消息格式
5. **一致性**：命名风格、描述格式是否全文一致

请输出：
- 发现的问题清单（按严重程度排序）
- 每个问题的具体修改建议

### 技术文档工程师
**Playbook key:** `step-3`  
**Use when:** 技术文档工程师

技术文档工程师

请根据审查反馈，修正并输出最终版 API 文档：

## 文档草稿
{{api_doc_draft}}

## 审查反馈
{{validation_report}}

请：
1. 逐条修复审查中指出的所有问题
2. 确保文档格式统一、排版美观
3. 在文档开头添加概览部分（API 列表、认证说明、通用错误码）
4. 在文档末尾添加更新日志模板

输出完整的、可直接使用的 API 文档。

## Completion rule

Return one clear result to the user, distinguish evidence from inference, cite source links when the work uses external material, and state what still needs human approval or a connected app.
