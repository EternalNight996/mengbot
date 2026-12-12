# 价目：运营方自己写，后台可改，不用发版

价目只有一处来源：本机配置里的 `billing.prices`（读取需要 `billing` 权益）。它支持两种口径，二选一：

```jsonc
{
  "billing": {
    "currency": "USD",
    "prices": {
      // 1) 按百万 token：对话模型
      "claudeAgent/claude-sonnet-5": { "inputPerMillion": 3, "outputPerMillion": 15, "cachedInputPerMillion": 0.3 },
      "default": { "inputPerMillion": 1, "outputPerMillion": 3 },

      // 2) 按单位：语音 / 图片 / 视频（unitPrice 是「每一个单位」的美元，永远不是每百万）
      "live/moss-live-1.0": { "unit": "second", "unitPrice": 0.0004 },
      "tts/moss-tts-1.5-flash": { "unit": "character", "unitPrice": 0.00001 },
      "image/doubao-seedream-5.0-flash": { "unit": "image", "unitPrice": 0.02 },
      "video/doubao-seedance-1-0-pro": { "unit": "second", "unitPrice": 0.03 }
    }
  }
}
```

要点：

| 项 | 规则 |
|---|---|
| 键 | `driver/model` 或裸模型名都认；token 价还能用 `default` 兜底 |
| 单位 | `token`（可省）/ `second` / `character` / `image` / `minute` |
| 单位价 | `unitPrice` 是每 1 个单位的美元；写了单位就不再读 token 三个字段 |
| 记在哪 | 账本按「数量 × 单价」记账，行上标 `estimated`（运营方价目，不是厂商回执） |
| 没写的模型 | 仍是 `unpriced`，面板显示「—」，**绝不显示 $0** |
| 怎么改 | 改配置并热加载即可，无需发版；内置计量表（哪些模型按秒/字符/张）在 `server/prices.ts` 的 `DOMESTIC_UNIT_PRICES` |

校验：写入时会过 zod（`server/config.ts` 的 `billing.prices`），单位必须是上面五个之一、单价 `0 ≤ unitPrice ≤ 1,000,000`。

界面：**设置 → 用量 → 售价**（`PricesCard`）可以用下拉选「计费口径」——按百万 token 就填三格，按秒/字符/张/分钟就填一个单价，改完保存即生效。

## 语音转文字（MOSS ASR）

`POST /api/transcribe`（本机界面调用）接收 `{audio: base64, mime, model?}`，用已保存的 MOSS 密钥转写，返回 `{text, seconds}`。

| 项 | 说明 |
|---|---|
| 密钥 | 复用「语音」里那把 MOSS key（`tts.mossKey` / `MB_MOSS_TTS_KEY`），没填时 409 直说，不换别的厂商顶上 |
| 默认模型 | `moss-transcribe-1.0`（`model` 可覆盖，例如 diarize 版本） |
| 上限 | 单段 25 MB；超过 413 |
| 计量 | 返回的 `seconds` 来自接口自己的 usage，可直接进账本按秒记账 |
