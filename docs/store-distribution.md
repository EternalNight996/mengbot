# Store 分发（Microsoft Store / AppX·MSIX）与官网双通道

面向对象：需要在 Partner Center 提交 MengBot 的人。本文只讲"怎么出包、怎么对上号、怎么提交、错了怎么查"，
不重复 electron-builder 的通用文档。代码事实以仓库当前工作区为准，每处行为差异都标了文件与行号。

## 0. 相关文件

| 作用 | 文件 |
|---|---|
| appx 段（identity / publisher / 扩展片段） | `electron-builder.yml` 第 254-277 行 |
| Store 专用 overlay（收窄 target、关更新源） | `build/electron-builder.store.yml` |
| 清单扩展（协议 + 开机自启） | `build/appx-extensions.xml` |
| 出包脚本 | `package.json` 第 76 行 `package:win:appx` |
| CI | `.github/workflows/package-store.yml`（Store 包）/ `package-win.yml`（官网 NSIS） |
| Store 通道判定 + userData + 端口 + 迁移 | `electron/store-data-dir.mjs` |
| 端口候选列表 | `electron/desktop-ports.mjs` |
| 上面两处的单测 | `electron/store-data-dir.node-test.mjs`、`electron/desktop-ports.node-test.mjs`、`electron/updater-store.node-test.mjs` |
| 签名（官网通道，另一条线） | `docs/signing-windows.md` |

通道判定的唯一依据是 `process.windowsStore === true`（`electron/store-data-dir.mjs:22`）—— Electron 只在
Windows Store 包里置这个标志。所有"商店版另走一条路"的分支都以它为准，不读环境变量、不读构建产物名。

## 1. 双通道总览

两条通道同一份代码、同一个版本号，但包形态、签名主体、更新来源、分发路径都不同。**不要混用产物。**

| 维度 | Store 版（AppX/MSIX） | 官网直下（NSIS） |
|---|---|---|
| 产物 | `release/*.appx`（默认名前缀 MengBot，精确名以实际输出为准，见 §3） | `release/MengBot-<version>-setup.exe` |
| 安装位置 | `C:\Program Files\WindowsApps\<package full name>`（受保护，不可手改） | `%LOCALAPPDATA%\Programs\MengBot`（一键安装，可手删） |
| 签名 | Microsoft 在认证通过后**重签**；仓库侧不需要证书、不读签名 secret | 今天仍未签名 → SmartScreen 提示"未知发布者"（`docs/signing-windows.md`） |
| 更新 | 只能走商店（政策 10.2.5）：包内不得有 `app-update.yml`，应用内更新器置空 | Electron 内置更新器，读 `latest.yml` + GitHub Releases |
| 更新入口 | 设置 / 侧栏显示"由 Microsoft Store 管理更新"，按钮置灰（§5.3） | 正常"检查更新" |
| 开机自启 | 设置里不提供开关（§5.2） | 提供开关，写 `HKCU\...\Run` |
| SmartScreen | 不弹（微软签名 + 商店信誉） | 弹"Windows 已保护你的电脑" |
| 分发路径 | Partner Center 提交 → 认证 → 商店分发（受地区/设备类型/审核周期约束） | GitHub Release 附件 + 官网链接 |
| 构建机 | Windows（`makeappx` 来自 Windows SDK） | Windows（NSIS 交叉构建不可靠） |
| 产物归档 | CI artifact `windows-store-appx`，不创建 release | CI artifact `windows-installer`，附带到 release |
| userData | `~/.mengbot/app`（不落 LocalCache，§5.4） | `%APPDATA%\MengBot` |
| 本地 server 端口 | 8798 优先，回落 8799 / 18799 / 28799（§5.5） | 8799 优先，回落同一张表 |

## 2. 版本号映射

| 通道 | 版本来源 | 今天的值 |
|---|---|---|
| 官网 NSIS | `package.json` 的 `version`（可带预发布后缀） | `0.1.27` |
| Store AppX | 同一 `package.json` 的 `version`，由 electron-builder 补成四段写进 AppxManifest | `0.1.27.0` |

规则：

1. **MSIX 的 Version 必须是四段数字** `major.minor.build.revision`，每段 0-65535。`0.1.27`
   会被补成 `0.1.27.0`；写成三段或带 `-beta.2` 这类后缀会被 makeappx / 提交端拒。
   CI 的 `verify the Store package` 步骤用 `[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+` 断言这一条。
2. **提交 Store 后不可回退。** 商店只接受比已发布版本更高的版本号，同名旧版本不能重新提交；
   版本号一旦被 Partner Center 收下就是永久占位 —— 出包前先确认 `package.json` 是对的。
3. **两条通道版本线必须同步推进。** 反例：官网发了 0.1.27，Store 还停在 0.1.26。此时
   - 商店用户被"锁"在旧版，且商店不会因为你官网发新版而更新他们；
   - Store 版的应用内更新器已置空（§5.3），用户连"自己升一次"的出口都没有；
   - 若为避免这个而去动 `latest.yml` 指回旧版，官网用户会被静默降级（**禁止**）；
   - 同一用户在两台机器 / 两个通道间切换时，userData 目录不同（§5.4），容易出现"设置回退"的错觉。
   约定：一次发布 = 一次版本号 bump = 两条通道都出包；Store 包先提交，官网包等商店通过或同步发。
4. **revision 段不要拿来做灰度或热修标记**：`0.1.27.1` 只表达"比 0.1.27.0 新"，
   却会让 `package.json` 与 manifest 的对应关系变模糊；需要热修就抬 build 段（0.1.28）。

## 3. 本地出包

前置：

- Windows（`makeappx.exe` 必须存在；electron-builder 会在 `C:\Program Files (x86)\Windows Kits\10\bin\<ver>\x64\` 里找）；
- 已 `pnpm install`（CI 用 `--frozen-lockfile`）；
- 不要为了绕开 makeappx 去装别的东西。

~~~powershell
pnpm install
pnpm package:win:appx          # = package:prepare + build:cua:win + electron-builder --win appx -c build/electron-builder.store.yml --publish never
Get-ChildItem release\*.appx   # 产物路径
~~~

产物的确切文件名由 electron-builder 的 appx 默认 artifactName 决定，仓库没有覆盖它 ——
**VERIFY**：以 `Get-ChildItem release\*.appx` 的实际输出为准，下面的命令一律用通配符。

自签 + 侧载自测（仅本机验证用；商店包最终由微软重签，这份证书不进任何发布链路）：

~~~powershell
# 1) 自签证书。Subject 必须与 AppxManifest 的 Publisher 字符串一致，否则 Add-AppxPackage 报证书链错误
$subject = 'CN=Dream God'      # 换成当前 overlay 里生效的 publisher
$cert = New-SelfSignedCertificate -Type Custom -Subject $subject -KeyUsage DigitalSignature `
  -CertStoreLocation Cert:\CurrentUser\My `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3','2.5.29.19={text}')

# 2) 导出 pfx/cer，并把 cer 装进"受信任的根证书颁发机构"（需要管理员）
$pwd = ConvertTo-SecureString -String '<PASSWORD>' -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath .\mb-test.pfx -Password $pwd | Out-Null
Export-Certificate  -Cert $cert -FilePath .\mb-test.cer | Out-Null
Import-Certificate  -FilePath .\mb-test.cer -CertStoreLocation Cert:\LocalMachine\Root | Out-Null

# 3) 签名（signtool 来自 Windows SDK；取本机最高的 bin 目录）
$signtool = (Get-ChildItem "$env:ProgramFiles(x86)\Windows Kits\10\bin\*\x64\signtool.exe" |
  Sort-Object FullName -Descending | Select-Object -First 1).FullName
& $signtool sign /fd SHA256 /f .\mb-test.pfx /p '<PASSWORD>' (Get-ChildItem release\*.appx | Select-Object -First 1).FullName

# 4) 侧载（需 设置 → 系统 → 开发者选项 → 开发人员模式）
Add-AppxPackage -Path (Get-ChildItem release\*.appx | Select-Object -First 1).FullName

# 5) 卸载
Get-AppxPackage *MengBot* | Remove-AppxPackage
~~~

## 4. Partner Center 三项与仓库配置的对应

Partner Center → 应用管理 → **应用标识**（App identity）能复制到的三项，必须与仓库里的键**逐字符**一致。
判据不是"看起来一样"，是字符串比较：多一个空格、大小写不同、`CN=` 后的 GUID 少一位，上传即被拒。

| Partner Center 字段 | 仓库键（位置） | 今天的值 | 备注 |
|---|---|---|---|
| Identity Name | `appx.identityName`（electron-builder.yml:260） | `MengBot` | 包身份名，不是商店显示名 |
| Publisher | `appx.publisher`（:264） | `CN=Dream God`（**占位**） | 商店给的是 `CN=<GUID>` 形态；与自签证书的 CN=公司名不是一回事 |
| Publisher display name | `appx.publisherDisplayName`（:267） | `惠州市梦游科技有限公司` | 商店页与安装界面显示的公司名 |
| （包内应用 Id） | `appx.applicationId`（:256） | `MengBot` | Application Id，包内唯一即可，不对应商店字段 |

换真实值时不必改文件，用命令行覆盖（`pnpm` 会把 `--` 之后的参数透传给脚本尾巴上的 electron-builder）：

~~~powershell
$env:MB_STORE_PUBLISHER = 'CN=<从 Partner Center 复制的 GUID>'
pnpm package:win:appx -- -c.appx.publisher="$env:MB_STORE_PUBLISHER"
~~~

注意合并顺序：`-c build/electron-builder.store.yml` 与命令行 `-c.appx.publisher=...` 是两个独立的覆盖源，
**VERIFY**：两者同时存在时以命令行为准。验证方法：出包后解出 AppxManifest 看 `Identity` 的 `Publisher`；
或给仓库设置 variable `MB_STORE_PUBLISHER`，CI 的 `verify the Store package` 会自动做逐字符比对。

## 5. Store 版已知行为差异

MSIX 容器对注册表、文件系统、进程模型都有重定向。下面五处商店版**另走一条路**，都属于"能装上但功能不对"的类型，
所以仓库里有对应分支 —— 改这些分支前先读这一节。

### 5.1 协议 mengbot:// 改为清单声明

`electron/main.mjs:3110` 的 `app.setAsDefaultProtocolClient('mengbot')` 写的是
`HKCU\Software\Classes`，在容器里被虚拟化/丢弃，等于空操作（代码照旧调用，只是没效果）。
协议改由 `build/appx-extensions.xml` 里的 `uap:Extension Category="windows.protocol"` +
`uap:Protocol Name="mengbot"` 声明，安装时由系统按包注册。
**VERIFY**：实机 `Start-Process 'mengbot://'` 能否唤起商店版；CI 只断言清单里有这段扩展。

### 5.2 开机自启：商店版不提供开关

`electron/open-at-login.mjs` 的 `setLoginItemSettings` 落 `HKCU\...\Run`，MSIX 下同样失效。
现在的处理是**如实告知而不是假装成功**：

- `follow()`（`electron/open-at-login.mjs:47`）：商店版直接 return，不写它保不住的 Run 项；
- `available()`（:69）：`app.isPackaged && !storeBuild` → 设置里这一行**不显示**；
- `chosen()` 恒为 false；`choose()`（:85）返回 `{ ok: false, reason: "store" }`，不会报成功；
- 官网版的 `setLoginItemSettings` 仍在 :99。
- 对应的 d.ts 已同步（`electron/open-at-login.d.mts`，`choose` 返回值可为 `{ ok: false; reason: "store" }`）。

清单里仍声明 `desktop:Extension Category="windows.startupTask"` + `Enabled="false"`，即"入口存在、默认不开"；
真正要开必须调 WinRT 的 `StartupTask.getAsync(id).requestEnableAsync()`，Electron 没有对应 API，
`electron/open-at-login.mjs` 的 `choose()` 里已留 `TODO VERIFY` 指向它。
**VERIFY**：商店版设置里不应出现开机自启开关；任务管理器 → 启动 应用页里 MengBot 初始为"已禁用"。
等 WinRT 桥落地后，这条与上面两处一起改。

### 5.3 内置更新器置空，UI 改为"由商店管理"

政策 10.2.5 禁止应用绕过商店自行分发更新，所以两层都要动：

- 构建层：`build/electron-builder.store.yml` 把 `publish` 置 `null`，包内不写 `app-update.yml`；
- 运行层：`electron/updater.mjs:149` 的 `startUpdater()` 在 `isStoreBuild()` 时置
  `updaterCoordinator = null` 并 `setState({ status: "idle", store: true })`（:155 早退）；
- UI：`src/components/AppSettingsRows.tsx` 的 `UpdatesRow` 与
  `src/components/SidebarProfileMenu.tsx` 的 `useUpdateItem` 在 `store === true` 时显示
  `settings.updates.storeManaged` / `sidebar.update.storeManaged`，按钮 disabled。
  注意 `idle` 在商店版不等于"已是最新"，所以文案不能说"最新版本"。
**VERIFY**：商店版设置页显示"由 Microsoft Store 管理更新"、按钮不可点；日志里没有 `ERR_UPDATER_*`，也没有对
`latest.yml` 的请求。

### 5.4 userData 落在 home 下，只迁移四个 profile 文件

MSIX 下 `%APPDATA%` 的写入会被重定向到
`%LOCALAPPDATA%\Packages\<PackageFamilyName>\LocalCache\Roaming`。若继续用 `%APPDATA%\MengBot`，
官网版用户改从商店安装后看到的是空配置，且这份数据跟着包身份走、卸载/修复时容易被清掉。
因此商店版的 userData 被显式设到 `~/.mengbot/app`（`electron/store-data-dir.mjs:27-29`，
由 `electron/main.mjs:148` 的 `resolveUserDataDir` 决定，:153 处 `app.setPath("userData", ...)`）。

首启迁移的语义（`migrateLegacyUserData`，同文件 67-102 行）：

- 只搬 `STORE_MIGRATED_FILES` 四个文件：`credentials.bin`、`window-state.json`、
  `open-at-login.json`、`cloud-trial-notices.json`；
- bots / 会话 / SQLite / workspace 在 `~/.mengbot` 下，本来就不受虚拟化影响，**不搬**；
- 幂等：目标已存在则跳过（`COPYFILE_EXCL` 再兜一次），两个目录各写一个 `.migrated` 标记；
- 源目录不存在 = 全新安装，不算错误；单个文件读不出只记一行日志、不阻塞启动；
- 启动后日志里有一行 `store userData: N migrated, M skipped from <installer 目录>`。

**VERIFY**：官网版登录后装商店版首启，看 `~/.mengbot/app` 是否出现这四个文件与 `.migrated`；
第二次启动不应重复拷贝；官网版 `%APPDATA%\MengBot` 不被删改。单测已覆盖判定逻辑
（`pnpm test:electron` 跑 `electron/store-data-dir.node-test.mjs`），但真机路径仍需验一次。

### 5.5 端口：8798 与 8799 各自优先，共享回落表

- 官网版偏好 `8799`、商店版偏好 `8798`（`electron/store-data-dir.mjs:18-19` 的
  `INSTALLER_SERVER_PORT` / `STORE_SERVER_PORT`）；
- `electron/main.mjs:171` 按 `isStoreBuild()` 选其一，:1296 处再用
  `serverPortCandidates(SERVER_PORT, DESKTOP_PORTS)` 把它排到队首，后面接
  `[8799, 18799, 28799]`（`electron/desktop-ports.mjs`）；
- 固定端口是**偏好不是保留**：两个包身份不同，单实例锁互不排斥，两版可以同时跑；
  自己的端口被占就顺着表往下找，而不是起不来。

**VERIFY**：两版同时运行，`Get-NetTCPConnection -State Listen` 过滤 8798/8799 看归属；
再故意先占住 8798 启动商店版，确认它落到 18799 且界面仍指向自己的端口（进程命令行里的 `--mb-local-origin`）。
单测覆盖候选表顺序（`electron/desktop-ports.node-test.mjs`），不覆盖真实占端口。

## 6. 提交前检查清单

提交一次审核要等，退回重来更贵。逐项过完再点 Submit。

- [ ] 版本号：`package.json` 已 bump；CI 打印的 `Identity` 版本是四段，且未被商店占用过（§2）
- [ ] Identity 三件与 Partner Center 逐字符一致（§4）；`publisher` 已不是占位 `CN=Dream God`
- [ ] 包内无 `app-update.yml`（CI 已断言，仍要人眼看一下 artifact）
- [ ] 截图 ≥ 4 张，**1366×768 以上**，16:9 或 1:1，PNG，无透明边框/洋红底，至少 1 张主界面
- [ ] 隐私政策：**公网可访问**的 HTTPS URL（不能是 PDF、不能要登录、不能 404），与表单里填的一致
- [ ] 年龄分级问卷（IARC）已填完并生成分级
- [ ] AI 内容披露：描述里写明应用使用 AI 生成内容、用户输入会驱动生成，并说明生成内容可能不准确
- [ ] 应用描述与语言：语言集合与 manifest 的 `languages`（zh-CN、en-US）一致，每种语言都有实际文案
- [ ] 描述**不要**承诺商店版没有的能力：自动更新（§5.3）、开机自启开关（§5.2）
- [ ] 类别 / 支持链接 / 版权 / 联系邮箱齐全；不要求用户额外安装运行时
- [ ] 商店版实测过一遍核心链路（登录、协议唤起、设置页更新行的文案）

## 7. 验收与排错

### 7.1 解包看清单

~~~powershell
$appx = (Get-ChildItem release\*.appx | Select-Object -First 1).FullName
$tmp  = Join-Path $env:TEMP 'mb-appx-check'
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
Copy-Item $appx (Join-Path $env:TEMP 'mb-appx.zip') -Force
Expand-Archive (Join-Path $env:TEMP 'mb-appx.zip') $tmp -Force
Get-Content (Join-Path $tmp 'AppxManifest.xml')
~~~

要看的四件事：`<Identity Name= Publisher= Version=>`、`<PublisherDisplayName>`、
`Category="windows.protocol"` 下的 `Name="mengbot"`、`Category="windows.startupTask"`。
CI 的 `verify the Store package` 步骤做的就是这件事，四条断言分别对应这四件。

### 7.2 publish: null 没生效（包内仍有 app-update.yml）

症状：CI 报 `app-update.yml exists` / `packed inside the appx`；
解包能看到 `resources\app-update.yml`。常见原因是 overlay 的顶层 `publish: null`
在主配置合并时被主配置的 `publish` 段覆盖回来。

按顺序试：

1. 把 `build/electron-builder.store.yml` 的 `publish: null` 改成 `publish: []`
   （空数组同样表示"没有发布目标"，且不容易被类型合并吃掉）；
2. 命令行覆盖：`pnpm package:win:appx -- -c.publish=null`（`--` 之后才会透传）；
3. 仍不行，检查 `electron-builder.yml` 里是否存在会让 appx 目标继承的 `publish` 默认值。

改完必须重新解包确认，**不要只看构建日志**：日志里 `publish` 写得再漂亮，文件在包里就是违规包。
注意运行层已经置空（§5.3），所以即使漏了 `app-update.yml`，应用也不会自行更新 —— 但商店审核看的是包内容。

### 7.3 appx 构建报 makeappx 缺失

症状：`Cannot find makeappx` 或 `makeappx.exe` 相关的 ENOENT。

1. 确认 Windows SDK 在：`Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Directory`，
   下面应有 `10.0.xxxxx.0`，且其中存在 `x64\makeappx.exe`；
2. 没装就装（Visual Studio Installer → 单个组件 → Windows 10/11 SDK，或单独下载 SDK 安装器）；
3. CI 上 `windows-latest` 镜像自带 SDK；若忽然缺失，先看该次 runner 的镜像版本；
4. 不要手动"伪造" appx 绕过 —— 缺 makeappx 时 electron-builder 不会退化成 zip。

### 7.4 提交被拒的常见原因

| 报错 / 现象 | 原因 | 处理 |
|---|---|---|
| 上传即失败，提示 identity / publisher 不匹配 | `appx.identityName` 或 `appx.publisher` 与 Partner Center 字符串不同 | 从 Partner Center 复制粘贴逐字符比对（§4）；设置 `MB_STORE_*` variable 后 CI 会自动拦 |
| 版本号被拒 / 无法提交 | 版本不高于已发布版本，或不是四段 | bump `package.json` 的 build 段重出包（§2） |
| 认证失败：应用自行更新 | 包内带 `app-update.yml`，或运行时连到外部更新端点 | §7.2；并确认 `store: true` 的 UI 分支与 `startUpdater()` 的早退都在（§5.3） |
| 认证失败：功能不可用 | 协议唤起 / 数据目录 / 端口在 MSIX 下的处理不对 | §5.1、§5.4、§5.5 |
| 认证失败：隐私政策无效 | URL 404、需登录、是 PDF | 换成公网可直读的 HTTPS 页面 |
| 认证失败：截图不合格 | 小于 1366×768、含非应用界面、有水印 | 重新截图（§6） |
| 安装后数据"消失" | 官网版数据在 `%APPDATA%\MengBot`，商店版读 `~/.mengbot/app` | §5.4 的迁移是否只搬了四个文件、`.migrated` 是否已写 |
| 两版同时跑时互相顶掉 | 端口没按 §5.5 回落 | 看进程命令行 `--mb-local-origin` 与实际监听端口 |

## 8. VERIFY 汇总

下面每条都不能靠读代码确认，必须在真机或真流水线上验一次。

| # | 待确认项 | 验证方法 |
|---|---|---|
| 1 | appx 产物的确切文件名 | 出包后 `Get-ChildItem release\*.appx` |
| 2 | `customExtensionsPath` 注入是否自带外层 `<Extensions>` | 解包看清单：出现 `<Extensions><Extensions>` 嵌套就按 `build/appx-extensions.xml` 注释 B 条改成平铺 |
| 3 | `publish: []` 与 `-c.publish=null` 哪个真能去掉 app-update.yml | §7.2，解包确认 `resources\app-update.yml` 不存在 |
| 4 | 命令行 `-c.appx.publisher` 与 overlay 合并的优先级 | 出包后看 AppxManifest 的 Identity Publisher |
| 5 | mengbot:// 在商店版能唤起 | 实机 `Start-Process 'mengbot://'` |
| 6 | 商店版设置里没有开机自启开关、任务管理器里 StartupTask 初始禁用 | 实机观察；StartupTask API 桥未实现（`open-at-login.mjs` 的 `TODO VERIFY`） |
| 7 | 商店版更新行文案与置灰 | 实机看 `settings.updates.storeManaged` 与 `sidebar.update.storeManaged`，日志无 `ERR_UPDATER_*` |
| 8 | userData 迁移在真机成立 | 官网版建数据 → 装商店版首启 → 看 `~/.mengbot/app` 的四个文件 + `.migrated`，二次启动不重复拷 |
| 9 | 两版并存端口不打架 | 同时运行，`Get-NetTCPConnection -State Listen` 过滤 8798/8799；再占住 8798 后启动商店版看是否回落 |
| 10 | windows-latest 上 makeappx 可用 | 跑一次 `.github/workflows/package-store.yml`，看是否走到 appx 打包环节 |
| 11 | `process.windowsStore` 只在商店包为 true | 侧载实例里读该值（临时加一行日志），官网 NSIS 版应为 false |
