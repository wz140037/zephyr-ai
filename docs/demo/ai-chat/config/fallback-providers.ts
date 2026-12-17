import type { Provider } from "../../api/provider"

/** /api/providers 不可用时的兜底列表，避免切换器整个消失。 */
export const FALLBACK_PROVIDERS: readonly Provider[] = [
  {
    id: "local",
    label: "本地",
    badge: "Qwen3-4B",
    kind: "local",
    model: "qwen3-4b",
    available: true
  }
]
