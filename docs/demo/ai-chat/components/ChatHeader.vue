<script setup lang="ts">
import type { Provider } from "../../api/provider"

defineProps<{
  providers: readonly Provider[]
  activeProviderId: string
  disabled: boolean
  busy?: boolean
  notice?: string
  noticeTone?: "info" | "error"
  retryable?: boolean
}>()

const emit = defineEmits<{
  select: [id: string]
  retry: []
}>()
</script>

<template>
  <header class="chat-header">
    <div class="chat-header__row">
      <span class="dot" aria-hidden="true"></span>
      <span class="chat-title">AI 智能问答</span>

      <div class="model-switch" role="group" aria-label="切换回答模型" :aria-busy="busy || undefined">
        <button
          v-for="p in providers"
          :key="p.id"
          type="button"
          :class="['model-opt', { active: activeProviderId === p.id, off: !p.available }]"
          :aria-pressed="activeProviderId === p.id"
          :disabled="disabled || !p.available"
          :title="p.available ? `${p.label} ${p.badge}（${p.model}）` : `${p.label} 不可用：${p.reason || '服务端未启用'}`"
          @click="emit('select', p.id)"
        >
          <span class="model-opt__label">{{ p.label }}</span>
          <span class="opt-extra">{{ p.badge }}</span>
        </button>
      </div>
    </div>

    <p
      v-if="notice"
      class="provider-status"
      :class="{ 'provider-status--error': noticeTone === 'error' }"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span class="provider-status__text">{{ notice }}</span>
      <button
        v-if="retryable && !busy"
        class="provider-retry"
        type="button"
        :disabled="disabled"
        @click="emit('retry')"
      >
        重试
      </button>
    </p>
  </header>
</template>

<style lang="scss" scoped>
.chat-header {
  display: flex;
  flex-direction: column;
  gap: var(--zai-space-6);
  padding: var(--zai-space-14) var(--zai-space-18);
  border-bottom: var(--zai-border-width-hairline) solid var(--zai-color-border-divider);
  font-weight: var(--zai-font-weight-semibold);
}

.chat-header__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--zai-space-10);
  min-width: 0;
}

.chat-title {
  flex: 0 0 auto;
  white-space: nowrap;
}

.dot {
  width: var(--zai-chat-status-dot-size);
  height: var(--zai-chat-status-dot-size);
  border-radius: 50%;
  background: var(--zai-gradient-brand);
  flex-shrink: 0;
}

.model-switch {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--zai-space-2);
  min-width: 0;
  max-width: 100%;
  padding: var(--zai-space-2);
  border-radius: var(--zai-radius-pill);
  background: var(--zai-color-surface-switch);
  border: var(--zai-border-width-hairline) solid var(--zai-color-border-switch);
}

.model-opt {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  padding: var(--zai-space-4) var(--zai-space-10);
  border: none;
  border-radius: var(--zai-radius-pill);
  background: transparent;
  color: var(--zai-color-text-muted);
  font-size: var(--zai-font-size-xs);
  font-weight: var(--zai-font-weight-medium);
  white-space: nowrap;
  overflow: hidden;
  cursor: pointer;
  transition:
    color var(--zai-motion-fast),
    background var(--zai-motion-fast),
    box-shadow var(--zai-motion-fast);

  .model-opt__label,
  .opt-extra {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .model-opt__label {
    flex: 1 1 auto;
  }

  .opt-extra {
    flex: 0 0 auto;
    max-width: 45%;
    margin-left: var(--zai-space-4);
  }

  &:hover:not(:disabled):not(.active) {
    color: var(--zai-color-accent);
  }

  &:focus-visible {
    outline: var(--zai-focus-outline-width) solid var(--zai-color-link);
    outline-offset: var(--zai-space-2);
  }

  &.active {
    background: var(--zai-color-surface-white);
    color: var(--zai-color-accent-strong);
    font-weight: var(--zai-font-weight-semibold);
    box-shadow: var(--zai-shadow-option-active);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: var(--zai-opacity-disabled);
  }

  &.off {
    text-decoration: line-through;
  }
}

.provider-status {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: var(--zai-space-8);
  margin: 0;
  color: var(--zai-color-text-meta);
  font-size: var(--zai-font-size-xs);
  font-weight: var(--zai-font-weight-medium);
  line-height: var(--zai-line-height-base);
  text-align: right;
}

.provider-status--error {
  color: var(--zai-color-text-error);
}

.provider-status__text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.provider-retry {
  flex: 0 0 auto;
  padding: var(--zai-space-2) var(--zai-space-8);
  border: var(--zai-border-width-hairline) solid currentColor;
  border-radius: var(--zai-radius-pill);
  background: transparent;
  color: var(--zai-color-link);
  font-size: var(--zai-font-size-xs);
  font-weight: var(--zai-font-weight-medium);
  line-height: var(--zai-line-height-base);
  cursor: pointer;
  transition:
    color var(--zai-motion-fast),
    background var(--zai-motion-fast);

  &:hover:not(:disabled) {
    background: var(--zai-color-surface-white);
  }

  &:focus-visible {
    outline: var(--zai-focus-outline-width) solid var(--zai-color-link);
    outline-offset: var(--zai-space-2);
  }

  &:disabled {
    color: var(--zai-color-text-disabled);
    cursor: not-allowed;
  }
}

@media (max-width: 640px) {
  .chat-header {
    padding: var(--zai-space-10) var(--zai-space-14);
    font-size: var(--zai-font-size-sm);
  }

  .model-opt {
    padding: var(--zai-space-4) var(--zai-space-8);

    .opt-extra {
      display: none;
    }
  }

  .provider-status {
    justify-content: flex-start;
    text-align: left;
  }
}

@media (prefers-reduced-motion: reduce) {
  .model-opt,
  .provider-retry {
    transition: none;
  }
}
</style>
