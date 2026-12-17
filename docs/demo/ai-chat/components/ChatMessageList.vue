<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useStickyAutoScroll } from "../composables/useStickyAutoScroll"
import type { ChatViewMessage } from "../types/chat"
import MarkdownContent from "./MarkdownContent.vue"

const props = defineProps<{
  messages: readonly ChatViewMessage[]
  loading: boolean
}>()

const windowRef = ref<HTMLElement>()
const contentRef = ref<HTMLElement>()
const { scrollToBottom, stickAndScroll } = useStickyAutoScroll(windowRef)
let resizeObserver: ResizeObserver | undefined

const lastMessageId = computed(() => props.messages[props.messages.length - 1]?.id)

function contentVersion(): string {
  return props.messages
    .map(
      (message) =>
        `${message.id}:${message.content.length}:${message.isError ? 1 : 0}:${message.model || ""}:${message.timing?.total_ms ?? ""}:${message.timing?.first_token_ms ?? ""}:${message.usage?.total_tokens ?? ""}`
    )
    .join("|")
}

watch(
  () => props.messages.length,
  (next, prev) => {
    if (next > prev) stickAndScroll()
    else scrollToBottom()
  },
  { flush: "post" }
)

watch(contentVersion, () => scrollToBottom(), { flush: "post" })

watch(
  () => props.loading,
  () => scrollToBottom(),
  { flush: "post" }
)

onMounted(() => {
  if (typeof ResizeObserver === "undefined" || !contentRef.value) return
  resizeObserver = new ResizeObserver(() => scrollToBottom())
  resizeObserver.observe(contentRef.value)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = undefined
})
</script>

<template>
  <div
    ref="windowRef"
    class="chat-window"
    role="log"
    aria-live="polite"
    aria-relevant="additions text"
    aria-label="对话记录"
  >
    <div ref="contentRef" class="chat-window__content">
      <div
        v-for="msg in messages"
        :key="msg.id"
        :class="['msg', msg.role, { 'msg--error': msg.role === 'ai' && msg.isError }]"
        :role="msg.role === 'ai' && msg.isError ? 'alert' : undefined"
      >
        <MarkdownContent
          v-if="msg.role === 'ai'"
          :content="msg.content"
          :streaming="loading && msg.id === lastMessageId"
        />
        <template v-else>{{ msg.content }}</template>

        <div v-if="msg.role === 'ai' && msg.model && msg.timing" class="msg-meta">
          <span class="meta-model">{{ msg.model }}</span>
          <span v-if="msg.timing.first_token_ms != null">首字 {{ msg.timing.first_token_ms }}ms</span>
          <span v-if="msg.timing.total_ms != null">耗时 {{ (msg.timing.total_ms / 1000).toFixed(1) }}s</span>
          <span v-if="msg.usage?.total_tokens != null">{{ msg.usage.total_tokens }} tokens</span>
        </div>
      </div>

      <div v-if="loading" class="msg ai typing" role="status" aria-label="AI 正在思考">
        <span aria-hidden="true"></span>
        <span aria-hidden="true"></span>
        <span aria-hidden="true"></span>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.chat-window {
  flex: 1;
  min-width: 0;
  min-height: 0;
  padding: var(--zai-space-18);
  overflow-x: hidden;
  overflow-y: auto;
}

.chat-window__content {
  display: flex;
  flex-direction: column;
  gap: var(--zai-space-12);
  min-width: 0;
}

.msg {
  min-width: 0;
  max-width: var(--zai-chat-message-max-width);
  padding: var(--zai-space-10) var(--zai-space-14);
  border-radius: var(--zai-radius-lg);
  font-size: var(--zai-font-size-base);
  line-height: var(--zai-line-height-base);
  overflow-wrap: anywhere;
  word-break: break-word;

  &.ai {
    background: var(--zai-color-surface-ai);
    border: var(--zai-border-width-hairline) solid var(--zai-color-border-ai);
    align-self: flex-start;
  }

  &.user {
    align-self: flex-end;
    background: var(--zai-gradient-brand);
    color: var(--zai-color-text-inverse);
    box-shadow: var(--zai-shadow-message);
  }

  &.msg--error {
    background: var(--zai-color-surface-error);
    border-color: var(--zai-color-border-error);
    color: var(--zai-color-text-error);
  }
}

.msg-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--zai-space-12);
  margin-top: var(--zai-space-6);
  color: var(--zai-color-text-meta);
  font-size: var(--zai-font-size-xs);
}

.meta-model {
  color: var(--zai-color-text-model);
  font-weight: var(--zai-font-weight-medium);
}

.typing {
  display: flex;
  gap: var(--zai-space-6);
  padding: var(--zai-space-10) var(--zai-space-14);

  span {
    width: var(--zai-chat-typing-dot-size);
    height: var(--zai-chat-typing-dot-size);
    background: var(--zai-color-text-typing);
    border-radius: 50%;
    animation: blink var(--zai-motion-typing) infinite;
  }

  span:nth-child(2) {
    animation-delay: var(--zai-motion-typing-delay);
  }

  span:nth-child(3) {
    animation-delay: calc(var(--zai-motion-typing-delay) * 2);
  }
}

@keyframes blink {
  0% {
    opacity: var(--zai-opacity-blink-min);
  }

  50% {
    opacity: 1;
  }

  100% {
    opacity: var(--zai-opacity-blink-min);
  }
}

@media (max-width: 1024px) {
  .msg {
    max-width: var(--zai-chat-message-max-width-tablet);
  }
}

@media (max-width: 640px) {
  .chat-window {
    padding: var(--zai-space-12);
    -webkit-overflow-scrolling: touch;
  }

  .chat-window__content {
    gap: var(--zai-space-10);
  }

  .msg {
    max-width: var(--zai-chat-message-max-width-mobile);
    padding: var(--zai-space-9) var(--zai-space-12);
    font-size: var(--zai-font-size-base);
  }
}

@media (max-width: 380px) {
  .msg {
    max-width: var(--zai-chat-message-max-width-narrow);
  }
}

@media (prefers-reduced-motion: reduce) {
  .typing span {
    animation: none;
    opacity: var(--zai-opacity-reduced-motion);
  }
}
</style>
