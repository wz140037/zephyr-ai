const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env

const DEFAULT_SYSTEM_PROMPT =
  "你是 Zephyr AI 助手。回答简洁、准确、有条理；讲步骤或做对比时用 Markdown 列表或表格。" +
  "不确定的内容要明确说明不确定，不要编造。"

/** 系统提示词：决定回答风格和边界，可用 VITE_SYSTEM_PROMPT 覆盖。 */
export const CHAT_SYSTEM_PROMPT = env?.VITE_SYSTEM_PROMPT ?? DEFAULT_SYSTEM_PROMPT
