// 对话接口与模型来源
//   前端只认识两个同源地址，具体走本机 llama.cpp 还是官方 API 由服务端按 provider 决定，
//   密钥只存在于服务端配置里，浏览器产物和 localStorage 都没有。
const env = (import.meta as any).env

/** 统一对话入口（SSE 流式），请求体带 provider */
export const chatEndpoint = "/api/chat"
/** 可用模型来源列表，切换器据此渲染 */
export const providersEndpoint = "/api/providers"

export interface Provider {
  id: string
  /** 按钮主标签，如「本地」 */
  label: string
  /** 按钮补充说明，窄屏隐藏，如「Qwen3-4B」 */
  badge: string
  /** local：本机；official：厂商官方 API */
  kind: string
  /** 服务端实际会用的模型名，用于回执展示 */
  model: string
  available: boolean
  /** 不可用原因，由服务端给出（如「服务端未配置密钥」） */
  reason?: string
}

export interface ProvidersPayload {
  default: string
  providers: Provider[]
}

/** 服务端列表拿不到时的兜底，避免切换器整个消失 */
export const fallbackProviders: Provider[] = [
  { id: "local", label: "本地", badge: "Qwen3-4B", kind: "local", model: "qwen3-4b", available: true }
]

/** 记住上次选的模型 */
export const PROVIDER_STORAGE = "zephyr_ai_provider"

// 系统提示词：决定回答风格和边界。可用 VITE_SYSTEM_PROMPT 覆盖
export const systemPrompt =
  env.VITE_SYSTEM_PROMPT ??
  "你是 Zephyr AI 助手。回答简洁、准确、有条理；讲步骤或做对比时用 Markdown 列表或表格。" +
  "不确定的内容要明确说明不确定，不要编造。"
