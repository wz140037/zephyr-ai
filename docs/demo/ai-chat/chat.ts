import { providers, systemPrompt, type ProviderId } from "../api/config"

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
 * 流式对话，同时支持两种后端：
 *
 * 本地 zephyr-ai-service（POST /api/chat）的 SSE 帧：
 *   data: {"delta":"增量正文","done":false}
 *   data: {"delta":"","done":true,"usage":{...},"timing":{...}}
 *   data: [DONE]
 *
 * DeepSeek 官方（POST /api/deepseek/chat/completions）走 OpenAI 协议：
 *   data: {"choices":[{"delta":{"content":"增量"}}]}
 *   data: {"choices":[...],"usage":{...}}   ← stream_options.include_usage
 *   data: [DONE]
 *
 * 本地服务对未知字段直接 400，所以两条分支各自组装 body，不要混着塞。
 */
export async function chatAIStream(providerId: ProviderId, data: ChatRequest, { onMessage, onEnd, onError }: ChatStreamOptions = {}) {
  const provider = providers[providerId]
  const started = Date.now()
  let firstTokenAt = 0

  let ended = false
  const meta: { timing?: ChatTiming; usage?: ChatUsage } = {}
  const end = () => {
    if (ended) return
    ended = true
    const total = Date.now() - started
    meta.timing = {
      ...meta.timing,
      total_ms: meta.timing?.total_ms ?? total,
      first_token_ms: meta.timing?.first_token_ms ?? (firstTokenAt ? firstTokenAt - started : undefined)
    }
    onEnd?.(meta)
  }

  try {
    // system 放最前面，后面接完整多轮历史，模型才能看见上文
    const payload: ChatMessage[] = systemPrompt
      ? [{ role: "system", content: systemPrompt }, ...data.messages]
      : [...data.messages]

    const body =
      provider.protocol === "zephyr"
        ? { messages: payload, stream: true }
        : {
            model: provider.apiModel,
            messages: payload,
            stream: true,
            stream_options: { include_usage: true }
          }

    const res = await fetch(provider.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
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

        // 两边出错都不会静默断流，这里统一抛出去
        if (obj?.error) throw new Error(String(obj.error.message ?? obj.error))

        const text = provider.protocol === "zephyr" ? obj?.delta : obj?.choices?.[0]?.delta?.content

        if (obj?.timing) meta.timing = obj.timing
        if (obj?.usage) meta.usage = obj.usage

        if (text) {
          if (!firstTokenAt) firstTokenAt = Date.now()
          onMessage?.(String(text))
        }

        // 本地服务用 done 标记收尾；OpenAI 协议靠 [DONE]，上面已经处理
        if (provider.protocol === "zephyr" && obj?.done) {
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
