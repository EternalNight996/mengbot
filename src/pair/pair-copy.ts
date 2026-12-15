import { activeLocale } from "../lib/i18n";
import { productName } from "../lib/brand";

/** Copy for the pairing page. Chinese first (the China edition defaults to zh); English keeps the
 * exact wording the page shipped with, so tests and existing docs still match. */
export interface PairCopy {
  openingCloud: string;
  connectingTo: (label: string) => string;
  title: (mode: "device" | "password" | "email" | "code", label: string) => string;
  myCloud: string;
  intro: (input: { mode: "device" | "password" | "email" | "code" | null; sent: boolean; email: string; cloudHome: boolean }) => string;
  versionOn: (version: string, platform: string) => string;
  expiredLink: string;
  alreadyConnected: string;
  openApp: string;
  email: string;
  password: string;
  emailCode: string;
  usePassword: string;
  useEmailCode: string;
  useDevice: string;
  deviceIntro: string;
  deviceCodeLabel: string;
  deviceOpen: string;
  deviceWaiting: string;
  deviceRetry: string;
  thisDevice: string;
  heading: string;
  subtitle: string;
  tabCode: string;
  tabPassword: string;
  officialSignIn: string;
  registerPrompt: string;
  register: string;
  forgotPassword: string;
  resetHeading: string;
  resetSubtitle: string;
  newPassword: string;
  resetSubmit: string;
  resetDone: string;
  registerHeading: string;
  registerSubtitle: string;
  registerSubmit: string;
  backToSignIn: string;
  pairingCode: string;
  sendCode: string;
  sending: string;
  signIn: string;
  signingIn: string;
  sendNewCode: string;
  haveCode: string;
  signInWithEmail: string;
  connect: string;
  connecting: string;
  switchTo: string;
}

const en: PairCopy = {
  openingCloud: "Opening the Cloud…",
  connectingTo: (label) => `Connecting to ${label}…`,
  title: (mode, label) => `${mode === "code" ? "Connect to" : "Sign in to"} ${label}`,
  myCloud: "My Cloud",
  intro: ({ mode, sent, email, cloudHome }) => {
    if (mode === "device") return "Sign in with your MengBot account: open the official sign-in page, sign in and confirm, and this device signs in.";
    if (mode === "password") return "Enter your MengBot account email and password.";
    if (mode === "email") return sent ? `We emailed an 8-digit code to ${email}. It works once and expires in ten minutes.` : "Enter your email and we will send you a one-time code.";
    if (cloudHome) return `To open the Cloud, choose Open the Cloud in the ${productName()} app on your computer (Settings → Cloud), or Use in your browser on your Plan page. Have a pairing code? Enter it below.`;
    return "Enter the pairing code shown on the server. Codes work once and expire after five minutes.";
  },
  versionOn: (version, platform) => `Version ${version} on ${platform}. `,
  expiredLink: `This link has expired or was already used. In the ${productName()} app on your computer, open Settings → Cloud and choose Open the Cloud.`,
  alreadyConnected: "This browser is already connected.",
  openApp: "Open the app",
  email: "Email",
  password: "Password",
  emailCode: "Code from the email",
  usePassword: "Use your password instead",
  useEmailCode: "Use an email code instead",
  useDevice: "Sign in with a device that is already signed in",
  deviceIntro: "Sign in with your MengBot account: open the official sign-in page, sign in and confirm, and this device signs in.",
  deviceCodeLabel: "Confirmation code",
  deviceOpen: "Open the official MengBot sign-in page",
  deviceWaiting: "Waiting for confirmation on the other device…",
  deviceRetry: "Get a new code",
  thisDevice: "This device",
  heading: "Sign in to MengBot Cloud",
  subtitle: "One account for Cloud and the API. After signing in, this device joins your account.",
  tabCode: "Email code",
  tabPassword: "Password",
  officialSignIn: "Use the official MengBot sign-in page",
  registerPrompt: "No Cloud account yet?",
  register: "Create one",
  forgotPassword: "Forgot password?",
  resetHeading: "Reset your password",
  resetSubtitle: "Set a new password with an email code. Every signed-in device is signed out.",
  newPassword: "New password",
  resetSubmit: "Reset password",
  resetDone: "Password reset. Sign in with the new password.",
  registerHeading: "Create a MengBot Cloud account",
  registerSubtitle: "Create your account with an email code; this device signs in right away.",
  registerSubmit: "Create account and sign in",
  backToSignIn: "Back to sign in",
  pairingCode: "Pairing code",
  sendCode: "Send code",
  sending: "Sending…",
  signIn: "Sign in",
  signingIn: "Signing in…",
  sendNewCode: "Send a new code",
  haveCode: "Have a pairing code instead?",
  signInWithEmail: "Sign in with your email instead",
  connect: "Connect",
  connecting: "Connecting…",
  switchTo: "中文",
};

/** A browser on the machine that runs the server: it is not a second device, and a factory reset lands here. */
function onThisComputer(): boolean {
  if (typeof location === "undefined") return false;
  return /^(127\\.0\\.0\\.1|localhost|\\[::1\\])$/i.test(location.hostname);
}

const zh: PairCopy = {
  openingCloud: "正在打开云端…",
  connectingTo: (label) => `正在连接 ${label}…`,
  title: (mode, label) => `${mode === "code" ? "连接到" : "登录"} ${label}`,
  myCloud: "我的云",
  intro: ({ mode, sent, email, cloudHome }) => {
    if (mode === "device") return "使用 MengBot 官方账号登录：打开官方登录页，登录并确认后，这台设备就会登录。";
    if (mode === "password") return "输入你的 MengBot 账号邮箱和密码。";
    if (mode === "email") return sent ? `我们已向 ${email} 发送了 8 位验证码。它只能使用一次，十分钟内有效。` : "输入你的邮箱，我们会给你发一个一次性验证码。";
    if (cloudHome) return `要打开云端，请在电脑上的 ${productName()} 应用中选择“打开云端”（设置 → 云端），或在方案页点“在浏览器中使用”。已有配对码？在下面输入。`;
    if (onThisComputer()) return `你正在这台电脑上打开：直接打开 ${productName()} 桌面应用就能用，不需要配对码。配对是给手机和别的电脑用的。`;
    return "请输入服务器上显示的配对码。配对码只能使用一次，五分钟后失效。";
  },
  versionOn: (version, platform) => `版本 ${version}，运行于 ${platform}。`,
  expiredLink: `此链接已过期或已被使用。请在电脑上的 ${productName()} 应用里打开 设置 → 云端，选择“打开云端”。`,
  alreadyConnected: "此浏览器已经连接过了。",
  openApp: "打开应用",
  email: "邮箱",
  password: "密码",
  emailCode: "邮件中的验证码",
  usePassword: "改用密码登录",
  useEmailCode: "改用邮箱验证码",
  useDevice: "改用客户端同步登录",
  deviceIntro: "使用 MengBot 官方账号登录：打开官方登录页，登录并确认后，这台设备就会登录。",
  deviceCodeLabel: "确认码",
  deviceOpen: "打开 MengBot 官方登录页",
  deviceWaiting: "等待另一台设备确认…",
  deviceRetry: "重新获取确认码",
  thisDevice: "此设备",
  heading: "登录 MengBot 云端",
  subtitle: "云端与 API 共用一个账号；登录后，这台设备会加入你的账号。",
  tabCode: "验证码登录",
  tabPassword: "密码登录",
  officialSignIn: "使用 MengBot 官方登录页",
  registerPrompt: "还没有 Cloud 账号？",
  register: "注册",
  forgotPassword: "忘记密码？",
  resetHeading: "重置密码",
  resetSubtitle: "用邮箱验证码设置新密码；重置后所有已登录设备都会退出。",
  newPassword: "新密码",
  resetSubmit: "重置密码",
  resetDone: "密码已重置，请用新密码登录。",
  registerHeading: "注册 MengBot 云端",
  registerSubtitle: "用邮箱验证码注册；注册成功后这台设备会直接登录。",
  registerSubmit: "注册并登录",
  backToSignIn: "返回登录",
  pairingCode: "配对码",
  sendCode: "发送验证码",
  sending: "发送中…",
  signIn: "登录",
  signingIn: "登录中…",
  sendNewCode: "重新发送验证码",
  haveCode: "改用配对码",
  signInWithEmail: "改用邮箱登录",
  connect: "连接",
  connecting: "连接中…",
  switchTo: "English",
};

/** The copy for the language the app is showing right now. */
export function pairCopy(): PairCopy {
  return activeLocale().toLowerCase().startsWith("zh") ? zh : en;
}

export const pairCopyForTests = { en, zh };
