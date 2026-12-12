# 云桌面 provider 对接约定（第三方厂商）

> 我们只做「账号 + 订阅 + 权益 + 调度」，实例跑在厂商那边。
> 业务侧代码只依赖 `CloudDesktopProvider`（[server/pay/cloud-desktop.ts](../../../server/pay/cloud-desktop.ts)），
> 换厂商 = 换一个适配器，业务逻辑与页面不动。

## 1. 选择与配置

| 环境变量 | 说明 | 默认 |
| --- | --- | --- |
| `CLOUD_DESKTOP_PROVIDER` | `mock`（本地/预发，秒级就绪、零成本）或 `generic`（REST） | `mock` |
| `CLOUD_DESKTOP_API_BASE` | generic 的 base URL，如 `https://api.vendor.example/v1` | 空 |
| `CLOUD_DESKTOP_API_TOKEN` | generic 的 Bearer token，**只在服务端** | 空 |
| `CLOUD_DESKTOP_SKUS` | **已不参与订阅发货**：保留给存量台账/查账；订阅付款一律不开，只有 `kind=addon` 加购单才开 | 空 |
| `CLOUD_DESKTOP_GRACE_DAYS` | 到期后先停用、宽限几天 | 3 |
| `CLOUD_DESKTOP_RELEASE_DAYS` | 到期后第几天彻底回收 | 7 |
| `CLOUD_DESKTOP_MAX_PER_USER` | 每账号最多几台 | 1 |
| `CLOUD_DESKTOP_MAX_ATTEMPTS` | 开通失败自动重试上限 | 4 |

配了 `generic` 但缺 base/token 时会自动回落到 `mock`（并在日志里体现），不会让支付链路挂住。

**订阅不含云电脑。** 公开订阅页写的是「订阅本身不含云电脑」。无论 `CLOUD_DESKTOP_SKUS` 是未配置、空串，还是旧的默认值 `pro,max`，订阅付款都不会自动开通；新销售一律走 `kind=addon` 云电脑加购单。该变量只保留给存量台账/查账。

## 2. provider 需要实现的 HTTP 面（generic 适配器按这个调）

| 方法 | 路径 | 入参 | 出参 |
| --- | --- | --- | --- |
| POST | `/desktops` | `{email, planSku, region?, idempotencyKey}` | `{id, status?, connectUrl?, meta?}` |
| GET | `/desktops/{id}` | — | `{status, connectUrl?, meta?}` |
| POST | `/desktops/{id}/suspend` | — | 任意 |
| POST | `/desktops/{id}/resume` | — | 任意 |
| DELETE | `/desktops/{id}` | — | 任意 |

- `status` 取值会被映射成我们的状态机：`running/ready/active → ready`，`stopped/suspended → suspended`，
  `failed/error → failed`，`deleted/released → released`，其余按 `provisioning` 处理。
- `idempotencyKey` 用我们的订单号：同一个 key 重复 POST 必须返回同一台实例（厂商不支持幂等时，
  我们本地的 `order_id` 唯一键也会拦住重复开通）。
- `connectUrl` 建议是**一次性/短时**地址；长期地址会被用户存下来，退订后仍然能进。

如果厂商的字段不一样（例如无影的 `DesktopId`、腾讯云的 `InstanceId`），在这里换适配器即可，
不要把字段映射塞进业务代码。

## 3. 我们保证的行为（厂商侧不需要关心）

- 支付成功 → 异步开通；**支付接口不会等厂商**。
- 开通失败：`failed` + `last_error`，每 5 分钟自动重试，最多 `CLOUD_DESKTOP_MAX_ATTEMPTS` 次；
  运营在 `/admin` 可手动「重试」。
- 订阅到期：宽限 `GRACE_DAYS` 天后 `suspend`；到 `RELEASE_DAYS` 天仍没续费 → `destroy` + `released`。
- 续费/升级：延长 `expires_at`，已 `suspended` 的直接 `resume`。
- 退款（全额）：运营触发 `release`，实例被回收；部分退款不回收，按剩余期结束。
- 对账：每 5 分钟拉一次 `GET /desktops/{id}` 覆盖本地状态。

## 4. 验收清单（换厂商时照着做）

1. `CLOUD_DESKTOP_PROVIDER=generic` + base/token 后重启，日志无回落提示；
2. 后台给测试账号开一个月订阅 → 30 秒内 `/api/admin/cloud-desktops` 出现 `ready`，`external_id` 是厂商 id；
3. 账户页「云端电脑」点「打开桌面」能进（`connectUrl` 有效）；
4. 后台「停用」→ 厂商侧实例确实停机；「启动」→ 恢复；
5. 把 `expires_at` 改到过去（测试库）→ 5 分钟内自动 `suspended`；把时间再推 `RELEASE_DAYS` 天 → `released` 且厂商侧已删；
6. 断开 token（模拟厂商故障）→ 开通落 `failed` 且支付仍然成功；恢复 token 后对账自动补齐。


## 腾讯云云桌面（CVD）适配器（2026-11-16）

| 项 | 内容 |
| --- | --- |
| 代码 | `server/pay/providers/tc3.ts`（TC3-HMAC-SHA256 签名）、`providers/tencent-cvd.ts`（provider 实现）、`providers/tencent-probe.ts`（只读探针） |
| 开关 | `CLOUD_DESKTOP_PROVIDER=tencent-cvd` |
| 必填 | `TENCENT_SECRET_ID` / `TENCENT_SECRET_KEY` / `TENCENT_REGION` / `TENCENT_CVD_IMAGE_ID` / `TENCENT_CVD_INSTANCE_TYPE` |
| 可选 | `TENCENT_CVD_HOST`（默认 cvd.tencentcloudapi.com）、`TENCENT_CVD_VERSION`（默认 2023-01-01）、`TENCENT_CVD_ACTIONS`（动作名覆盖） |
| 动作映射 | create→`CreateDesktops`、get→`DescribeDesktops`、suspend→`StopDesktops`、resume→`StartDesktops`、destroy→`DeleteDesktops` |
| 状态映射 | RUNNING/NORMAL→ready、STOPPED→suspended、DELETED→released、FAILED→failed，其余→provisioning |
| 自测 | `server/pay/providers/tencent-cvd.test.ts`：签名三段 + provider 契约 + 错误透传，8 条全绿（用假 fetch，不打真网） |
| 拿到凭证后 | 在源站跑 `node --experimental-strip-types /app/server/pay/providers/tencent-probe.ts <DesktopId>`（或 `docker exec mengbot-pay node ...`）先只读验证签名与权限 |

> 内测期动作名/参数若与文档不一致，**改 `TENCENT_CVD_ACTIONS` 即可**，不用改代码。

## 腾讯云 CVD 实测记录（2026-11-16）

结论：签名与凭证都正确，但这个账号没有 cvd 服务的 API 权限（产品还在内测白名单阶段）。

| 调用 | 结果 |
| --- | --- |
| cvm DescribeRegions（2017-03-12） | OK，返回 RegionSet → 证明 TC3 签名正确、密钥有效 |
| cvm DescribeInstances | OK，TotalCount=0 |
| cvd DescribeInstances（2026-10-28，广州/上海/北京） | InvalidAction：action 在 service=cvd 里不存在 |
| cvd + 故意错版本/错动作 | 同样 InvalidAction → 网关不按版本报错，是该账号看不到 cvd 任何动作 |

真实接口名（2026-10-27 首发清单，已写进适配器默认值）：CreateInstances / DescribeInstances / StartInstances / StopInstances / TerminateInstances / BindInstances / DescribeImages / DescribeUsers。

开通前要做的：向腾讯云提工单或找商务，把账号 UIN/APPID 加进云桌面 API 内测白名单，并说明需要上面这几个接口（含创建后绑定用户）。

## 腾讯云 CVD 真机验证结果（2026-11-16，已跑通）

腾讯云回复说这 7 个接口是正式开放的，配好 CAM 即可。实测确认：

| 调用 | 结果 |
| --- | --- |
| cvd DescribeInstances（Version **2020-11-04**，PageNumber/PageSize 必填） | OK：返回 InstanceList / Total |
| cvd DescribeImages | OK：88 个镜像，含 Ubuntu 20.04（img-ipxgoegw）、Windows 2019 等 |
| vpc DescribeVpcs / DescribeSubnets | OK：vpc-jwdf44cn / subnet-jwjvz8mu（广州） |
| cvd CreateInstances（DryRun=true） | **DryRunOperation**（= 预检通过：权限、参数、库存都 OK） |

CreateInstances 必填/关键参数（实测有效）：

```json
{
  "InstanceType": "S3L.LARGE8",
  "ImageId": "img-ipxgoegw",
  "SystemDisk": { "DiskType": "CLOUD_SSD", "DiskSize": 50 },
  "VirtualPrivateCloud": { "VpcId": "vpc-jwdf44cn", "SubnetId": "subnet-jwjvz8mu" },
  "InstanceName": "mengbot-xxx",
  "InstanceCount": 1,
  "ChargeType": "POSTPAID_BY_HOUR",
  "DryRun": true
}
```

状态枚举（DescribeInstances 的 Status）：RUNNING/USING→ready、STOPPED→suspended、SHUTDOWN/DELETED→released、LAUNCH_FAILED→failed、其余→provisioning。

已写入 pay.env（provider 仍是 manual，随时可切）：TENCENT_REGION=ap-guangzhou、IMAGE_ID=img-ipxgoegw、INSTANCE_TYPE=S3L.LARGE8、VPC/SUBNET、CHARGE_TYPE=POSTPAID_BY_HOUR。

## 真机端到端验证（2026-11-16 完成）

生产 `CLOUD_DESKTOP_PROVIDER=tencent-cvd`，用真实凭证跑通一台：

| 步骤 | 结果 |
| --- | --- |
| 下单 `cloud-40h` ¥49 → 支付确认 | 触发 `CreateInstances`，返回实例 `cdi-nbgv5t6lagwpttw` |
| 腾讯云侧状态 | PENDING → **RUNNING**（约 60 秒） |
| 数据库行 | `status=ready`、`external_id=cdi-…`、`ready_at` 已写 |
| 回收 | `TerminateInstances` → 腾讯云 TERMINATING → 实例消失 |
| 清理 | 测试订单/用户/会话/实例行全部删除 |

### 踩到并修掉的坑

`StopInstances / StartInstances / TerminateInstances` 的入参是 **`InstanceIds`**，不是 `DesktopIds`；写错时腾讯云返回 `MissingParameter: InstanceIds`，而旧的 `releaseDesktop` 仍把状态写成 `released` → **机器继续计费**。
已修：provider 三个动作统一用 `InstanceIds`，并在测试里加断言（`expect(payload.InstanceIds).toEqual([...])`）。

### 待补（不影响开通）

- `connectUrl` 目前为空：CVD 的登录信息要用 `DescribeInstanceLoginMsg` / `DescribeInstanceFetchMsg` 取，再决定给用户「客户端 + 账号」还是「访问门户链接」；
- 到期自动停：对账定时器已按 `expires_at` 停用（`suspendDesktop` → `StopInstances`），但需要真到一次到期才能验证。

## 用户连接方式（2026-11-16 实现 + 结论）

CVD 的登录信息（`DescribeInstanceFetchMsg` 的 `FetchUrl`、`DescribeInstanceLoginMsg` 的 `LoginMsg`）**要求实例已绑定一个云桌面用户**，否则返回：

`FailedOperation.InvalidInstanceBoundUser: The instance bound user is incorrect. Please check the Instance BindStatus.`

绑定接口 `BindInstances` 需要 `UserIds + InstanceIds + InstanceType`，而 `UserIds` 必须是**已存在的云桌面用户**（`DescribeUsers` 目前返回 0 个；开放接口里没有 CreateUsers）。所以两条路：

| 路线 | 做法 | 适用 |
| --- | --- | --- |
| A. 控制台建用户后绑定 | 云桌面控制台 → 组织架构 → 新建用户（如 `mb-<hash>@mengbot`）→ 取 UserId → 调 `BindInstances` | 想要网页直连链接 |
| B. 客户端登录（当前默认） | 实例开好后，用户在「腾讯云云桌面」客户端用我们发的账号登录 | 现在就能用，不依赖绑定 |

代码已按 B 兜底：`loginInfo` 遇到 `InvalidInstanceBoundUser` 不报错，只打 `meta.needsBind=true`；账户页在 `ready` 且无链接时显示「下载云桌面客户端 + 用发放账号登录」的指引。

要切 A 只需：控制台建 1 个用户 → 把 UserId 填进 `TENCENT_CVD_USER_ID`（下一步实现），适配器在 create 之后自动 `BindInstances`，再取 FetchUrl。

## 全自动开通链路（2026-11-16，已实现，差一个用户 ID）

目标：用户订阅 / 加购 → 自动建云桌面实例 → 自动绑定云桌面组织架构用户 → 自动取启动链接 → 用户在账户页点「打开云桌面」。

| 步骤 | 接口 | 状态 |
| --- | --- | --- |
| 建实例 | `CreateInstances` | ✅ 已实测 |
| 绑定用户 | `BindInstances(UserIds, InstanceIds, InstanceType)` | ✅ 代码已接（create 后自动绑） |
| 取启动链接 | `DescribeInstanceFetchMsg` → `FetchUrl` | ✅ 代码已接（绑定后自动取） |
| 展示 | 账户页「打开云桌面」+ 复制登录串 | ✅ 已上线 |

**唯一缺口**：`UserIds` 必须是已存在的云桌面用户，而开放接口里没有「创建用户」（`DescribeUsers` 只有查）。两种补法：

1. 单用户：控制台 → 云桌面 → 组织架构 → 新建用户 → 复制 UserId → 填 `TENCENT_CVD_USER_ID` → 重启 pay，之后全自动；
2. 用户池：预建 N 个用户，MengBot 每台实例取一个未绑定的绑定（多租户时必须用池，避免所有人共用同一账号）。

### 另外发现：opsAlert 曾彻底丢失

整份 server.ts 覆盖式发版把 `opsAlert` / `sendNotifyText` / `cleanText` / `/api/admin/alert` / 点数调整告警一起弄丢过，导致「云电脑待人工开通」提醒实际一直在抛 `ReferenceError` 但被 try/catch 吞掉。已于本轮全部恢复，并加 `fulfillment-guard.test.ts`（13 条源码断言）防止再次丢失。

## 全自动尝试记录（2026-11-16，卡在密码加密格式）

目标：订阅后自动「建云桌面组织架构用户 → 绑定实例 → 取启动链接」。

### 已确认可用（都是未公开文档的接口）

| 接口 | 结论 |
| --- | --- |
| `DescribeDepartments` | OK，返回 2 个部门，`dp-e4c2ac73e3f747f9ae0f40da6962802a`（惠州市梦游科技有限公司） |
| `CreateUsers` | **存在**（不在公开文档里）。必填：`DepartmentId`、`Password`、`PasswordKey`、`Users`（**字符串数组**，不是对象） |
| `DescribeCreateUserPwdKey` | OK，返回 RSA 公钥（PEM）。不调用它时 CreateUsers 报 `CreateUserPwdKeyPriv not initialized` |
| `BindInstances` | 需要已存在用户；`InstanceIds` 参数名正确 |

### 卡住的地方

`PasswordKey` 必须是 **base64（PEM 去头尾）**（传 PEM 会报 base64 decode 失败），`Password` 必须是加密后的串（服务端尝试 `rsa-oaep` 解密）。已试过：

| 方案 | 结果 |
| --- | --- |
| PKCS1 + keyPem | base64 decode failed |
| OAEP(sha1/sha256) + keyPem | base64 decode failed（key 格式不对） |
| PKCS1 + base64(DER) | `rsa-oaep decrypt failed` |
| OAEP(sha1) + base64(DER) | `rsa-oaep decrypt failed` |
| OAEP(sha256) + base64(DER) | `rsa-oaep decrypt failed` |

**下一步只需 30 秒**：在控制台点一次「组织架构 → 新建用户」，F12 → Network 找 `CreateUsers` 请求，把 `Password` 和 `PasswordKey` 两个字段的值（脱敏后）发我，我就能确定编码方式，整个链路立刻全自动。

### 兜底方案（不等腾讯云）

控制台预建 N 个用户（一次 1 分钟建 10 个），把 UserId 列表给我 → 加 `cvd_users` 表做池化分配：每台实例取一个未绑定的用户绑定。**用户体验仍是全自动**，只是用户是我们预建的。

## 用户池（2026-11-16 已上线）

| 项 | 内容 |
| --- | --- |
| 表 | `cvd_users (user_id, user_name, bound_desktop, bound_email, bound_at)` |
| 同步 | 每次开实例时调 `DescribeUsers` 把控制台建的用户同步进来 |
| 分配 | 取 `bound_desktop is null` 的最早一个 → `BindInstances` → 标记占用 |
| 回池 | `releaseDesktop` 时把用户置空，下一位客户可复用 |
| 池空时 | 打 `meta.needsBind=true`，账户页给「客户端登录」指引，不阻塞开通 |

**用法**：控制台「组织架构 → 新建用户」建 1–10 个，系统自动发现，不需要人工录入 UserId。
