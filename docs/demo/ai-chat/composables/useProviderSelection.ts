import { computed, onScopeDispose, ref, watch, type Ref } from "vue"
import { getProviders, type GetProvidersResponse, type Provider } from "../../api/provider"
import { isAbortError } from "../../api/transport"
import { FALLBACK_PROVIDERS } from "../config/fallback-providers"
import {
  PROVIDER_CATALOG_TIMEOUT_MS,
  PROVIDER_EMPTY_MESSAGE,
  PROVIDER_LOAD_ERROR_MESSAGE,
  PROVIDER_LOAD_TIMEOUT_MESSAGE
} from "../constants/chat"
import {
  clearStoredProviderId,
  readStoredProviderId,
  storeProviderId
} from "../utils/provider-storage"

export type ProviderCatalogStatus = "loading" | "ready" | "fallback"

export interface UseProviderSelectionOptions {
  /** 对话请求进行中时暂存目录更新，避免改写本轮活动 provider。 */
  locked?: Readonly<Ref<boolean>>
}

function pickProvider(list: readonly Provider[], storedId: string, serverDefault = ""): string {
  const stored = storedId
    ? list.find((provider) => provider.id === storedId && provider.available)
    : undefined
  if (stored) return stored.id

  const preferredDefault = serverDefault
    ? list.find((provider) => provider.id === serverDefault && provider.available)
    : undefined
  if (preferredDefault) return preferredDefault.id

  const firstAvailable = list.find((provider) => provider.available)
  if (firstAvailable) return firstAvailable.id

  const fallbackDefault = serverDefault
    ? list.find((provider) => provider.id === serverDefault)
    : undefined
  return fallbackDefault?.id ?? list[0]?.id ?? FALLBACK_PROVIDERS[0].id
}

/**
 * 模型来源目录、选择与持久化。
 * 目录加载完成前禁止发送；失败时保留兜底并暴露可重试状态。
 */
export function useProviderSelection(options: UseProviderSelectionOptions = {}) {
  let preferredProviderId = readStoredProviderId()
  const providers = ref<Provider[]>([...FALLBACK_PROVIDERS])
  const selectedProviderId = ref(pickProvider(providers.value, preferredProviderId))
  const status = ref<ProviderCatalogStatus>("loading")
  const errorMessage = ref("")

  const isLoadingProviders = computed(() => status.value === "loading")
  const providerCatalogReady = computed(() => status.value !== "loading")
  const hasAvailableProvider = computed(() => providers.value.some((provider) => provider.available))
  const unavailableProviderReasons = computed(() =>
    providers.value
      .filter((provider) => !provider.available)
      .map((provider) => `${provider.label}：${provider.reason || "服务端未启用"}`)
  )
  const currentProvider = computed(
    () => providers.value.find((provider) => provider.id === selectedProviderId.value) ?? providers.value[0]
  )

  let latestRequestId = 0
  let activeController: AbortController | null = null
  let pendingPayload: GetProvidersResponse | null = null
  let pendingFailure: string | null = null

  function applyProviderPayload(payload: GetProvidersResponse): void {
    if (!payload.providers.length) {
      providers.value = [...FALLBACK_PROVIDERS]
      status.value = "fallback"
      errorMessage.value = PROVIDER_EMPTY_MESSAGE
      selectedProviderId.value = pickProvider(providers.value, preferredProviderId)
      return
    }

    const nextProviders = payload.providers
    providers.value = nextProviders
    status.value = "ready"
    errorMessage.value = ""

    const storedProvider = preferredProviderId
      ? nextProviders.find((provider) => provider.id === preferredProviderId)
      : undefined
    if (preferredProviderId && (!storedProvider || !storedProvider.available)) {
      preferredProviderId = ""
      clearStoredProviderId()
    }

    selectedProviderId.value = pickProvider(
      nextProviders,
      storedProvider?.available ? preferredProviderId : "",
      payload.default
    )
  }

  function applyProviderFailure(message = PROVIDER_LOAD_ERROR_MESSAGE): void {
    providers.value = [...FALLBACK_PROVIDERS]
    status.value = "fallback"
    errorMessage.value = message
    selectedProviderId.value = pickProvider(providers.value, preferredProviderId)
  }

  async function loadProviders(): Promise<void> {
    const requestId = ++latestRequestId
    activeController?.abort()
    const controller = new AbortController()
    activeController = controller
    pendingPayload = null
    pendingFailure = null
    status.value = "loading"
    errorMessage.value = ""
    let timedOut = false
    const timeoutId = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, PROVIDER_CATALOG_TIMEOUT_MS)

    try {
      const payload = await getProviders({ signal: controller.signal })
      if (requestId !== latestRequestId || controller.signal.aborted) return
      clearTimeout(timeoutId)

      if (options.locked?.value) {
        pendingPayload = payload
        status.value = "ready"
        return
      }
      applyProviderPayload(payload)
    } catch (error) {
      if (requestId !== latestRequestId) return
      if (controller.signal.aborted && !timedOut) return
      if (!timedOut && isAbortError(error)) return

      console.warn("[ai-chat] failed to load providers", error)
      const failureMessage = timedOut ? PROVIDER_LOAD_TIMEOUT_MESSAGE : PROVIDER_LOAD_ERROR_MESSAGE
      if (options.locked?.value) {
        pendingFailure = failureMessage
        status.value = "fallback"
        errorMessage.value = failureMessage
        return
      }
      applyProviderFailure(failureMessage)
    } finally {
      clearTimeout(timeoutId)
      if (activeController === controller) activeController = null
    }
  }

  function selectProvider(id: string): void {
    if (options.locked?.value) return
    if (id === selectedProviderId.value) return

    const hit = providers.value.find((provider) => provider.id === id)
    if (!hit || !hit.available) return

    preferredProviderId = id
    selectedProviderId.value = id
    storeProviderId(id)
  }

  if (options.locked) {
    watch(
      () => options.locked?.value,
      (isLocked) => {
        if (isLocked) return
        if (pendingPayload) {
          const payload = pendingPayload
          pendingPayload = null
          applyProviderPayload(payload)
          return
        }
        if (pendingFailure) {
          const failureMessage = pendingFailure
          pendingFailure = null
          applyProviderFailure(failureMessage)
        }
      }
    )
  }

  onScopeDispose(() => {
    latestRequestId += 1
    activeController?.abort()
    activeController = null
    pendingPayload = null
    pendingFailure = null
  })

  return {
    providers,
    selectedProviderId,
    currentProvider,
    providerStatus: status,
    providerCatalogReady,
    isLoadingProviders,
    errorMessage,
    hasAvailableProvider,
    unavailableProviderReasons,
    loadProviders,
    selectProvider
  }
}
