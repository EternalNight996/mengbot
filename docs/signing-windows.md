# Windows 代码签名指南

本文只讲一件事：给 MengBot 的 Windows 安装包做 Authenticode 签名时，证书从哪来、在本仓库怎么开启、签完必须同步什么、出问题怎么验证与回滚。

当前状态：**未签名**。`electron-builder.yml` 的 `win` 段没有任何签名键，CI 也不带签名凭据，因此 SmartScreen 首次运行会提示「未知发布者」。本文所有改动都是 opt-in 的 —— 不设证书、不传 `-c`，构建行为与今天完全一致。

项目已确认是公开的 Apache-2.0 开源仓库（github.com/EternalNight996/mengbot），所以两条面向开源项目的低成本通道都可以申请：Certum 开源代码签名证书（第 7 节）与 SignPath Foundation（第 8 节）。默认推荐 **Certum**：它保留自有 `publisherName`，并且与现有的环境变量 / 证书存储通道零改动兼容；SignPath Foundation 免费，但会把 `publisherName` 永久交给第三方，换回自有证书时存量用户的自动更新会断（见第 9 节矩阵）。

---

## 0. 先判断走哪条通道

| 你的情况 | 走哪条通道 | 需要改仓库吗 |
|---|---|---|
| 已经买了代码签名证书，交付的是 `.pfx` 文件 | **通道 A：环境变量**（`CSC_LINK` + `CSC_KEY_PASSWORD`） | 不用改配置，只在 CI 里加 secrets 与 env |
| 证书在 USB token 里 / 已导入 Windows 证书存储（常见于 EV 证书） | **通道 B：证书存储**（`certificateSubjectName`，必要时 `certificateSha1`） | 要取消 `build/electron-builder.signing.yml` 里 B2 块的注释 |
| 想彻底不碰硬件、CI 全自动签名 | **通道 C：Azure Trusted Signing** | 要取消同一文件里 B3 块的注释 |

三条通道互斥，任何一次构建只能启用一条。

上面列出的三条是本仓库**已经实现**的通道。另外还有两条面向开源项目的低成本通道，只在需要时才看：Certum 开源代码签名（云端签名，第 7 节，本质仍是 B2）、SignPath Foundation（免费，第 8 节，需要一次性工程改造）。换证书 / 换主体之前先过一遍第 9 节的迁移矩阵。

---

## 1. 证书从哪来

| 通道 | 典型来源 | 私钥在哪 | CI 无人值守 | 接入方式 | 概要流程 |
|---|---|---|---|---|---|
| OV / EV 代码签名证书 + USB token | DigiCert、Sectigo、GlobalSign、Certum、SSL.com 等 CA | 硬件 token 里，不可导出 | 难（EV 尤其）：需要能在 runner 上访问 token，通常只能人工在签好的机器上打包 | `signtoolOptions.certificateSubjectName`（证书已导入存储） | 向 CA 提交企业营业执照等材料 → 身份核验（EV 还要更严）→ 收到 token 与证书 → 在 Windows 上导入证书存储 → 用 subject 名签名 |
| 云端 HSM（SSL.com eSigner、Certum SimplySign 等） | 同上，但 CA 提供云签名服务 | CA 的云端 HSM，本地只拿签名 API/客户端 | 可以，但每家都是自己的客户端或 API，不是 `signtool` 原生路径 | 各家自带的签名代理/工具，或它们提供的 signtool 兼容层 | 买证书时选云签名方案 → 装 CA 的签名客户端并完成一次人工鉴权 → 之后由客户端代签 |
| Azure Trusted Signing | 微软 Azure | Azure 托管的 HSM | **可以，原生支持**，是 CI 里最省事的一条 | `win.azureSignOptions`（见 B3 块） | Azure 订阅 → 创建 Trusted Signing 账号 + 证书配置文件 → 注册企业身份（微软的身份验证流程）→ 建 Entra 应用并授权 → 配 `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` |

几点必须知道的现实约束：

- **代码签名证书是单独向 CA 或 Azure 申请的，不随域名、服务器或备案附赠。** 它和 SSL 证书是两种东西。
- EV 证书的历史优势是"立刻有 SmartScreen 信誉"，微软现在对 OV/EV 都按累积信誉走；不要为了"立刻不报未知发布者"多花钱买 EV，先确认供应商当前政策。
- 证书主体（Subject / issued to）必须与你对外宣称的公司名一致，它会被写进安装包的发布者字段。

---

## 2. 本仓库怎么启用

### 通道 A：环境变量（推荐，零配置）

electron-builder 内建支持：只要环境里有 `CSC_LINK`（或 Windows 专用的 `WIN_CSC_LINK`）与 `CSC_KEY_PASSWORD`（或 `WIN_CSC_KEY_PASSWORD`），打包时就会自动给安装包和 `win-unpacked` 里的主程序签名，并把证书主体写进 `app-update.yml` 的 `publisherName`。

`CSC_LINK` 可以是 `.pfx` 的文件路径，也可以是它的 base64（CI 里通常存 base64）。

本地（PowerShell）：

```powershell
$env:CSC_LINK = "C:\certs\mengbot.pfx"          # 或 base64 字符串
$env:CSC_KEY_PASSWORD = "******"
pnpm package:win:signed
```

CI：把 base64 的 pfx 与口令存成仓库 secrets，然后在打包 step 上加 env（本仓库当前**没有**加，需要你按下面自行补）：

```yaml
      - run: pnpm package:win:signed
        env:
          WIN_CSC_LINK: ${{ secrets.WIN_CSC_LINK }}              # base64 的 .pfx
          WIN_CSC_KEY_PASSWORD: ${{ secrets.WIN_CSC_KEY_PASSWORD }}
```

`package:win:signed` 会先跑 `node scripts/require-signing-env.mjs` 做凭据检查：环境里没有任何一组完整签名凭据（`CSC_LINK`/`WIN_CSC_LINK` + 口令、`WIN_CERT_FILE`、`WIN_CERT_SUBJECT`）时直接失败并打印三通道指引，避免产出「以为签了其实没签」的包；检查只打印变量名，不回显任何凭据值。**注意副作用**：`CSC_LINK` 是 electron-builder 的全局开关，只要它在环境里，连 `pnpm package:win` 也会签名。要打未签名包，先确保这两个变量没有导出。

### 通道 B：USB token / 证书存储

只适用于 Windows（token 与证书存储都在 Windows 上）。做法：

1. 确认证书已在 `certutil -store My` 里能看到，记下 issued to（例如 `CN=惠州市梦游科技有限公司`）与可选 SHA1 指纹；
2. 打开 `build/electron-builder.signing.yml`，取消 **B2 块**的注释（其余两块保持注释）；
3. 提供变量并构建：

```powershell
$env:WIN_CERT_SUBJECT = "CN=惠州市梦游科技有限公司"
$env:WIN_CERT_SHA1 = ""            # 同 subject 有多张证书时才需要
pnpm package:win:signed:token
```

### 通道 C：Azure Trusted Signing

1. 在 Azure 里建好 Trusted Signing 账号、证书配置文件，并完成企业身份验证；
2. 建 Entra 应用，授予签名所需角色，拿到 tenant / client id / client secret；
3. 打开 `build/electron-builder.signing.yml`，取消 **B3 块**注释，填 endpoint / 配置文件 / 账号名，`publisherName` 必填且必须与证书主体一致；
4. 构建：

```powershell
$env:AZURE_TENANT_ID = "..."
$env:AZURE_CLIENT_ID = "..."
$env:AZURE_CLIENT_SECRET = "..."
pnpm package:win:signed:token
```

### 环境变量 / CI secrets 对照表

| 变量 | 用途 | 用在哪 | 建议的 CI secret 名 |
|---|---|---|---|
| `CSC_LINK` / `WIN_CSC_LINK` | pfx 路径或 base64 | 通道 A | `WIN_CSC_LINK` |
| `CSC_KEY_PASSWORD` / `WIN_CSC_KEY_PASSWORD` | pfx 口令 | 通道 A | `WIN_CSC_KEY_PASSWORD` |
| `WIN_CERT_FILE` | pfx 绝对路径（也可以用 `CSC_LINK`，用不到就别启 B1） | 通道 B1 | `WIN_CERT_FILE` |
| `WIN_CERT_PASSWORD` | pfx 口令 | 通道 B1 | `WIN_CERT_PASSWORD` |
| `WIN_CERT_SUBJECT` | 证书 issued to | 通道 B2 | `WIN_CERT_SUBJECT` |
| `WIN_CERT_SHA1` | 证书指纹（多张同 subject 时定位） | 通道 B2 | `WIN_CERT_SHA1` |
| `WIN_PUBLISHER_NAME` | 手填 publisherName（仅过渡期） | B1/B2/B3 | `WIN_PUBLISHER_NAME` |
| `WIN_AZURE_SIGNING_ENDPOINT` / `WIN_AZURE_CERT_PROFILE` / `WIN_AZURE_SIGNING_ACCOUNT` | Azure 签名目标 | 通道 C | 同名 |
| `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` | Azure 身份认证 | 通道 C | 同名 |

> `build/electron-builder.signing.yml` 里的键按 electron-builder **26.15.3** 的 `app-builder-lib/out/options/winOptions.d.ts` 写的（`win.signtoolOptions` / `win.azureSignOptions`）。文件里带 `VERIFY:` 的行表示"升级 electron-builder 后必须先核对 schema 再启用"。26.15.3 里时间戳键名是 `timeStampServer`（大写 S），不是 `timestampServer`。

---

## 3. publisherName 从哪来

- **通道 A 下由 electron-builder 自动生成。** 它从签名证书的 subject 里取主体（默认是 CN）写进 `app-update.yml` 的 `publisherName`。这一步不需要你做什么，也**不要手填** —— 手填的字符串只要和证书里实际的主体差一个字符，就会触发 `publisherNames differ`。
- **手填且与证书不匹配的后果**：electron-updater 在校验下载到的更新包签名时，会把证书主体与 `publisherName` 逐条比对，不匹配直接拒绝安装，并抛出 `ERR_UPDATER_INVALID_SIGNATURE`。本仓库 `electron/update-errors.node-test.mjs` 里已有这条错误路径（`publisherNames differ` 用例），用户侧看到的是"更新失败，已安装用户的版本再也升不上去"。
- **只有多证书过渡期才需要显式设置 `publisherName`**，而且必须同时列出旧主体与新主体（`publisherName` 支持数组 / 多个名字，用 | 或数组形式），否则老用户会被判不可信。过渡期参考写法：

```yaml
win:
  signtoolOptions:
    # 旧证书退役、新证书启用的过渡窗口里，两个主体都必须在
    publisherName:
      - "CN=旧的公司主体"
      - "CN=新的公司主体"
```

- **自查**：打包后打开 `release/win-unpacked/resources/app-update.yml`，确认 `publisherName` 与你签名证书的 subject 完全一致；没签名时这个键**必须不存在**。CI 的两处门禁做的就是这件事（见第 5 节）。

---

## 4. 签名后必须同步三件事

1. **`publisherName` 进 `app-update.yml`**：通道 A 由 electron-builder 自动写；其它通道确认它已被写入或显式配置。
2. **更新 README 的「Windows 安装包签名状态」一节**：发布包已签名后，那句"未做代码签名 / 未知发布者"就不再成立，要改成签名后的说明（发布者显示为证书主体、首次安装不再报未知发布者、证书信誉仍在积累）。
3. **主体变更时同时列旧新**：换证书、换公司主体、CA 重签，都要在一个过渡版本里把旧主体与新主体同时写进 `publisherName`，等大多数用户升上来之后再移除旧主体。绝不能在同一个版本里"删旧加新"。

---

## 5. 验证与回滚

### 验证

```bash
pnpm sign:verify                                  # 人类可读表格，期望全部有效
node scripts/verify-win-signature.mjs --json      # 结构化结果，便于脚本消费
node scripts/verify-win-signature.mjs --expect=unsigned   # 反向断言：确实是未签名构建
```

脚本行为：

- 默认扫描 `release/*.exe` 与 `release/win-unpacked/*.exe`（即 electron-updater 真正校验的对象）。`resources/` 下的第三方/辅助二进制（cloudflared、cua-driver 等）默认不查，它们不是更新校验对象，其中有的本来就没签名 —— 要全量体检再加 `--recursive`；
- 逐个输出文件名、签名状态（Valid / NotSigned / HashMismatch / UnknownError…）、签名者 Subject、有没有时间戳；
- `--expect=unsigned` 时判定反过来：全部 NotSigned 才算通过；
- 退出码：`0` 符合期望 / `1` 不符合期望 / `2` 无法判定（没找到 exe、PowerShell 不可用、参数错误）。CI 里必须区分 1 和 2，"没扫到文件"不能当成"未签名"放过；
- 非 Windows 平台不调用 PowerShell，打印提示后 `exit 0`（其它平台的构建不该被这条检查拦住）。

CI 的两处门禁（`.github/workflows/package-win.yml`、`.github/workflows/release.yml`）会按 `app-update.yml` 有没有 `publisherName` 分两个方向校验：

- 有 `publisherName` → 必须 `sign:verify` 通过，否则失败；
- 没有 `publisherName` → 必须 `--expect=unsigned` 通过（即确实没签名），否则失败并提示"签名了就必须写 publisherName"。

### 回滚到未签名包

1. 不导出 `CSC_LINK` / `CSC_KEY_PASSWORD`，不传 `-c build/electron-builder.signing.yml`（也就是回到 `pnpm package:win`）；
2. 确认 `release/win-unpacked/resources/app-update.yml` **没有** `publisherName` 这一行；
3. 跑 `node scripts/verify-win-signature.mjs --expect=unsigned` 应通过；
4. 发布说明里写清楚"本版回退为未签名"，并提醒用户重新面对 SmartScreen 提示。

> 回滚时最容易漏的一步是第 2 步：**只要 `publisherName` 还留在 `app-update.yml` 里而包又没签名，所有已安装用户的自动更新立刻报废**（签名校验失败 → `ERR_UPDATER_INVALID_SIGNATURE`）。所以回退未签名包时，`publisherName` 必须一起清掉。

---

## 6. 常见误解

- **ICP 备案 / 网站备案与代码签名证书无关。** 备案是网站域名的事，代码签名证书是给可执行文件签名用的，需要单独向 CA（或 Azure Trusted Signing）申请，两者流程、审核方、有效期都不一样。
- **私钥必须放在硬件 token 或云端 HSM 里，不要落地成裸 `.pfx` 随手拷。** pfx 一旦泄露，任何人都能签出"看起来是你发的"安装包；这正是 CA 现在普遍强制硬件/云托管的原因。
- **签名 ≠ 杀软白名单。** 签名只证明"这个文件确实由证书主体发布且没被改过"，不保证不误报。
- **签名 ≠ 立刻没有 SmartScreen 提示。** 信誉按证书主体累积，新证书初期仍可能被拦，属正常现象。
- **不要为了让提示消失去"借"别人的证书或伪造主体。** 那会把 `publisherName` 与已安装用户的信任链一起搞坏，且在多数司法辖区是违法的。

---

## 7. 通道 B2 实操：Certum 开源代码签名（云端签名）

这是 B 通道的一个具体落地案例：私钥放在 CA 的云端 HSM 里，本地靠 CA 客户端把证书挂进 Windows 证书存储，之后仍走 `certificateSubjectName` 那条路 —— 构建命令、override 文件、校验脚本都不用改。

### 7.1 适用条件

- 仓库**公开可访问**（本仓库已确认：github.com/EternalNight996/mengbot，Apache-2.0）；
- 证书主体必须是**申请组织自身**（惠州市梦游科技有限公司），不是个人，也不是第三方代持。开源优惠价不等于可以换个主体去申请 —— 主体就是 `publisherName`，写错了等于把发布者身份挂到别人名下（见第 9 节）；
- 不适用：私有仓库、主体要写成个人、或者不希望发行包与某个开源项目绑定。

资格门槛（认可的许可证形式、贡献者数量、是否要求公开 CI 等）以 CA 官网为准，不要按别处经验推断。

### 7.2 价格与形态（2026-12 公开报价）

| 形态 | 报价 | 私钥位置 | 评价 |
|---|---|---|---|
| Open Source Code Signing in the Cloud | €49 / 年 | CA 云端 HSM，本地只有 SimplySign 客户端 | 推荐。免硬件、Windows 上直接可用、换机器不用搬证书 |
| Open Source Code Signing（电子版） | €25 / 年 | 需要自备符合要求的加密卡 | 不推荐。省 24 欧换来一张卡、一套驱动和迁移问题，本机没有现成卡时反而更贵 |

价格、有效期与折扣**以 CA 官网为准**；上表是 2026-12 公开报价，会变。

### 7.3 申请材料清单

- 营业执照 / 组织信息（名称、地址、统一社会信用代码等），与证书主体逐字一致；
- 项目仓库的公开链接 —— 审核方会打开确认它确实是一个公开的开源项目；
- 组织联系邮箱（用公司域名或长期在用的邮箱，别用临时邮箱：续期、吊销、密钥轮换通知都发这里）。

审核周期约 1–3 个工作日（以 CA 实际为准）。材料不全、或仓库状态与申请条件不符（私有、缺许可证文件）会被打回，来回一轮就是几天。

### 7.4 签发后证书怎么出现在本机

1. 安装 **SimplySign Desktop**，用申请时的组织账号登录；
2. 登录后证书会挂到当前用户的证书存储 `CurrentUser\My`（私钥始终在云端，本地没有可导出的 pfx）；
3. 取值：

```powershell
Get-ChildItem Cert:\CurrentUser\My | Format-List Subject, Thumbprint, NotAfter
```

记下 `Subject`（例如 `CN=惠州市梦游科技有限公司`）与 `Thumbprint`。`Subject` 直接给 `WIN_CERT_SUBJECT`；同一 subject 下有多张证书（续期后旧证书还留着）时，用 `Thumbprint` 给 `WIN_CERT_SHA1` 精确定位。

> VERIFY: 不同版本的 SimplySign 客户端把证书挂进 `CurrentUser\My`，还是挂进自己的私有容器（只对它自己的 signtool 代理可见），需在本机实测确认。上面的命令看不到证书时，按 CA 文档走它的签名代理 / 兼容层，不要反过来去硬找 pfx。

### 7.5 本地签名

1. 打开 `build/electron-builder.signing.yml`，取消 **B2 块**的注释（B1 / B3 保持注释，三组互斥）；
2. 只提供 subject / 指纹，构建：

```powershell
$env:WIN_CERT_SUBJECT = "CN=惠州市梦游科技有限公司"
$env:WIN_CERT_SHA1    = ""          # 同 subject 有多张证书时才填
pnpm package:win:signed:token
```

3. 按第 5 节验证：`pnpm sign:verify` 期望全部 `Valid` 且带时间戳。

**不要把 `CSC_LINK` 设成任何值。** 证书在 USB token 或云端虚拟卡里时，signtool 走的是「证书存储」通道（按 subject / 指纹挑证书，签名请求交给对应的 CSP/KSP 或 CA 代理）；`CSC_LINK` 是「磁盘上的 .pfx / .p12 文件」通道的开关。设了 `CSC_LINK` 等于把 electron-builder 指向文件通道，结果要么找不到文件失败，要么签成另一张证书。

### 7.6 CI 签名

Windows runner 上：装 SimplySign Desktop → 用静默登录参数启动并完成鉴权 → 证书进 `CurrentUser\My` → 再跑 `pnpm package:win:signed:token`。runner 是干净环境，登录态不会留到下一次构建，每次都要重新鉴权。

> VERIFY: SimplySign Desktop 的静默登录参数与可用性**跟客户端版本相关**，首次接入必须在真实 runner 上确认（不同版本的组件名、参数名、是否要求交互式二次确认都可能不同）。确认不了就不要在 CI 里赌：本机签完再上传产物（`--publish never` 的产物直接传到 Release 页面），这条路一定可行，只是不自动。

---

## 8. 通道 D：SignPath Foundation（免费，开源项目）

第 0 节的三条通道，前提都是「证书在你自己名下」。这条不是，代价也正好出在这里。**本仓库当前没有实现这条通道**，下面是接入前必须先接受的条件，以及必须知道的硬约束。

### 8.1 性质

- 免费为符合条件的开源项目提供 Authenticode 签名，签名经由它的 CI 集成完成；
- 证书主体是 **SignPath Foundation**，不是惠州市梦游科技有限公司。用户看到的发布者是基金会，不是我们；
- 适用条件（项目公开程度、许可证、每次签名是否需人工审批）以 SignPath Foundation 官网为准。

### 8.2 代价：publisherName 一旦写进去就改不回来

- 用这条通道发布，`app-update.yml` 的 `publisherName` 就是 SignPath Foundation —— 这不是可选的修饰，是 electron-builder 从签名证书主体读出来自动写的；
- `publisherName` 一旦随版本发出去，就**不能改主体**：已安装用户的 electron-updater 会拿本地 `app-update.yml` 里的名字校验后续更新包的签名，两者不一致直接拒绝安装；
- 所以这条通道等于**永久把发布者身份交给第三方**。将来想换成自己的证书，已安装用户的自动更新会**全部失败**（`ERR_UPDATER_INVALID_SIGNATURE`）。唯一缓解是过渡版本同时列旧新主体，而旧主体是 SignPath Foundation，你自己签不出来 —— 这条退路基本堵死。四种迁移的后果见第 9 节。

结论：这条路适合「先跑起来、暂时不考虑品牌与长期主体」的项目。本仓库已经可以用自有主体签（第 7 节 €49/年），为省这笔钱把发布者身份永久让出去，不划算。

### 8.3 硬约束：签名必须发生在 electron-builder 内部

**不能这样做**：electron-builder 打包完成 → 生成 `latest.yml` → 再回头对 `release/*.exe` 补签。

原因：`latest.yml` 里记录了 exe 的 sha512，签名会改变文件字节，哈希随之失配；electron-updater 下载后按 `latest.yml` 校验哈希，对不上就判定文件被改过，拒绝更新。「打包后补签」等于把自动更新打死。

**正确做法**：让签名发生在 electron-builder 内部 —— 把 `win.sign` 指向一个自定义签名模块，模块里调用 SignPath 的签名服务 / CLI，签完把控制权交回 electron-builder，由它在签名**之后**计算哈希并生成 `latest.yml`。

> VERIFY: `win.sign` 扩展点在当前 electron-builder 版本里的确切形态（键名、模块导出契约、同步还是 Promise 回调）必须先核对 `node_modules/app-builder-lib/out/options/winOptions.d.ts`。本仓库按 **26.15.3** 写的是 `win.signtoolOptions` / `win.azureSignOptions`，这两个是内置通道，不是自定义签名模块的入口；升级版本或没核对 schema 之前不要凭印象接线。

### 8.4 接线位置与验证

- **接线位置**：`electron-builder.yml` 的 `win` 段（不是 `build/electron-builder.signing.yml` 里的 B1/B2/B3 —— 那三块是 signtool / azure 原生通道）；新增一个自定义签名模块文件；CI 里按 secrets 传入 SignPath 凭据；
- **验证一（签名本身）**：签名后必须重跑 `pnpm sign:verify`，确认 `release/*.exe` 全部 `Valid` 且带时间戳；
- **验证二（清单与文件一致）**：核对 `latest.yml` 里的 `sha512` 与 exe 实际哈希逐字一致：

```powershell
(Get-FileHash .\release\MengBot-Setup-<版本>.exe -Algorithm SHA512).Hash.ToLower()
Select-String -Path .\release\latest.yml -Pattern 'sha512'
```

- **验证三（门禁方向）**：一旦真的签了，第 5 节 CI 里「没有 `publisherName` 就必须 `--expect=unsigned` 通过」那一支必然失败 —— 接入这条通道时要把它从流程里摘掉，别留着天天亮红灯。

### 8.5 结论

本仓库当前**没有**实现这条通道。接入 = 新增自定义签名模块 + 改 `win` 段 + 改 CI 与验证门禁，属于一次性工程改造，不是配个环境变量的事。在明确接受「发布者永远显示 SignPath Foundation」之前不要开工。

---

## 9. publisherName 迁移决策矩阵

决定签名之前先看这张表。它的用途是让你**第一次就选对长期主体**，而不是事后补救。

| 迁移 | 场景 | 已安装用户会怎样 | 判定 |
|---|---|---|---|
| 无 → 无 | 继续不签名（现状） | 自动更新照常；首次安装有 SmartScreen「未知发布者」提示 | 安全 |
| 无 → 有（自己的证书） | 首次启用签名 | 安全。老用户的 `app-update.yml` 里没有 `publisherName`，不参与主体比对，能正常收到首个签名版本；从这个版本起校验生效 | 安全 |
| 有 A → 有 A | 同主体续期 / 换 CA 重签 | 安全。主体没变，校验照旧通过 | 安全 |
| 有 A → 有 B | 换公司主体 / 换 CA 导致 subject 变了 / 从自有证书换成 SignPath Foundation | **断更**。老用户校验 `publisherName` 不匹配，撞 `ERR_UPDATER_INVALID_SIGNATURE`，从此收不到任何更新。唯一缓解是在过渡版本里同时列出旧主体与新主体（`publisherName` 支持数组时），并在过渡期保持旧证书可验证 | 高危 |

数组是否可用必须就地确认：

> VERIFY: 「数组形式」取决于所用 electron-builder 版本 —— 先 `pnpm install`，再看 `node_modules/app-builder-lib/out/options/winOptions.d.ts` 里 `publisherName` 的类型是 `string` 还是 `string[]`。本机当前没有 `node_modules`，无法静态核对；若类型是 `string`，上表 `有 A → 有 B` 那一行的缓解手段**不成立**，就是单向断更。

> VERIFY: `无 → 有` 判定安全的前提是 electron-updater 在本地 `app-update.yml` 没有 `publisherName` 时完全跳过主体比对。这一点以所用 electron-updater 版本的实现为准；本仓库 `electron/update-errors.node-test.mjs` 只覆盖了 `publisherNames differ` 这一侧，没有覆盖「本地缺失」这一侧。

**操作建议**：首次签名前先把长期主体定下来（公司主体、开源证书的组织主体、还是基金会代签），一次选对，避免二次迁移。也不要用「先用免费通道发几个版本、等有用户了再换」这种走法 —— 那正是上表 `有 A → 有 B` 那一行，等于主动制造断更。

---

相关文件：`build/electron-builder.signing.yml`（可选 override）、`scripts/verify-win-signature.mjs`（校验脚本）、`package.json` 的 `package:win:signed` / `package:win:signed:token` / `sign:verify` 脚本。
