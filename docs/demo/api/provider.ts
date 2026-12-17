import { fetchJson } from "./transport"

const PROVIDERS_ENDPOINT = "/api/providers"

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

export interface GetProvidersResponse {
  default: string
  providers: Provider[]
}

export interface GetProvidersOptions {
  signal?: AbortSignal
}

function parseProvider(value: unknown): Provider | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null

  const record = value as Record<string, unknown>
  const { id, label, badge, kind, model, available, reason } = record
  if (typeof id !== "string" || id.trim().length === 0) return null
  if (typeof label !== "string" || label.trim().length === 0) return null
  if (typeof badge !== "string" || typeof kind !== "string" || typeof model !== "string") return null
  if (typeof available !== "boolean") return null
  if (reason !== undefined && reason !== null && typeof reason !== "string") return null

  return {
    id,
    label,
    badge,
    kind,
    model,
    available,
    ...(typeof reason === "string" && reason.length > 0 ? { reason } : {})
  }
}

/** GET /api/providers：逐项校验并过滤畸形条目，全部非法时抛错交由页面回退。 */
export async function getProviders(options: GetProvidersOptions = {}): Promise<GetProvidersResponse> {
  const payload = await fetchJson<unknown>(PROVIDERS_ENDPOINT, { signal: options.signal })
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Invalid /api/providers response")
  }

  const record = payload as Record<string, unknown>
  if (typeof record.default !== "string" || !Array.isArray(record.providers)) {
    throw new Error("Invalid /api/providers response")
  }

  const providers: Provider[] = []
  const seenIds = new Set<string>()
  let ignoredCount = 0

  for (const entry of record.providers) {
    const provider = parseProvider(entry)
    if (!provider || seenIds.has(provider.id)) {
      ignoredCount += 1
      continue
    }
    seenIds.add(provider.id)
    providers.push(provider)
  }

  if (ignoredCount > 0) {
    console.warn(`[ai-chat] ignored ${ignoredCount} invalid provider entr${ignoredCount === 1 ? "y" : "ies"}`)
  }
  if (record.providers.length > 0 && providers.length === 0) {
    throw new Error("Invalid /api/providers response: no valid providers")
  }

  return { default: record.default, providers }
}
