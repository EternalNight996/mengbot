# mia-ai 100 HTML Files 实验：可用性分析

> 数据源：https://mia-ai.net/lab/experiments/100-htmls（24 个模型 × 每模型 100 个 brief = 2,376 个页面）
> 实际托管：`https://miaai-lab.github.io/<模型仓库>/<NNN-slug>.html`
> 抽样时间：2026-11-14，抽样 105 个页面，覆盖 23 个模型仓库

## 一、实验结构

| 项 | 事实 |
| --- | --- |
| 模型仓库 | 24 个（Claude-Fable-5.2、GPT-6.1-Terra、Gemini-4-Argon、Grok-4.7、DeepSeek-v4.1、Qwen3.8-Max、GLM-5.3、Ox-Alpha、Muse-Spark、Ornith-1.5、MiniMax-M3.1、MiMo-V2.6、Step-5-Preview、Sonnet-5.5、Haiku-5.5、Claude-Opus-5.5、Fable-5.1、DS4F、Grok-4.5 等） |
| 文件命名 | `NNN-<主题>.html`，例如 `001-aurora-glass.html`、`013-kinetic-typography.html` |
| 主题类型 | 视觉/海报/字体/仪表盘/材质/粒子等创意页面，不是游戏 |
| 每个仓库 | GitHub Pages 根页即是索引（100～300 个链接） |

## 二、可用性判定标准

| 等级 | 判据 | 能否直接上架提示词商城 |
| --- | --- | --- |
| A 可用 | 单文件、0 外部引用、体积 < 3MB、无设备权限要求 | ✅ 直接托管即可 |
| B 需注意 | 用到 `localStorage` / `sessionStorage` | ⚠️ 直接打开可用；放进 `sandbox` iframe 会失效 |
| C 受限 | 需要摄像头/麦克风/设备方向、WebGPU、外部 API | ❌ 商城环境不可用或需额外授权 |
| D 不可用 | 404/跨域失败、依赖后端、超过上传上限 | ❌ |

## 三、抽样结果（105 个样本，23 个仓库）

| 指标 | 结果 |
| --- | --- |
| HTTP 200 可达 | **105 / 105（100%）** |
| 外部资源引用（`src/href=http…`） | **0** |
| 外部 API 调用（fetch 到 http） | **0** |
| 体积范围 | **3 KB ～ 95 KB**（中位 15 KB） |
| A 级（完全自包含） | **100 个** |
| B 级（用到 localStorage） | **5 个**（例：`GPT-6.1-Terra/006-paper-plane.html`、`Claude-Opus-5.5/001-aurora-glass.html`、`003-swiss-poster-machine.html`、`005-sumi-ink-in-water.html`、`006-brutalist-zine.html`） |
| C/D 级 | **0 个** |

结论：**这批 demo 基本全部可用**——单文件、零外链、体积小，直接静态托管就能跑。

### 已知的"不行"边界（按代码特征，抽样中未出现但存在风险）

1. **需要设备权限**：`getUserMedia`（摄像头/麦克风）、`DeviceOrientationEvent`（陀螺仪）——在 iframe 里会被浏览器策略拦，必须独立标签页 + 用户授权；
2. **需要后端/密钥**：若某页 `fetch` 到 `api.openai.com` 之类，无 key 直接失效；
3. **WebGPU 专用**：`navigator.gpu`，在不支持的浏览器上是空白；
4. **体积超限**：超过 prompt-mall 的 3 MB 上传上限（本批最大 95 KB，不构成问题）；
5. **跨域 iframe 嵌套**：页面内若嵌外部站点，会被 `X-Frame-Options` 拒绝。

## 四、上架建议

| 维度 | 建议 |
| --- | --- |
| 选型 | 优先 Claude-Fable-5.2、Grok-4.7、Gemini-4-Argon、Claude-Opus-5.5 的视觉类（质量高、体积 10–95 KB） |
| 数量 | 先挑 10–20 个做首发；全部 2,376 个没有必要（主题重复度高） |
| 归类 | 这些是"视觉/交互 demo"，不是游戏，建议在商城用 `type: "demo"` 或新建「视觉实验」分类，与 FPS/跑酷区分 |
| 提示词 | 每页对应的 brief 在页面 meta 或标题里，可作为 `prompt` 字段；无 brief 时用标题+主题描述 |
| 批量导入 | 用 GitHub Pages 索引页抓 `NNN-slug.html` 列表 → 逐个下载（3–95 KB）→ 写 `uploads/<id>/index.html` → 生成封面（截图）→ 入 `db.json` |

## 五、授权提示

- 24 个仓库均**未声明 LICENSE**（GitHub Pages 公开可访问 ≠ 允许再分发）；
- 直接复制 HTML 到自家商城属于再分发，建议：**先外链（demo 指向 GitHub Pages）**，或联系作者（Mia's AI Lab）取得授权后再本地托管；
- 若只做"展示 + 跳转"，风险最低。

## 六、本次已完成的入库

「盐线 · 中文版」已加入商城（`p_saltline_cn`）：

| 项 | 值 |
| --- | --- |
| 文件 | `index.html` 1,425,707 字节（单文件、0 外部引用） |
| 来源 | github.com/Megasu/jimao-3a-game（MIT），原作 Felix Rieseberg（Saltline） |
| 线上 | `https://prompt.mengbot.com.cn/uploads/p_saltline_cn/index.html` → 200 |
| 封面 | 游戏内 FPS 画面（1280×720 webp，33 KB） |
| 列表 | 商城第 1 条（共 6 条），管理台「市场 → 提示词商城」可见 |
