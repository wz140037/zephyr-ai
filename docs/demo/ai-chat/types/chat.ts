import type { ChatTiming, ChatUsage } from "../../api/chat"

export type ChatViewRole = "ai" | "user"

export interface ChatViewMessage {
  id: number
  role: ChatViewRole
  content: string
  /** 这一轮由哪个模型回答，切模型后回看对话能分清 */
  model?: string
  /** 这一轮的服务端耗时信息，仅用于展示，不进上下文 */
  timing?: ChatTiming
  usage?: ChatUsage
  /** 服务端返回错误时用于无障碍告警 */
  isError?: boolean
}

export interface CapabilityCard {
  title: string
  description: string
}
