const MAX_ERROR_DETAIL_LENGTH = 300

export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 60_000

/** 统一的 HTTP 失败对象，保持「HTTP 状态码 + 截断后的响应正文」提示格式。 */
export class ApiRequestError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(`HTTP ${status} ${detail.slice(0, MAX_ERROR_DETAIL_LENGTH)}`)
    this.name = "ApiRequestError"
    this.status = status
    this.detail = detail
  }
}

export class StreamIdleTimeoutError extends Error {
  constructor(timeoutMs: number) {
    const seconds = timeoutMs / 1000
    const label = seconds >= 1 ? `${Math.round(seconds)} 秒` : `${timeoutMs} 毫秒`
    super(`流式响应超过 ${label} 未收到数据`)
    this.name = "StreamIdleTimeoutError"
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  )
}

function createAbortError(): Error {
  const error = new Error("Aborted")
  error.name = "AbortError"
  return error
}

/** 低层 JSON 请求：只负责请求头、HTTP 错误归一化和 JSON 解析。 */
export async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has("Accept")) headers.set("Accept", "application/json")

  const response = await fetch(url, { ...init, headers })
  if (!response.ok) {
    const detail = await response.text().catch(() => "")
    throw new ApiRequestError(response.status, detail)
  }

  return (await response.json()) as T
}

/** 低层 SSE 连接：失败时与原实现一样读取响应正文用于错误提示。 */
export async function openEventStream(
  url: string,
  init: RequestInit = {}
): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(url, init)
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "")
    throw new ApiRequestError(response.status, detail)
  }

  return response.body
}

function readWithIdleTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return reader.read()

  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new StreamIdleTimeoutError(timeoutMs))
    }, timeoutMs)

    reader.read().then(
      (result) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(result)
      },
      (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

export interface ReadSseOptions {
  signal?: AbortSignal
  idleTimeoutMs?: number
}

/**
 * 读取 SSE 的 data 事件。
 * 支持 LF、CRLF、纯 CR 换行，跨 chunk 的 CRLF/UTF-8 分片，以及多行 data 拼接。
 * 返回 true 表示消费方已主动结束，无需继续读取。
 */
export async function readSseData(
  body: ReadableStream<Uint8Array>,
  onData: (payload: string) => boolean | void,
  options: ReadSseOptions = {}
): Promise<void> {
  const { signal, idleTimeoutMs = DEFAULT_STREAM_IDLE_TIMEOUT_MS } = options
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let dataLines: string[] = []
  let skipLeadingLf = false

  const dispatchData = (): boolean => {
    if (!dataLines.length) return false
    const payload = dataLines.join("\n").trim()
    dataLines = []
    if (!payload) return false
    return onData(payload) === true
  }

  const processLine = (line: string): boolean => {
    if (line === "") return dispatchData()
    if (line.startsWith(":")) return false

    const colonIndex = line.indexOf(":")
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex)
    let value = colonIndex === -1 ? "" : line.slice(colonIndex + 1)
    if (value.startsWith(" ")) value = value.slice(1)

    if (field === "data") dataLines.push(value)
    return false
  }

  const feed = (text: string, final = false): boolean => {
    buffer += text
    let start = 0

    for (let i = 0; i < buffer.length; i += 1) {
      const ch = buffer[i]

      if (skipLeadingLf) {
        skipLeadingLf = false
        if (ch === "\n") {
          start = i + 1
          continue
        }
      }

      if (ch !== "\r" && ch !== "\n") continue

      const line = buffer.slice(start, i)
      if (ch === "\r" && buffer[i + 1] === "\n") {
        i += 1
        start = i + 1
      } else {
        start = i + 1
        if (ch === "\r" && i === buffer.length - 1) skipLeadingLf = true
      }

      if (processLine(line)) {
        buffer = buffer.slice(start)
        return true
      }
    }

    buffer = buffer.slice(start)
    if (!final) return false

    if (buffer.length > 0) {
      const line = buffer
      buffer = ""
      if (processLine(line)) return true
    }

    return dataLines.length > 0 ? dispatchData() : false
  }

  try {
    while (true) {
      if (signal?.aborted) throw createAbortError()

      const { done, value } = await readWithIdleTimeout(reader, idleTimeoutMs)
      if (done) break
      if (value && feed(decoder.decode(value, { stream: true }))) return
    }

    if (feed(decoder.decode(), true)) return
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
