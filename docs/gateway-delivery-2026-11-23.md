# 聚合网关接入：本轮交付清单（2026-11-23）

一次改了两个仓库。这张表是给审阅用的：改了什么、为什么、怎么验。

## 一、客户端（`F:\MyApp\eternal\mengbot\mengbot`）

| 能力 | 文件 | 行为 |
|---|---|---|
| 能力包（默认厂商） | `server/model-catalog/capability-bundles.ts` | `mengbot` 排在表首，是设置页默认选中的厂商；静态只承诺已核实的 chat / decision |
| 远端目录 | `server/model-catalog/bundles-remote.ts`（新） | 拉 `GET /v1/catalog` 覆盖静态表：5 分钟缓存、3 秒超时、失败回退、并发单飞；只收 https / 声明过的回环 / wss |
| 逐能力覆盖 | `server/vendor-bundles.ts` | `bundlePlan(vendor, {overrides})`：主厂商填满，`overrides[cap]` 换厂商；每槽回带来源；选了做不到的直接报错 |
| 路由 | `server/routes/vendor-bundles.ts` | `GET /api/vendor-bundles`、`POST /api/vendor-bundles/plan`（接受 `overrides`） |
| 一屏七能力 | `src/components/VendorBundleSettings.tsx` | 每个能力行带「来源」下拉，只在真有第二个厂商能填时出现；保存后回报 `pictures ← 火山方舟` |
| 挂载位置 | `src/components/keys/KeysPage.tsx` | 从 Voice 段挪到 AI 页顶部（`AiProviderAccounts` 的 body），七能力同屏 |
| 视频标准形态 | `server/media-generation.ts`、`server/config.ts` | `videoGen.protocol = "openai-video"`：`POST /videos` → `GET /videos/{id}` → `GET /videos/{id}/content`；不写则仍是 Ark 任务形态 |
| 模型列表信标签 | `server/drivers/openai-compat.ts` | `chatCapabilityOf()`：`/models` 带 `x_capability` 就按标签过滤，没带才退回名字形态判断 |
| 语音带钥匙 | `server/tts/chatterbox.ts`、`server/tts/index.ts`、`server/config.ts` | `tts.compatKey` 作 Bearer，只发给 `tts.baseUrl`；本地服务器不填就不发 |
| 决策识别聚合 | `src/components/keys/domestic-presets.ts` | `DECIDER_PRESETS` 首位 `mengbotDecider`，界面显示「MengBot」而非裸 model id |
| 聚合额度卡 | `server/gateway-account.ts`（新）、`server/routes/gateway-account.ts`（新）、`src/components/keys/AggregateQuotaCard.tsx` | 服务端代查 `/entitlements`（缺余额再查 `/balance`），只对白名单主机发请求，钥匙不出服务端；卡片显示订阅、梦币、本期用量、覆盖能力、未开放能力 |
| 实时语音占位 | `shared/live-providers.ts` | `mengbot` 条目带 `unavailable`：网关 WS 未上线时界面给原话，不给必然失败的开关 |
| 凭据槽位 | `shared/credential-request.ts`、`electron/credential-patch.mjs`、`src/state/config-status.ts`、`server/key/key-hint.ts`、`src/types/ogb.d.ts`、`src/components/keys/key-catalog.ts` | 新增 `ttsCompatKey` 一把钥匙的完整路径（设置页有行、主进程能存、服务端能报状态） |
| 环境变量 | `.env.example` | `MB_GATEWAY_HOSTS`（额外网关白名单）、`MB_TTS_COMPAT_KEY` |

## 二、聚合网关（`F:\MyApp\eternal\mengbot-apikey`）

| 能力 | 文件 | 行为 |
|---|---|---|
| 能力包目录 | `server/catalog.mjs` | 七能力的 `protocol` / `path`；`capability_status` 区分 ok / blocked / unsupported |
| 视频翻译 | `server/video.mjs`（新） | 对外 OpenAI `/v1/videos`，对内 Ark `/contents/generations/tasks`；产物地址只认 https，边下边转、200MB 上限 |
| 接线 | `server/index.mjs` | `capability === "video"` 时先走翻译层，其余 `/v1/*` 仍原样透传 |
| 自检 | `scripts/test-video.mjs`（新）、`package.json` | 11 项，全部假上游；已挂进 `npm test` 与 `npm run check` |
| 文档 | `ARCHITECTURE.md` §8 | 视频路由的纪律：钥匙透传、SSRF 边界、错误码不翻译 |

## 三、验证口径

```bash
# 客户端
pnpm typecheck                     # 0 错误
pnpm exec vitest run <相关目录>     # 本轮 108 + 19 + 12 用例均通过
pnpm lint                          # 改动文件 0 warning
pnpm i18n:check                    # 8527 条，zh 100%

# 网关
npm run check && node scripts/test-video.mjs && npm test
```

## 四、还没做的（不在本轮）

1. **渠道属实**：`GET /v1/catalog` 的 `capability_status` 只反映渠道声明；视频/实时语音的真实通路要在生产机上跑一次 `curl /api/channels` 才作数。
2. **realtime WS**：gpt-load 的实时语音是独立协议，确认形态后再写 upgrade 代理 + 配额。
3. **订阅 plan**：网关目前 `plan: null`，全部走梦币；卡片已经能显示 plan，等网关开通即可。
