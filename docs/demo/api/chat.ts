import { isAbortError, openEventStream, readSseData } from "./transport"

const CHAT_ENDPOINT = "/api/chat"

export type ChatRole = "system" | "user" | "assistant"

export interface ChatMessage {
  role: ChatRole
  content: string
}

/** POST /api/chat 请求体；字段与服务端 DisallowUnknownFields 契约一致。 */
export interface ChatRequest {
  provider?: string
  messages: ChatMessage[]
  stream?: boolean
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

/** 服务端自有 SSE 帧：delta/done 加最终回执字段，出错时带 error。 */
export interface ChatStreamChunk {
  delta?: string
  done?: boolean
  provider?: string
  model?: string
  timing?: ChatTiming
  usage?: ChatUsage
  error?: string
}

export interface ChatMeta {
  timing?: ChatTiming
  usage?: ChatUsage
  /** 服务端确认的模型来源与模型名 */
  provider?: string
  model?: string
}

export interface ChatStreamCallbacks {
  onMessage?: (text: string) => void
  onEnd?: (meta: ChatMeta) => void
  onError?: (err: unknown) => void
}

export interface ChatStreamOptions extends ChatStreamCallbacks {
  signal?: AbortSignal
  idleTimeoutMs?: number
}

export interface ChatStreamParams {
  providerId: string
  /** 多轮历史；system 提示词由 API 层补在最前面 */
  messages: readonly ChatMessage[]
  systemPrompt?: string
}

/**
 * 流式对话。只有一种协议：
 *   data: {"delta":"增量正文","done":false}
 *   data: {"delta":"","done":true,"provider":"local","model":"qwen3-4b","usage":{...},"timing":{...}}
 *   data: [DONE]
 *
 * provider 决定服务端走本机还是官方，前端不拼上游地址、不带任何密钥。
 * signal 用于卸载或替换请求时取消网络与上游生成；AbortError 不进入用户错误提示。
 */
export async function streamChat(
  params: ChatStreamParams,
  options: ChatStreamOptions = {}
): Promise<void> {
  const { onMessage, onEnd, onError, signal, idleTimeoutMs } = options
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
    const messages: ChatMessage[] = params.systemPrompt
      ? [{ role: "system", content: params.systemPrompt }, ...params.messages]
      : [...params.messages]
    const request: ChatRequest = {
      provider: params.providerId,
      messages,
      stream: true
    }

    const body = await openEventStream(CHAT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal
    })

    await readSseData(
      body,
      (payload) => {
        if (payload === "[DONE]") {
          end()
          return true
        }

        let parsed: unknown
        try {
          parsed = JSON.parse(payload)
        } catch {
          // 非 JSON 心跳，忽略
          return
        }

        if (!parsed || typeof parsed !== "object") return
        const chunk = parsed as ChatStreamChunk

        // 上游出错不会静默断流，服务端会在流里带 error
        if (chunk.error) throw new Error(String(chunk.error))

        if (chunk.timing) meta.timing = chunk.timing
        if (chunk.usage) meta.usage = chunk.usage
        if (chunk.provider) meta.provider = String(chunk.provider)
        if (chunk.model) meta.model = String(chunk.model)

        if (chunk.delta) {
          if (!firstTokenAt) firstTokenAt = Date.now()
          onMessage?.(String(chunk.delta))
        }

        if (chunk.done) {
          end()
          return true
        }
      },
      { signal, idleTimeoutMs }
    )

    end()
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return
    onError?.(err)
  }
}
