<script setup lang="ts">
import { computed, useId } from "vue"

const props = defineProps<{
  modelValue: string
  loading: boolean
  canSend: boolean
  disabledReason?: string
}>()

const emit = defineEmits<{
  "update:modelValue": [value: string]
  send: []
}>()

const inputId = useId()
const noticeId = useId()
const model = computed({
  get: () => props.modelValue,
  set: (value: string) => emit("update:modelValue", value)
})

function submit(): void {
  if (props.canSend) emit("send")
}

function handleEnter(event: KeyboardEvent): void {
  if (event.isComposing) return
  event.preventDefault()
  submit()
}
</script>

<template>
  <div class="chat-composer">
    <p
      v-if="disabledReason"
      :id="noticeId"
      class="chat-input__notice"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ disabledReason }}
    </p>

    <form class="chat-input" @submit.prevent="submit">
      <label class="chat-input__label" :for="inputId">输入你的问题</label>
      <input
        :id="inputId"
        v-model="model"
        :disabled="loading"
        :aria-describedby="disabledReason ? noticeId : undefined"
        placeholder="输入你的问题..."
        autocomplete="off"
        @keydown.enter="handleEnter"
      />
      <button class="send-btn" type="submit" :disabled="!canSend">
        <span v-if="!loading">发送</span>
        <span v-else>思考中...</span>
      </button>
    </form>
  </div>
</template>

<style lang="scss" scoped>
.chat-composer {
  border-top: var(--zai-border-width-hairline) solid var(--zai-color-border-divider);
}

.chat-input {
  display: flex;
  gap: var(--zai-space-12);
  padding: var(--zai-space-14);
}

.chat-input__notice {
  margin: 0;
  padding: var(--zai-space-10) var(--zai-space-14) 0;
  color: var(--zai-color-text-error);
  font-size: var(--zai-font-size-xs);
  line-height: var(--zai-line-height-base);
  overflow-wrap: anywhere;
}

.chat-input__label {
  position: absolute;
  width: var(--zai-space-1);
  height: var(--zai-space-1);
  padding: 0;
  margin: calc(var(--zai-border-width-hairline) * -1);
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.chat-input input {
  flex: 1;
  padding: var(--zai-space-10) var(--zai-space-12);
  border-radius: var(--zai-radius-md);
  border: var(--zai-border-width-hairline) solid var(--zai-color-border-input);
  transition: all var(--zai-motion-fast);

  &:focus {
    outline: none;
    border-color: var(--zai-color-focus);
  }

  &:focus-visible {
    outline: none;
    border-color: var(--zai-color-focus);
    box-shadow: var(--zai-focus-ring);
  }
}

.send-btn {
  width: var(--zai-chat-send-width);
  border-radius: var(--zai-radius-md);
  border: none;
  background: var(--zai-gradient-brand);
  color: var(--zai-color-text-inverse);
  cursor: pointer;
  font-weight: var(--zai-font-weight-medium);
  transition: all var(--zai-motion-fast);
  display: flex;
  align-items: center;
  justify-content: center;
}

.send-btn:hover:not(:disabled) {
  transform: translateY(var(--zai-hover-lift-subtle));
  box-shadow: var(--zai-shadow-send-hover);
}

.send-btn:focus-visible {
  outline: var(--zai-focus-outline-width) solid var(--zai-color-link);
  outline-offset: var(--zai-space-2);
}

.send-btn:disabled {
  background: var(--zai-color-surface-disabled);
  color: var(--zai-color-text-disabled);
  cursor: not-allowed;
  box-shadow: none;
}

@media (max-width: 640px) {
  .chat-input {
    gap: var(--zai-space-8);
    padding: var(--zai-space-10);
    padding-bottom: max(var(--zai-space-10), env(safe-area-inset-bottom));

    input {
      min-width: 0;
      font-size: var(--zai-font-size-input-mobile);
      padding: var(--zai-space-9) var(--zai-space-12);
    }
  }

  .chat-input__notice {
    padding: var(--zai-space-10) var(--zai-space-10) 0;
  }

  .send-btn {
    flex: 0 0 auto;
    width: auto;
    min-width: var(--zai-chat-send-min-width-mobile);
    padding: 0 var(--zai-space-14);
    font-size: var(--zai-font-size-base);
  }
}

@media (max-width: 380px) {
  .send-btn {
    min-width: var(--zai-chat-send-min-width-narrow);
    padding: 0 var(--zai-space-10);
    font-size: var(--zai-font-size-sm);
  }
}

@media (max-height: 520px) {
  .chat-input {
    padding-bottom: max(var(--zai-space-10), env(safe-area-inset-bottom));

    input {
      font-size: var(--zai-font-size-input-mobile);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .chat-input input,
  .send-btn {
    transition: none;
  }

  .send-btn:hover:not(:disabled) {
    transform: none;
  }
}
</style>
