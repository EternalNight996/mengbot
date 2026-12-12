# P1 账号直连 · 客户端 mock

这是 `F:\MengBotJob\mengbot-apikey\docs\ui-refactor-spec.md` 第 7、9 节的客户端侧验证件，**不接生产、不改 apikey 仓、不改任何生产配置**。

- 设计、改动清单、风险：见 [design.md](./design.md)
- 纯客户端流程：`lib/contract.mjs`、`lib/flow.mjs`
- 本地假 device 端点：`lib/mock-server.mjs`
- 可跑演示：`demo.mjs`
- 测试：`test/flow.test.mjs`

## 跑法

在本仓库根目录：

```powershell
# 1) 端到端演示：start → 批准 → 拿令牌 → 读模型/梦币 → 一次性校验 → 吊销后 401
node experiments/account-direct/demo.mjs

# 2) 单测（本机沙箱禁止 node --test 起子进程时，用 --test-isolation=none）—— 11/11
node --test --test-isolation=none experiments/account-direct/test/flow.test.mjs
```

普通桌面环境可以去掉 `--test-isolation=none`；Windows 沙箱里默认的 `node --test` 会 `spawn EPERM`，这不是测试失败。

## 演示输出（实测，端口/代码随机）

```text
mock gateway: http://127.0.0.1:53362

1) runDeviceFlow：start → 浏览器批准 → 轮询拿令牌
   user_code=2ZDP-GZ2H
   verification_uri=http://127.0.0.1:53362/device
   verification_uri_complete=http://127.0.0.1:53362/device?code=2ZDP-GZ2H
   有效期至 2026-11-23T19:25:20.255Z
   轮询 #1: 等待批准
   轮询 #2: 等待批准
   token=mb_acct_…CA1c  user=mock@example.test

2) 令牌只发一次：同一 device_code 再换一次
   第一次 mb_acct_…-SLU
   第二次 409 / consumed，符合规格

3) 用令牌读模型与梦币余额
   status=ok models=4 dreamcoin=1200 plan=null

4) 吊销设备后，旧令牌 401 → 需要重新授权
   status=reauth-required reason=device_revoked

PASS：mock 设备流、一次性令牌、余额读取、吊销后重授权全部通过
```

## 边界

- 这是 Node 验证件，不是 Electron 成品；`safeStorage`、`shell.openExternal`、`net.fetch` 的真实接入在 design.md 的改动清单里。
- mock 已按 P0 现网 `server/devices.mjs` 校准：202 pending + `interval`、`verification_uri_complete`、`{error,code}` 错误体、`start {name}`、token `expires_in:null`。
- `/v1/entitlements` 形状对齐 P0（`plan:null`、`balance:{dreamcoin,cny}`、余额 0 时 caps 全 false）。
- 任何打印的令牌都已 mask；测试断言里也不出现完整令牌。
