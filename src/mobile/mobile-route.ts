/**
 * 手机端的"列表 ⇄ 会话"路由。
 *
 * 原生 App 里列表是一个页面、会话是 push 上去的一页，系统返回键/侧滑就是 pop。
 * Web 端用 `?chat=<id>` 表示"在会话里"，没有这个参数就是列表页——
 * 于是返回键、深链、手势都落在浏览器自己的历史栈上，不另造一套状态机。
 */
export const PHONE_CHAT_PARAM = "chat";
/** 深链定位：`?chat=<id>&mention=<messageId>` 进会话后直接滚到那条消息。 */
export const PHONE_MENTION_PARAM = "mention";

export function readPhoneChat(search: string): string | null {
  const value = new URLSearchParams(search).get(PHONE_CHAT_PARAM);
  return value && value.trim() ? value : null;
}

function withChat(search: string, id: string | null): string {
  const params = new URLSearchParams(search);
  if (id === null) params.delete(PHONE_CHAT_PARAM);
  else params.set(PHONE_CHAT_PARAM, id);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function phoneChatSearch(search: string, id: string): string {
  return withChat(search, id);
}

export function phoneListSearch(search: string): string {
  return withChat(search, null);
}

export function readPhoneMention(search: string): string | null {
  const value = new URLSearchParams(search).get(PHONE_MENTION_PARAM);
  return value && value.trim() ? value : null;
}

function withMention(search: string, id: string | null): string {
  const params = new URLSearchParams(search);
  if (id === null) params.delete(PHONE_MENTION_PARAM);
  else params.set(PHONE_MENTION_PARAM, id);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** 进会话并定位到某条 @我的消息。 */
export function phoneMentionSearch(search: string, chatId: string, messageId: string): string {
  return withMention(phoneChatSearch(search, chatId), messageId);
}

/** 定位消费掉之后把 mention 摘掉，免得返回/刷新时重放。 */
export function phoneMentionConsumedSearch(search: string): string {
  return withMention(search, null);
}
