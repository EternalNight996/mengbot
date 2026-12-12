# 优化清单（15 项）与优先级

> 依据：代码检索 + 线上实测（2026-11-08）。工作量为人日估算。

## P0（阻断上线，先做）

  #   问题   现状   建议   工作量  
 --- --- --- --- --- 
  1   连接云端   cloud.mengbot.com.cn 已 200，但 accounts/composio 未解析，登录与应用连接不可用   部署 control-plane 与 composio-broker 两个 CF Worker + DNS   0.5–1 天（需 CF token）  
  13   增加订阅   Cloud 计划/试用/Dodo 结账已有，但仅 USD、无国内支付   人民币价目 + 微信/支付宝 + 席位/解锁授权   5–8 天  
  7   DeepSeek 默认模型   模型按 bot 的 modelSelection 选；DeepSeek 走 ACP 驱动，未配置实例时选择器里看不到，也没有全局默认   设置里加「默认模型」+ 未配置引导；首次启动自动选可用引擎   1–2 天  

## P1（体验与汉化，第二批）

  #   问题   现状   建议   工作量  
 --- --- --- --- --- 
  2   帮助中心   无入口（组件无引用）；docs.mengbot.com.cn 已上线   侧栏/设置加「帮助中心」→ docs 对应页；错误旁加「查看帮助」   1 天  
  3   发送反馈   无反馈 UI   设置→关于加「发送反馈」：邮件或 Cloud API（附版本/日志片段），企业版可关   1–2 天  
  4   快捷键汉化   KeyboardShortcutsModal 已有，文案可能硬编码   全部走 i18n key，补 zh   1 天  
  5   尽可能汉化   zh.json 覆盖 100%（7816 条），但组件/服务端有硬编码英文   抽 key；服务端错误码化后由客户端翻译   3–5 天（持续）  
  10   服务器汉化   同 #5，服务端返回英文错误   错误码 + 客户端映射表   2–3 天  
  12   消息提示汉化   同 #5   统一 toast/通知文案走 i18n   1–2 天  
  6   语音/电话国内厂商   TTS 走 ElevenLabs 中转；电话未接国内通道   语音：阿里云/腾讯云/讯飞/火山；电话：阿里云通信/腾讯云语音通知   语音 2 周、电话 3 周  
  9   小助手与图片国内厂商   小助手=helper model；图片仅 openai/xai/custom   helper 接 DeepSeek/Qwen/Kimi/豆包；图片接通义万相/即梦/混元   各 1–2 周  

## P2/P3（可后置）

  #   问题   现状   建议   工作量  
 --- --- --- --- --- 
  8   替代 Boat 的国内云   Boat=云端代理运行环境（boat.dev）   优先自建 Cloud Home（已有）；补充阿里云无影/火山云手机作可选后端   评估 3 天，接入 3–4 周  
  11   1Password   server/onepassword.ts 已有 SDK 集成，但 1Password 在国内不可达   不可达时隐藏入口 + 提示；提供 CSV/JSON 导入替代   2–3 天  
  14   旧版数据迁移   无迁移代码   导入向导：检测旧目录/配置、机器人、会话、密钥、Cloud 计划   2–3 周  
  15   DSH 0.2.1-rc.2 非最新   需确认当前捆绑版本与最新版本   升级 + 回归（打包/工具调用/桌面）   2–3 天  

## 两个直接问题的回答

### 7. DeepSeek 模型找不到 / 怎么选默认模型

- MengBot 的模型选择是 **per-bot**（`modelSelection: { instanceId, model }`），没有全局默认
- DeepSeek 通过 ACP 驱动接入；**没有配置实例/凭据时，模型列表里不会出现**
- 修复：设置页增加「默认模型」（新 bot 继承）；未配置时在模型选择器里显示「去配置 DeepSeek」引导；首次启动自动探测可用引擎

### 8. 国内有没有替代 Boat 的云 AI 产商

  方向   国内选项   说明  
 --- --- --- 
  云电脑/Agent 沙箱   阿里云无影（AgentBay）、华为云 Workspace、腾讯云 CloudBase   与我们 Cloud Home 同类，可做后端  
  云手机   火山引擎云手机、阿里云无影云手机   适合 App 自动化场景  
  自建   我们自己的 Cloud Home（已有）   **首选**：成本可控、数据在自己手里  

结论：**自建优先**，第三方仅作为“客户已有云”的接入选项。
## 调研结论（回答 9 个问题）

### 2. 发送反馈：前身怎么设计的

- 侧栏菜单项 `feedback`，点击走 `openExternalLink(FEEDBACK_URL)`；帮助走 `openExternalLink(HELP_CENTER_URL)`
- `app-links.ts`：`HELP_CENTER_URL = SUPPORT_EMAIL_URL`，反馈是外部链接（Discord）
- **问题：Discord 国内不可达**。建议改为：帮助→docs 站；反馈→邮件/表单/企业微信，保留外链可配置

### 3. 语音/电话：国内厂商

- 现状：TTS 走 ElevenLabs 中转（`MB_CLOUD_VOICE_URL/TOKEN`）；“电话”是手机伴侣配对，不是外呼
- 国内可接：阿里云智能语音、腾讯云语音、讯飞、火山引擎（TTS/ASR）
- 实时通话（若有）：声网 Agora、腾讯云 TRTC、阿里云 RTC
- 接入方式：保持 relay 接口不变，只换后端

### 4. 替代 Boat：有没有现成代码

- 没有。`server/boat.ts` 是 boat.dev 的客户端（runCommand/readyBoat/list/sleep/delete）
- 前身（上游）同样只用 Boat，没有其他后端
- 国内需写适配器；最接近的是阿里云无影 AgentBay（沙箱执行/浏览器）与火山云手机（ADB）

### 5. 1Password 平替

- 现状：`server/onepassword.ts` 用 @1password/sdk
- 国内/离线替代：Bitwarden（可自建，有 CLI/API）、KeePassXC（本地 .kdbx）、阿里云 KMS/腾讯云 SSM（企业）
- 建议：1Password 不可达时隐藏；先支持 Bitwarden CLI 与 KeePass 导入

### 6. 小助手（helper model）

- 实现：`server/side-jobs.ts`，配置 `helper: { instanceId, model }`，默认未设置
- **任何已配置的引擎+模型都能当小助手**，DeepSeek/Qwen/Kimi/豆包只要引擎存在即可直接接入
- 成本（示意）：DeepSeek ¥0.5–2/百万、Qwen-turbo ¥0.3–0.8/百万、豆包 lite ¥0.3/百万、Kimi ¥2–10/百万；小助手调用量小，月成本通常 <¥10

### 7. 图片：国内厂商能否直接接入

- 现状：只支持 openai / xai / custom，custom 要求 OpenAI Images 兼容（/images/generations）
- 通义万相（DashScope）、即梦/豆包（火山方舟）、混元、文心一格：**都不是 OpenAI 兼容**，需适配器
- 零代码方案：用 one-api / 302.AI 等聚合网关暴露 OpenAI 兼容接口，填进 custom
- 成本（示意）：通义万相 ¥0.1–0.3/张、即梦 ¥0.2–0.5/张、混元 ¥0.1–0.5/张、文心一格 ¥0.1–0.5/张

### 8. 迁移：参考 grokbot 框架

- 可行。两边是同源（fork），配置/机器人/会话结构接近
- 先做配置+机器人导入（1 周），再做会话与凭据（2–3 周）

### 9. DSH 版本是什么意思

- `server/drivers/acp/deepseek.ts` 写明按 `@deepseek-ai/dsh 0.2.1-rc.2`（2026-10-22）实现
- 提示“并非当前环境最新”= npm 已有更新版本，驱动注释与测试需跟着升级
- 动作：查最新版本 → 安装 → 跑 deepseek 单测与 ACP e2e → 更新注释/安装提示（1–2 天）

### 10. 国内云电脑/沙箱怎么联通本项目

适配器接口（对应 boat.ts 现有能力）：

  boat.ts   适配器方法   无影 AgentBay   火山云手机  
 --- --- --- --- 
  provision/create   createComputer   CreateSandbox   CreateInstance  
  runCommand   exec   沙箱命令   adb shell  
  screenshot   screenshot   截屏 API   adb screencap  
  upload/download   file   文件 API   adb push/pull  
  sleep/delete   life cycle   Stop/Delete   Stop/Delete  

先在 `server/cloud-computer/` 定义接口，实现 BoatProvider（现有逻辑包装）+ CloudHomeProvider（自建）；无影/云手机后续各 3–4 周。
