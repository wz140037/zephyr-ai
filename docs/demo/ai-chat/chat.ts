import { chatEndpoint, systemPrompt } from "../api/config"

export interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
}

export interface ChatRequest {
  /** 完整对话历史（调用方维护；system 由内部补在最前面） */
  messages: ChatMessage[]
}

export interface ChatTiming {
  total_ms?: number
  first_token_ms?: number
}

export interface ChatUsage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

export interface ChatStreamOptions {
  onMessage?: (text: string) => void
  onEnd?: (meta: { timing?: ChatTiming; usage?: ChatUsage }) => void
  onError?: (err: unknown) => void
}

/**
 * 调用本机 zephyr-ai-service（POST /api/chat）
 *
 * 服务端 SSE 协议（与 OpenAI 不同，别照抄旧版）：
 *   data: {"delta":"增量正文","done":false}
 *   data: {"delta":"","done":true,"usage":{...},"timing":{...}}
 *   data: [DONE]
 *
 * 注意：服务端只接受 messages / stream / model / temperature / top_p / max_tokens，
 * 多余字段会直接 400，所以这里不要顺手带上别的键。
 */
export async function chatAIStream(data: ChatRequest, { onMessage, onEnd, onError }: ChatStreamOptions = {}) {
  let ended = false
  const meta: { timing?: ChatTiming; usage?: ChatUsage } = {}
  const end = () => {
    if (ended) return
    ended = true
    onEnd?.(meta)
  }

  try {
    // system 放最前面，后面接完整多轮历史，模型才能看见上文
    const payload: ChatMessage[] = systemPrompt
      ? [{ role: "system", content: systemPrompt }, ...data.messages]
      : [...data.messages]

    const res = await fetch(chatEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: payload, stream: true })
    })

    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "")
      throw new Error(`HTTP ${res.status} ${detail.slice(0, 300)}`)
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })

      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""

      for (const raw of lines) {
        const line = raw.trim()
        // 空行是 SSE 的事件分隔符，注释行（: keep-alive）直接跳过
        if (!line.startsWith("data:")) continue

        const chunk = line.slice(5).trim()
        if (chunk === "[DONE]") {
          end()
          return
        }

        let obj: any
        try {
          obj = JSON.parse(chunk)
        } catch {
          // 非 JSON 心跳，忽略
          continue
        }

        // 服务端中途出错会推一帧 error，别静默断流
        if (obj?.error) throw new Error(String(obj.error))

        if (obj?.delta) onMessage?.(String(obj.delta))

        if (obj?.timing) meta.timing = obj.timing
        if (obj?.usage) meta.usage = obj.usage

        if (obj?.done) {
          end()
          return
        }
      }
    }

    end()
  } catch (err) {
    onError?.(err)
  }
}
