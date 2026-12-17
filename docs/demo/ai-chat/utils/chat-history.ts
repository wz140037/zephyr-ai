import type { ChatMessage } from "../../api/chat"
import { MAX_HISTORY_MESSAGES } from "../constants/chat"

export type ChatHistoryMessage = Omit<ChatMessage, "role"> & {
  role: "user" | "assistant"
}

/**
 * 生成发送用历史副本：除 system 外不超过上限、首条为 user、user/assistant 交替。
 * 超限时优先从最旧的完整轮次开始丢弃。
 */
export function prepareHistoryForRequest(
  history: readonly ChatHistoryMessage[],
  maxHistory = MAX_HISTORY_MESSAGES
): ChatHistoryMessage[] {
  const alternating: ChatHistoryMessage[] = []

  for (const message of history) {
    if (!message || (message.role !== "user" && message.role !== "assistant")) continue
    const last = alternating[alternating.length - 1]

    if (message.role === "user") {
      if (last?.role === "user") {
        alternating[alternating.length - 1] = { role: "user", content: message.content }
      } else {
        alternating.push({ role: "user", content: message.content })
      }
      continue
    }

    if (!last || last.role === "assistant") continue
    alternating.push({ role: "assistant", content: message.content })
  }

  const limit = Math.max(0, maxHistory)
  let start = Math.max(0, alternating.length - limit)
  if (alternating[start]?.role !== "user") start += 1
  return alternating.slice(start, start + limit)
}

function normalizeHistoryInPlace(
  history: ChatHistoryMessage[],
  maxHistory: number
): void {
  const normalized = prepareHistoryForRequest(history, maxHistory)
  history.splice(0, history.length, ...normalized)
}

/** 这一轮没有答上来时撤回刚才压入的提问，避免下一轮带无人回答的问题。 */
export function removePendingQuestion(history: ChatHistoryMessage[]): void {
  if (history[history.length - 1]?.role === "user") history.pop()
}

/**
 * 把完整回答并入上下文，再按条数截断并保证首条为 user、角色交替。
 * 空白回答按失败处理，撤回 pending user 并返回 false。
 */
export function appendAssistantAnswer(
  history: ChatHistoryMessage[],
  answer: string,
  maxHistory = MAX_HISTORY_MESSAGES
): boolean {
  if (!answer.trim()) {
    removePendingQuestion(history)
    normalizeHistoryInPlace(history, maxHistory)
    return false
  }

  history.push({ role: "assistant", content: answer })
  normalizeHistoryInPlace(history, maxHistory)
  return true
}
