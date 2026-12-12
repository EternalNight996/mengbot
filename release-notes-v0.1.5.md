# MengBot 0.1.5

手机端登录页第三次修补：换成 iOS 真正吃的做法。

## 登录页

- 之前两次的路线都错在“拦截 press”上：`pointerdown` 里 `focus()` 之后 `preventDefault()`，在 iOS 上会把这次按压取消掉，键盘照样不弹（实测事件序列：pointerdown → focusin → mousedown → 焦点回到 body）。
- 现在改为在 **`touchstart`（鼠标为 `click`）** 里完成聚焦，且**不调用 preventDefault**：
  - iOS 只在触摸事件内发生的 focus 才弹键盘；
  - 不取消默认行为，就不会把这次按压连同键盘一起取消。
- 表单内任意位置（空白、标题、点偏）按下都会聚焦到邮箱输入框。

## 说明

- 这一版只有 Web/手机端行为变化；桌面安装包仍为 0.1.4。
- 若手机上仍不弹，请用 Safari 打开 `https://app.mengbot.com.cn/pair?v=0.1.5` 并告知：键盘是完全不出现，还是出现后立刻收回。
