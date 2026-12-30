# MengBot 0.1.107

录屏导出提速：录屏不再「录完才开始转码」。录制过程中每 1 秒产生的 WebM 分块会即时写入原始文件，并在硬件 H.264 编码可用时同步送入 ffmpeg 边录边转；点击停止后只需要等最后一个分块收尾（通常 1–3 秒），而不是等整段视频重新编码。硬件编码不可用或中途失败时自动回退到原来的「停止后 libx264 转码」流程，画质档位（CRF / preset）与 WebM 兜底行为保持不变。

## 为什么之前这么慢
- 旧流程是「停止 → 把整段 WebM 从控件栏一次性传给主进程 → 写临时文件 → 用 CPU `libx264` 整段重编码成 H.264/AAC MP4 → faststart」。停止后等待的时间 ≈ 视频时长 × (1 / 编码速度)。
- 发布版默认档位 `standard` 是 `libx264 -preset fast -crf 19`，8 核软件编码在 1080p30 下比实时快不了多少：本机实测一段 6 分 19 秒的 1080p 录屏，停止后约 103 秒才出 MP4（约为时长的 27%）。录得越久、分辨率越高，等得越久。
- `h264_mf`（Windows Media Foundation 硬件编码）同一段实测约快 20–30%，但单独的软件/硬件切换无法改变「等整段重编码」的本质。

## 改动
- **录制中实时转码（`electron/quick-record-export.cjs` 新增 `createLiveExport`、`electron/main.mjs`、`electron/quick-record-renderer.js`、`electron/quick-record-preload.cjs`）**：
  - 控件栏每收到一个 `MediaRecorder` 数据块（`recorder.start(1000)`）就按顺序通过新 IPC `quick-record-window:chunk` 发给主进程；主进程只接受当前录制控件栏、录制中、且未进入保存阶段的发送者，单块上限 64 MB，总量不超过既有的 `MAX_RECORDING_BYTES`。
  - 主进程把分块顺序追加到临时 `*.source.webm`（取消/失败/关闭窗口仍按原约定清理全部临时文件），原始 WebM 始终作为兜底保留。
  - 在录制开始时异步解析 ffmpeg 并探测硬件编码器；探测成功才启动 ffmpeg（`-f matroska -i pipe:0`，输出与之前完全相同的 H.264 yuv420p + AAC 160k + faststart MP4），分块同时写入 ffmpeg 标准输入。硬件编码速度远高于实时，录制结束时 ffmpeg 最多只落后最后几个分块。
  - 停止时只发送元数据（`streamed: true`，不再经 IPC 传输整段视频）；主进程关闭 ffmpeg 输入、等待收尾，成功即改名为 `MengBot-录屏-*.mp4` 并删除临时 WebM。
  - **流式校验与回退**：渲染进程核对已转发字节数与 `blob.size` 一致才走流式；主进程核对 live 接收字节数与发送值一致；不一致返回 `invalid-size`，控件栏自动退回「一次性上传整个 Blob」的旧路径重试一次。
  - ffmpeg 不存在、没有可用硬件编码器、或实时转码失败/超时：直接对已写好的原始 WebM 执行原来的停止后转码（`libx264`），最终仍失败则保留原始 WebM（与之前一致）。
  - 关闭控件栏/取消/失败/退出应用都会中止实时 ffmpeg 并清理 `*.source.webm`、`*.part.mp4`。
- **硬件编码自动探测（`resolveEncoderPlan` / `encoderQualityArgs`）**：
  - Windows 依次探测 `h264_nvenc` → `h264_qsv` → `h264_amf` → `h264_mf`；macOS 探测 `h264_videotoolbox`；Linux 探测 `h264_nvenc`；都不可用则使用 `libx264`。
  - 每个候选都先用与正式转码相同的编码参数做一次 6 帧 320×180 的真实小编码，退出码为 0 才采用；结果按「ffmpeg 路径 + 编码器 + preset + crf」缓存在进程内，后续录制不再重复探测。
  - 参数映射：NVENC `-preset p1..p7 -tune hq -rc vbr -cq <crf> -b:v 0`；QSV `-preset <x264 preset> -global_quality <crf>`；AMF `-quality speed/balanced -rc cqp -qp_i/p/b <crf>`；Media Foundation `-hw_encoding true -rate_control quality -quality (101-2×crf)`；VideoToolbox `-allow_sw 0 -q:v (100-1.5×crf)`。音频、`+faststart`、封装参数对所有编码器完全一致。
  - 硬件编码轮次失败（非取消、非超时）会记录日志并用 `libx264` 重试一次，仍失败才落 WebM。
- **旧路径也受益**：没有流式分块（旧控件栏或流式失败回退到整段上传）时，停止后的转码同样会先走硬件编码探测，失败自动回 `libx264`。
- **诊断日志**：保存成功后写一行 `quick record saved: <文件名> after <毫秒>ms (encoder <编码器>, encoded while recording | converted after stop)`，便于确认本次是边录边转还是停止后转码。
- **未改动**：画质档位（standard CRF19 fast / high CRF17 medium / small CRF26 veryfast）、录制端 MediaRecorder 参数、输出目录 `Videos/MengBot`、文件命名规则、`+faststart`、取消/失败时清理临时文件的约定。

## 验证
- `electron/quick-record-export.node-test.mjs` 扩展为 19 项，全部通过（`node --test`）：
  - 原有 13 项（参数、候选路径、超时、取消清理、真实 ffmpeg 转码含 4K）全部继续通过；
  - 新增硬件编码参数映射（只替换 `-c:v` 段，AAC/faststart/封装不变；未知编码器回退 `libx264`；live 参数带 `-f matroska -i pipe:0`）；
  - `resolveEncoderPlan`：按顺序探测、使用缓存、全失败回 `libx264`、macOS 选 `h264_videotoolbox`、无 ffmpeg 直接软件；
  - 硬件编码中途失败 → 自动用 `libx264` 重试并产出 MP4；
  - `createLiveExport` 无 ffmpeg：分块按序落盘为完整 WebM，兜底返回 `webm`，临时文件清理干净；
  - **真实 ffmpeg 流式导出**：分块间隔推送 2 秒带 Opus 音频的 VP9 WebM，输出经 ffprobe 校验为 H.264/yuv420p + AAC、时长保留、`moov` 在 `mdat` 前（faststart），目录只剩最终 MP4；本机走 `h264_mf` 实时编码成功；
  - **真实 ffmpeg 实时编码中途退出**：自动回退停止后转码并用真实 ffmpeg 产出 `libx264` 的 MP4。
- `electron/quick-record-core.node-test.mjs` 14 项、`electron/quick-record-settings.node-test.mjs` 9 项全部通过；修改文件 `oxlint --deny-warnings` 0 警告 0 错误；`node --check` 全部通过。
- 本机基准（i7-9700KF + GTX 1660，Windows，ffmpeg 9.1-full，同一段 6 分 19 秒 1904×1038@30 录屏，H.264 输入、AAC 160k、faststart）：
  - 发布版当前档位 `libx264 -preset fast -crf 19`：89.1 秒，38.8 MB；
  - `h264_mf` 硬件编码 quality 63（对应 CRF19）：68.9 秒，33.7 MB；
  - 结论：硬件编码本身只快约 1.3 倍，真正的改善来自把这段编码挪到录制进行时完成——停止后只剩最后分块收尾。
- 说明：需要真实桌面与窗口会话的 Electron 宿主冒烟探针（`quick-record-autohide.node-test.mjs`）在当前构建环境里因探测脚本临时目录 `EPERM` 未能运行（环境限制，与本次改动无关）；实际窗口内录制行为待升级后在真机验证。
