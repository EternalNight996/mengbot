// 授权交互会话失效（cookie 丢失 / 链接过期 / 换了浏览器）时的提示页。
// 单独成文件：让 server.ts 里那段 catch 保持短小，也避免内联 HTML 的引号互相打架。
export const interactionExpiredPage = [
  "<!doctype html><html lang='zh-CN'><meta charset='utf-8'>",
  "<meta name='viewport' content='width=device-width,initial-scale=1'>",
  "<title>登录链接已失效</title>",
  "<body style='margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif'>",
  "<div style='max-width:380px;padding:28px;border:1px solid rgba(255,255,255,.1);border-radius:18px;background:rgba(24,25,29,.94);text-align:center'>",
  "<h1 style='margin:0 0 8px;font-size:20px'>登录链接已失效</h1>",
  "<p style='margin:0 0 18px;color:#9a9ca3;font-size:13px;line-height:1.7'>这次授权过程已经过期，或不在同一个浏览器里。请回到应用重新发起登录。</p>",
  "<a href='/account' style='display:inline-block;padding:10px 18px;border-radius:11px;background:linear-gradient(135deg,#ff9a62,#ff6a3d);color:#1b0e07;font-weight:700;text-decoration:none'>前往账号页</a>",
  "</div></body></html>",
].join("");
