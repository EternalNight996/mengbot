// Runtime settings for the pay service, stored beside the orders. Secrets stay in this file and are
// never returned to the browser.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

export type PayChannelSetting = "manual" | "xorpay" | "cmb";

/** CMB aggregated payment: filled in after the ICP filing and merchant onboarding. */
export interface CmbSettings {
  merchantNo: string;
  appId: string;
  privateKey: string;
  platformPublicKey: string;
  apiBase: string;
}

export interface EmailSettings {
  enabled: boolean;
  /** A link to the setup guide shown beside the form. */
  docUrl: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
}

export interface WebhookSettings {
  enabled: boolean;
  url: string;
  docUrl?: string;
}

/** Feishu can sign every call; the secret is optional. */
export interface FeishuSettings extends WebhookSettings {
  secret: string;
}

export interface QqSettings {
  enabled: boolean;
  docUrl?: string;
  /** qmsg: a personal QQ push key; official: the QQ open-platform bot. */
  mode: "qmsg" | "official";
  key: string;
  qq: string;
  appId: string;
  secret: string;
  groupOpenId: string;
}

export interface PaySettings {
  payment: { channel: PayChannelSetting; xorpayAid: string; xorpaySecret: string; qrWechat: string; qrAlipay: string; cmb: CmbSettings };
  notify: {
    email: EmailSettings;
    feishu: FeishuSettings;
    wecom: WebhookSettings;
    dingtalk: WebhookSettings;
    pushplus: WebhookSettings;
    telegram: { enabled: boolean; botToken: string; chatId: string; docUrl?: string };
    qq: QqSettings;
  };
  order: { requirePhone: boolean };
}

export interface SettingsView {
  payment: {
    channel: PayChannelSetting;
    xorpayAid: string;
    xorpaySecretSet: boolean;
    cmb: CmbSettings & { privateKeySet: boolean };
  };
  notify: {
    email: EmailSettings & { passSet: boolean };
    feishu: FeishuSettings & { secretSet: boolean };
    wecom: WebhookSettings;
    dingtalk: WebhookSettings;
    pushplus: WebhookSettings;
    telegram: { enabled: boolean; botTokenSet: boolean; chatId: string; docUrl?: string };
    qq: QqSettings & { secretSet: boolean };
  };
  order: { requirePhone: boolean };
}

export function defaultSettings(env: Record<string, string | undefined>): PaySettings {
  const aid = env.XPAY_AID ?? "";
  const secret = env.XPAY_SECRET ?? "";
  return {
    payment: {
      channel: aid && secret ? "xorpay" : "manual",
      xorpayAid: aid,
      xorpaySecret: secret,
      qrWechat: env.PAY_QR_WECHAT ?? "",
      qrAlipay: env.PAY_QR_ALIPAY ?? "",
      cmb: {
        merchantNo: env.CMB_MERCHANT_NO ?? "",
        appId: env.CMB_APP_ID ?? "",
        privateKey: env.CMB_PRIVATE_KEY ?? "",
        platformPublicKey: env.CMB_PLATFORM_PUBLIC_KEY ?? "",
        apiBase: env.CMB_API_BASE ?? "",
      },
    },
    notify: {
      email: { enabled: false, docUrl: "https://mengbot.com.cn/docs", host: "", port: 465, secure: true, user: "", pass: "", from: "", to: "" },
      feishu: { enabled: false, url: "", secret: "", docUrl: "https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot" },
      wecom: { enabled: false, url: "", docUrl: "https://developer.work.weixin.qq.com/document/path/91770" },
      dingtalk: { enabled: false, url: "", docUrl: "https://open.dingtalk.com/document/orgapp/custom-robot-access" },
      pushplus: { enabled: false, url: "", docUrl: "https://www.pushplus.plus/doc/" },
      telegram: { enabled: false, botToken: "", chatId: "", docUrl: "https://core.telegram.org/bots/features#creating-a-new-bot" },
      qq: { enabled: false, mode: "qmsg", key: "", qq: "", appId: "", secret: "", groupOpenId: "", docUrl: "https://qmsg.zendee.cn/" },
    },
    order: { requirePhone: true },
  };
}

export function loadSettings(file: string, env: Record<string, string | undefined>): PaySettings {
  const defaults = defaultSettings(env);
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<PaySettings>;
    return {
      // Spreading a missing section is a no-op, so the defaults simply survive a partial file.
      payment: { ...defaults.payment, ...parsed.payment },
      notify: {
        email: { ...defaults.notify.email, ...parsed.notify?.email },
        feishu: { ...defaults.notify.feishu, ...parsed.notify?.feishu },
        wecom: { ...defaults.notify.wecom, ...parsed.notify?.wecom },
        dingtalk: { ...defaults.notify.dingtalk, ...parsed.notify?.dingtalk },
        pushplus: { ...defaults.notify.pushplus, ...parsed.notify?.pushplus },
        telegram: { ...defaults.notify.telegram, ...parsed.notify?.telegram },
        qq: { ...defaults.notify.qq, ...parsed.notify?.qq },
      },
      order: { ...defaults.order, ...parsed.order },
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(file: string, settings: PaySettings): void {
  const temp = file + ".tmp";
  writeFileSync(temp, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600 });
  renameSync(temp, file);
}

/** What the browser may see: secrets become "set" flags. */
export function viewSettings(settings: PaySettings): SettingsView {
  return {
    payment: {
      channel: settings.payment.channel,
      xorpayAid: settings.payment.xorpayAid,
      xorpaySecretSet: Boolean(settings.payment.xorpaySecret),
      cmb: {
        merchantNo: settings.payment.cmb.merchantNo,
        appId: settings.payment.cmb.appId,
        platformPublicKey: settings.payment.cmb.platformPublicKey,
        apiBase: settings.payment.cmb.apiBase,
        privateKey: "",
        privateKeySet: Boolean(settings.payment.cmb.privateKey),
      },
    },
    notify: {
      email: { ...settings.notify.email, pass: "", passSet: Boolean(settings.notify.email.pass) },
      feishu: { ...settings.notify.feishu, secret: "", secretSet: Boolean(settings.notify.feishu.secret) },
      wecom: { ...settings.notify.wecom },
      dingtalk: { ...settings.notify.dingtalk },
      pushplus: { ...settings.notify.pushplus },
      telegram: { enabled: settings.notify.telegram.enabled, botTokenSet: Boolean(settings.notify.telegram.botToken), chatId: settings.notify.telegram.chatId, docUrl: settings.notify.telegram.docUrl },
      qq: { ...settings.notify.qq, secret: "", secretSet: Boolean(settings.notify.qq.secret) },
    },
    order: { ...settings.order },
  };
}

/** A password field left empty keeps the stored one; any new text replaces it. */
export function mergeSettings(current: PaySettings, patch: Partial<PaySettings>): PaySettings {
  const payment = (patch.payment ?? {}) as Partial<PaySettings["payment"]>;
  const email = (patch.notify?.email ?? {}) as Partial<EmailSettings>;
  const feishu = (patch.notify?.feishu ?? {}) as Partial<FeishuSettings>;
  const wecom = (patch.notify?.wecom ?? {}) as Partial<WebhookSettings>;
  const dingtalk = (patch.notify?.dingtalk ?? {}) as Partial<WebhookSettings>;
  const pushplus = (patch.notify?.pushplus ?? {}) as Partial<WebhookSettings>;
  const telegram = (patch.notify?.telegram ?? {}) as Partial<PaySettings["notify"]["telegram"]>;
  const qq = (patch.notify?.qq ?? {}) as Partial<QqSettings>;
  return {
    payment: {
      channel: payment.channel ?? current.payment.channel,
      xorpayAid: payment.xorpayAid ?? current.payment.xorpayAid,
      xorpaySecret: payment.xorpaySecret !== undefined && payment.xorpaySecret !== "" ? payment.xorpaySecret : current.payment.xorpaySecret,
      qrWechat: payment.qrWechat ?? current.payment.qrWechat,
      qrAlipay: payment.qrAlipay ?? current.payment.qrAlipay,
      cmb: {
        merchantNo: payment.cmb?.merchantNo ?? current.payment.cmb.merchantNo,
        appId: payment.cmb?.appId ?? current.payment.cmb.appId,
        platformPublicKey: payment.cmb?.platformPublicKey ?? current.payment.cmb.platformPublicKey,
        apiBase: payment.cmb?.apiBase ?? current.payment.cmb.apiBase,
        privateKey: payment.cmb?.privateKey !== undefined && payment.cmb.privateKey !== "" ? payment.cmb.privateKey : current.payment.cmb.privateKey,
      },
    },
    notify: {
      email: {
        ...current.notify.email,
        ...email,
        pass: email.pass !== undefined && email.pass !== "" ? email.pass : current.notify.email.pass,
      },
      feishu: {
        ...current.notify.feishu,
        ...feishu,
        secret: feishu.secret !== undefined && feishu.secret !== "" ? feishu.secret : current.notify.feishu.secret,
      },
      wecom: { ...current.notify.wecom, ...wecom },
      dingtalk: { ...current.notify.dingtalk, ...dingtalk },
      pushplus: { ...current.notify.pushplus, ...pushplus },
      telegram: {
        ...current.notify.telegram,
        enabled: telegram.enabled ?? current.notify.telegram.enabled,
        chatId: telegram.chatId ?? current.notify.telegram.chatId,
        docUrl: telegram.docUrl ?? current.notify.telegram.docUrl,
        botToken: telegram.botToken !== undefined && telegram.botToken !== "" ? telegram.botToken : current.notify.telegram.botToken,
      },
      qq: {
        ...current.notify.qq,
        ...qq,
        secret: qq.secret !== undefined && qq.secret !== "" ? qq.secret : current.notify.qq.secret,
      },
    },
    order: { requirePhone: patch.order?.requirePhone ?? current.order.requirePhone },
  };
}