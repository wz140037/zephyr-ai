// 对话接口与模型来源
//   本地（local）  → 同源 /api/chat，本机 Node 服务反代到 zephyr-ai-service(:8090) → llama.cpp
//   DeepSeek（ds） → 同源 /api/deepseek/chat/completions，本机 Node 服务补 key 后转发官方 API
// 两条链路都是同源，前端不持有任何密钥。
const env = (import.meta as any).env

export type ProviderId = "local" | "deepseek"

export interface Provider {
  id: ProviderId
  /** 按钮主标签 */
  label: string
  /** 按钮补充说明（窄屏隐藏） */
  extra: string
  endpoint: string
  /** 回执里展示的模型名 */
  model: string
  /** 实际发给接口的模型名 */
  apiModel: string
  /** 协议：本地是 {delta,done}，DeepSeek 是 OpenAI 的 choices[].delta */
  protocol: "zephyr" | "openai"
}

export const providers: Record<ProviderId, Provider> = {
  local: {
    id: "local",
    label: "本地",
    extra: "Qwen3-4B",
    endpoint: "/api/chat",
    model: "Qwen3-4B",
    apiModel: "qwen3-4b",
    protocol: "zephyr"
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    extra: "官方",
    endpoint: "/api/deepseek/chat/completions",
    model: "DeepSeek",
    apiModel: env.VITE_DEEPSEEK_MODEL ?? "deepseek-chat",
    protocol: "openai"
  }
}

export const providerList: Provider[] = [providers.local, providers.deepseek]

export const DEFAULT_PROVIDER: ProviderId = "local"

/** 记住上次选的模型 */
export const PROVIDER_STORAGE = "zephyr_ai_provider"

// 系统提示词：决定回答风格和边界。可用 VITE_SYSTEM_PROMPT 覆盖
export const systemPrompt =
  env.VITE_SYSTEM_PROMPT ??
  '你是 Zephyr AI 助手。回答简洁、准确、有条理；讲步骤或做对比时用 Markdown 列表或表格。' +
  '不确定的内容要明确说明不确定，不要编造。'
