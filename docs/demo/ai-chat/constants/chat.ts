import type { CapabilityCard, ChatViewMessage } from "../types/chat"

export const MAX_HISTORY_MESSAGES = 20
export const PROVIDER_STORAGE_KEY = "zephyr_ai_provider"
export const MOBILE_CHAT_MAX_WIDTH = 640
export const SHORT_VIEWPORT_MAX_HEIGHT = 520
export const MOBILE_HEIGHT_MARGIN = 8
export const AUTO_SCROLL_THRESHOLD = 80
export const MARKDOWN_STREAM_RENDER_INTERVAL_MS = 80
export const PROVIDER_CATALOG_TIMEOUT_MS = 10_000

export const PROVIDER_LOADING_MESSAGE = "正在加载模型列表…"
export const PROVIDER_LOAD_ERROR_MESSAGE = "模型列表加载失败，已使用本地兜底模型。"
export const PROVIDER_LOAD_TIMEOUT_MESSAGE = "模型列表加载超时，已使用本地兜底模型。"
export const PROVIDER_EMPTY_MESSAGE = "服务端未返回模型来源，已使用本地兜底配置。"
export const PROVIDER_UNAVAILABLE_MESSAGE = "当前没有可用模型，请检查服务端配置后重试。"
export const PROVIDER_SEND_UNAVAILABLE_PREFIX = "当前没有可用模型，无法发送。"

export const CHAT_ERROR_PREFIX = "AI 响应失败："
export const EMPTY_RESPONSE_REASON = "未收到有效回答"

export const WELCOME_MESSAGE: Omit<ChatViewMessage, "id"> = {
  role: "ai",
  content: "你好，我是 Zephyr AI 助手。右上角可以在本地模型和官方 API 之间切换，有什么可以帮你？"
}

export const CAPABILITY_CARDS: readonly CapabilityCard[] = [
  {
    title: "本地模型推理",
    description: "Qwen3-4B 跑在本机 llama.cpp 上，量化权重，对话内容不出内网。"
  },
  {
    title: "流式响应",
    description: "SSE 逐字返回，首字延迟秒级；多轮上下文由前端维护，服务端无状态。"
  },
  {
    title: "密钥不落前端",
    description: "统一走服务端 /api/chat，官方 API 的密钥由服务端配置注入，浏览器只认识 provider 名字。"
  }
]
