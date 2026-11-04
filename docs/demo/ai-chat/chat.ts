import { chatEndpoint, providersEndpoint, systemPrompt, type ProvidersPayload } from "../api/config"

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

export interface ChatMeta {
  timing?: ChatTiming
  usage?: ChatUsage
  /** 服务端确认的模型来源与模型名 */
  provider?: string
  model?: string
}

export interface ChatStreamOptions {
  onMessage?: (text: string) => void
  onEnd?: (meta: ChatMeta) => void
  onError?: (err: unknown) => void
}

/** 拉取服务端支持的模型来源；失败返回 null，由调用方兜底 */
export async function fetchProviders(): Promise<ProvidersPayload | null> {
  try {
    const res = await fetch(providersEndpoint, { headers: { Accept: "application/json" } })
    if (!res.ok) return null
    const data = await res.json()
    if (!data || !Array.isArray(data.providers)) return null
    return data as ProvidersPayload
  } catch {
    return null
  }
}

/**
 * 流式对话。只有一种协议：
 *   data: {"delta":"增量正文","done":false}
 *   data: {"delta":"","done":true,"provider":"local","model":"qwen3-4b","usage":{...},"timing":{...}}
 *   data: [DONE]
 *
 * provider 决定服务端走本机还是官方，前端不拼上游地址、不带任何密钥。
 */
export async function chatAIStream(providerId: string, data: ChatRequest, { onMessage, onEnd, onError }: ChatStreamOptions = {}) {
  const started = Date.now()
  let firstTokenAt = 0
  let ended = false

  const meta: ChatMeta = {}
  const end = () => {
    if (ended) return
    ended = true
    meta.timing = {
      ...meta.timing,
      total_ms: meta.timing?.total_ms ?? Date.now() - started,
      first_token_ms: meta.timing?.first_token_ms ?? (firstTokenAt ? firstTokenAt - started : undefined)
    }
    onEnd?.(meta)
  }

  try {
    // system 放最前面，后面接完整多轮历史，模型才能看见上文
    const messages: ChatMessage[] = systemPrompt
      ? [{ role: "system", content: systemPrompt }, ...data.messages]
      : [...data.messages]

    const res = await fetch(chatEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: providerId, messages, stream: true })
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

        // 上游出错不会静默断流，服务端会在流里带 error
        if (obj?.error) throw new Error(String(obj.error))

        if (obj?.timing) meta.timing = obj.timing
        if (obj?.usage) meta.usage = obj.usage
        if (obj?.provider) meta.provider = String(obj.provider)
        if (obj?.model) meta.model = String(obj.model)

        if (obj?.delta) {
          if (!firstTokenAt) firstTokenAt = Date.now()
          onMessage?.(String(obj.delta))
        }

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
