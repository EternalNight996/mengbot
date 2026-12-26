# 实时通话动作快通道：人工冒烟与物理接管验证

适用版本：MengBot 0.1.52+（Windows）。自动测试只跑到 **dry-run**（真实编译并启动 PowerShell/C# 指针助手、走完整父子进程协议，但跳过 `SendInput`），不会移动开发机的鼠标。真实注入请在方便时按下面步骤人工确认。

## 1. 真实 SendInput 小范围冒烟（可选，会真实移动指针）

先切换到 **画图 / 白板** 或一个空白文本区，不要停在有删除/支付/发送按钮的窗口；并记住随时按 **Esc** 可中止。

1. 启动桌面版（开发：`pnpm dev:desktop`；或安装已打包版本），开启“允许代我操作”。
2. 发起实时通话，说：“把鼠标移到屏幕中间，画一条波浪线，然后右键点一下鼠标旁边空白处。”
3. 预期：
   - 通话条/悬浮球出现 **“正在操作电脑…”**（`{kind:"task", stage:"acting", step:"screen", phase:"running", ack:false}`）。
   - 指针分 60–120Hz 真实滑到屏幕中间；按住左键沿曲线画出连续线条；松开后安全抬键。
   - 右键点击后模型收到 `{ok:true,result:"已在本机完成 1 个动作…"}` 并自然播报；进度任务收到 `completed`。
4. 若要让 delegate 与快通道并发：在同一句话里让机器人“一边查天气，一边在屏幕中间画个圆”。通话条/球同一时刻只显示最新活跃的一项（正在画时显示“正在操作电脑…”，画完若 delegate 仍工作会切回“正在思考/正在处理…”），两项都结束时清空。

### 仅验证指针助手（不经通话，最直观）

把下面脚本存成临时 `.mjs`，需要 Node 24 与本仓库工作目录；它会在 **2 秒内** 把指针右移 60px 再移回，并按住左键画一小段线（仅在空白画图区使用）：

```js
import { createNativePointerHelper } from "./electron/cua-fast-pointer.mjs";
const h = createNativePointerHelper({ dryRun: false, platform: "win32" });
try {
  const s = await h.screen(); console.log("screen", s);
  const x = Math.round(s.width * 0.5), y = Math.round(s.height * 0.5);
  await h.move(x, y);
  await h.buttonDown("left");
  for (let i = 1; i <= 20; i++) await h.move(x + i * 3, y + Math.round(Math.sin(i / 3) * 12));
  await h.buttonUp("left");
  await h.move(x + 60, y); await h.move(x, y);
  console.log("SendInput smoke done");
} finally { h.dispose(); }
```

## 2. 物理接管：Esc（全局）

快通道手势活跃期间，Electron main 会捕获 `Escape`（优先 `globalShortcut.register("Escape")`；若 Windows/Electron 拒绝裸 Esc，自动回退到常驻指针助手的 `WH_KEYBOARD_LL` 低级键盘钩子，忽略注入事件并吞掉这一次 Esc）。手势结束/取消/挂断/进程退出即注销监听。

验证：
1. 说“在屏幕上画一条很长的横线”（约 3 秒）。
2. 画到一半按物理键盘 **Esc**。
3. 预期：指针立刻停止继续移动；鼠标左键已松开；通话条先显示“正在操作电脑…”，随后短暂显示已取消提示；模型收到 `ok:false` / `cancelled` 文本（“用户按下 Esc 接管，动作已中止…所有按下的鼠标按键都已松开…不会自动重试”），如实告诉用户被接管。
4. 再让机器人画一次：新动作应重新捕获 Esc 并可再次取消。
5. 手势未进行时按 Esc 不应被 MengBot 吞掉（普通应用照常收到）。
6. 控制台若出现 `[cua-fast] escape shortcut unavailable; falling back to the pointer helper keyboard hook` 表示走了低级钩子回退；`escape hook unavailable` 表示两者都不可用（此时仍可用通话条“取消”/语音打断）。

## 3. 未覆盖（P0 已知限制）

- 尚未实现物理鼠标按键/移动接管检测（低级鼠标钩子未加）；仅 Esc 与渲染进程 interrupt / cancel_task / cancel_fast_actions / 挂断 / 重连。
- `screenshot` 不在 DSL；`typeText` / `pressKey` 在快通道整批拒绝，需走 `mengbot_operate` 现有审批。
- 本文件中的真实注入步骤为人工确认，CI 不执行非 dry-run 的 SendInput。
