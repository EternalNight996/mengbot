# OpenAPI 规范

MengBot Cloud 对外接口的机器可读契约，供外部集成方导入 Postman / Insomnia，或用 `openapi-generator` 生成 SDK。

| 文件 | 覆盖 | host |
| --- | --- | --- |
| `mengbot-cloud-api.yaml` | 令牌自检、账号权益、桌面会话、webhook 事件 | `api.mengbot.com.cn` |
| `mengbot-oidc.yaml` | OIDC 授权码 / 令牌 / 用户信息 / JWKS | `accounts.mengbot.com.cn` |

## 对外地址（部署后可用）

```
https://api.mengbot.com.cn/openapi.json        # Cloud API
https://api.mengbot.com.cn/openapi-oidc.json   # OIDC
```

外部集成方直接拉这两个 URL，不再互相传文件。响应 `cache-control: public, max-age=300`，允许跨域。

## 生成与校验

```bash
pnpm openapi:build   # yaml -> server/pay/openapi.*.json（随镜像发布）
pnpm openapi:check   # 校验 json 是否最新 + spec 与 server.ts 路由是否一致
```

`openapi:check` 做两件事：

1. **生成物新鲜度**：yaml 改了但 json 没重新生成 → 失败；
2. **双向漂移**：spec 声明的路径在 `server/pay/server.ts` 里必须存在；源码里出现的新路由必须在 spec 登记（内部路由见脚本里的 `IGNORED`）。

CI 里跑 `pnpm openapi:check` 就能防住"改了路由忘了改文档"。

## 使用

```bash
# 导入 Postman：File → Import → 选择 yaml 或上面的 URL
# 生成 TypeScript 客户端
npx @openapitools/openapi-generator-cli generate \
  -i docs/openapi/mengbot-cloud-api.yaml \
  -g typescript-fetch -o ./generated/mengbot
```

## 维护约定

- **本仓库是唯一事实源**：外部集成方不维护自己的副本，避免契约漂移。
- 改接口的 PR 必须同步改这里，并跑 `pnpm openapi:check`；字段只增不删，破坏性变更升 `cloudContractVersion`。
- `security` 顶层默认 `bearerAuth`；免鉴权端点显式写 `security: []`。
- 时间字段：API 内为毫秒整数；webhook 的 `expiresAt` 为 ISO 8601 字符串（对齐合作方实现）。
- 文本说明用中文，机器标识（字段名、错误码、枚举值）保持英文。
