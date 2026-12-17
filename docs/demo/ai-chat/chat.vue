<script lang="ts" setup>
import { computed, onMounted, ref, watch } from "vue"
import CapabilityCards from "./components/CapabilityCards.vue"
import ChatComposer from "./components/ChatComposer.vue"
import ChatHeader from "./components/ChatHeader.vue"
import ChatMessageList from "./components/ChatMessageList.vue"
import { useChatSession } from "./composables/useChatSession"
import { useMobileFillHeight } from "./composables/useMobileFillHeight"
import { useProviderSelection } from "./composables/useProviderSelection"
import {
  CAPABILITY_CARDS,
  PROVIDER_LOADING_MESSAGE,
  PROVIDER_SEND_UNAVAILABLE_PREFIX,
  PROVIDER_UNAVAILABLE_MESSAGE
} from "./constants/chat"

const rootRef = ref<HTMLElement>()
const { containerStyle } = useMobileFillHeight(rootRef)

const providerSelectionLocked = ref(false)
const {
  providers,
  selectedProviderId,
  currentProvider,
  providerCatalogReady,
  isLoadingProviders,
  errorMessage: providerErrorMessage,
  hasAvailableProvider,
  unavailableProviderReasons,
  loadProviders,
  selectProvider
} = useProviderSelection({ locked: providerSelectionLocked })

const { input, loading, messages, canSend, send } = useChatSession({
  selectedProviderId,
  currentProvider,
  providerCatalogReady
})

watch(
  loading,
  (isLoading) => {
    providerSelectionLocked.value = isLoading
  },
  { immediate: true, flush: "sync" }
)

onMounted(() => {
  void loadProviders()
})

function handleProviderSelect(id: string): void {
  if (loading.value) return
  selectProvider(id)
}

function handleProviderRetry(): void {
  if (loading.value || isLoadingProviders.value) return
  void loadProviders()
}

const providerNotice = computed(() => {
  if (isLoadingProviders.value) return PROVIDER_LOADING_MESSAGE
  if (providerErrorMessage.value) return providerErrorMessage.value
  if (!hasAvailableProvider.value) return PROVIDER_UNAVAILABLE_MESSAGE
  return ""
})

const providerNoticeTone = computed<"info" | "error">(() =>
  isLoadingProviders.value ? "info" : "error"
)

const providerRetryable = computed(
  () =>
    !isLoadingProviders.value &&
    (Boolean(providerErrorMessage.value) || !hasAvailableProvider.value)
)

const sendDisabledReason = computed(() => {
  if (isLoadingProviders.value || hasAvailableProvider.value) return ""
  const details = unavailableProviderReasons.value.join("；")
  return details
    ? `${PROVIDER_SEND_UNAVAILABLE_PREFIX}${details}`
    : `${PROVIDER_SEND_UNAVAILABLE_PREFIX}${PROVIDER_UNAVAILABLE_MESSAGE}`
})
</script>

<template>
  <div ref="rootRef" class="chat-ai_container" :style="containerStyle">
    <section class="chat-card" aria-label="AI 智能问答">
      <ChatHeader
        :providers="providers"
        :active-provider-id="selectedProviderId"
        :disabled="loading"
        :busy="isLoadingProviders"
        :notice="providerNotice"
        :notice-tone="providerNoticeTone"
        :retryable="providerRetryable"
        @select="handleProviderSelect"
        @retry="handleProviderRetry"
      />
      <ChatMessageList :messages="messages" :loading="loading" />
      <ChatComposer
        v-model="input"
        :loading="loading"
        :can-send="canSend"
        :disabled-reason="sendDisabledReason"
        @send="send"
      />
    </section>

    <CapabilityCards :items="CAPABILITY_CARDS" />
  </div>
</template>

<style lang="scss" scoped>
.chat-ai_container {
  width: 100%;
  height: var(--zai-chat-panel-height);
  display: flex;
  flex-direction: column;
  gap: var(--zai-space-28);
  padding: var(--zai-space-24);
  background: var(--zai-chat-canvas-gradient);
  overflow: hidden;
}

.chat-card {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: var(--zai-radius-card);
  backdrop-filter: blur(var(--zai-blur-card));
  background: var(--zai-color-surface-glass);
  border: var(--zai-border-width-hairline) solid var(--zai-color-border-soft);
  box-shadow: var(--zai-shadow-card);
}

@media (max-width: 1024px) {
  .chat-ai_container {
    padding: var(--zai-space-16);
    gap: var(--zai-space-18);
  }
}

@media (max-width: 640px) {
  .chat-ai_container {
    height: var(--zai-chat-mobile-fallback-height);
    min-height: var(--zai-chat-mobile-min-height);
    padding: 0;
    gap: 0;
    overflow: hidden;
  }

  .chat-card {
    height: 100%;
    border-radius: 0;
    border-left: none;
    border-right: none;
  }
}

@media (max-height: 520px) {
  .chat-ai_container {
    height: var(--zai-chat-short-fallback-height);
    min-height: 0;
    padding: var(--zai-space-8);
    gap: var(--zai-space-8);
    overflow: hidden;
  }

  .chat-card {
    height: 100%;
  }
}
</style>
