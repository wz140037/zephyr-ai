<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue"
import { MARKDOWN_STREAM_RENDER_INTERVAL_MS } from "../constants/chat"
import { renderMarkdown } from "../utils/markdown"

const props = defineProps<{
  content: string
  streaming?: boolean
}>()

const renderedHtml = ref("")
let lastRenderedContent = ""
let hasRendered = false
let lastRenderAt = 0
let renderTimer: ReturnType<typeof setTimeout> | null = null

function clearTimer(): void {
  if (renderTimer === null) return
  clearTimeout(renderTimer)
  renderTimer = null
}

function renderNow(content = props.content): void {
  if (hasRendered && content === lastRenderedContent) return
  hasRendered = true
  lastRenderedContent = content
  lastRenderAt = Date.now()
  renderedHtml.value = renderMarkdown(content)
}

function scheduleStreamingRender(content: string): void {
  const elapsed = Date.now() - lastRenderAt
  if (!hasRendered || elapsed >= MARKDOWN_STREAM_RENDER_INTERVAL_MS) {
    clearTimer()
    renderNow(content)
    return
  }

  if (renderTimer !== null) return
  renderTimer = setTimeout(
    () => {
      renderTimer = null
      renderNow()
    },
    Math.max(0, MARKDOWN_STREAM_RENDER_INTERVAL_MS - elapsed)
  )
}

watch(
  () => [props.content, Boolean(props.streaming)] as const,
  ([content, streaming]) => {
    if (!streaming) {
      clearTimer()
      renderNow(content)
      return
    }
    scheduleStreamingRender(content)
  },
  { immediate: true }
)

onBeforeUnmount(clearTimer)
</script>

<template>
  <div class="md" v-html="renderedHtml"></div>
</template>

<style lang="scss" scoped>
.md {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;

  :deep(> :first-child) {
    margin-top: 0;
  }

  :deep(> :last-child) {
    margin-bottom: 0;
  }

  :deep(p) {
    margin: 0 0 var(--zai-space-8);
  }

  :deep(h1),
  :deep(h2),
  :deep(h3),
  :deep(h4),
  :deep(h5),
  :deep(h6) {
    font-size: var(--zai-font-size-md);
    font-weight: var(--zai-font-weight-semibold);
    margin: var(--zai-space-14) 0 var(--zai-space-6);
  }

  :deep(ul),
  :deep(ol) {
    margin: var(--zai-space-6) 0;
    padding-left: var(--zai-space-22);
  }

  :deep(li) {
    margin: var(--zai-space-3) 0;
  }

  :deep(li > p) {
    margin: 0;
  }

  :deep(code) {
    font-family: var(--zai-font-mono);
    font-size: var(--zai-font-size-sm);
    padding: var(--zai-space-1) var(--zai-space-5);
    border-radius: var(--zai-radius-xs);
    background: var(--zai-color-code-inline);
    color: var(--zai-color-code);
  }

  :deep(pre) {
    min-width: 0;
    max-width: 100%;
    margin: var(--zai-space-10) 0;
    padding: var(--zai-space-12) var(--zai-space-14);
    border-radius: var(--zai-radius-md);
    background: var(--zai-color-surface-code);
    overflow-x: auto;
    overflow-wrap: normal;
    word-break: normal;

    code {
      background: none;
      color: var(--zai-color-text-code);
      padding: 0;
      font-size: var(--zai-font-size-sm);
      line-height: var(--zai-line-height-relaxed);
    }
  }

  :deep(a) {
    color: var(--zai-color-link);
    text-decoration: underline;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  :deep(blockquote) {
    margin: var(--zai-space-8) 0;
    padding: var(--zai-space-2) 0 var(--zai-space-2) var(--zai-space-12);
    border-left: var(--zai-space-3) solid var(--zai-color-border-quote);
    color: var(--zai-color-text-body);
  }

  :deep(table) {
    display: block;
    min-width: 0;
    max-width: 100%;
    width: 100%;
    margin: var(--zai-space-10) 0;
    border-collapse: collapse;
    font-size: var(--zai-font-size-sm);
    overflow-x: auto;
    overflow-wrap: normal;
    word-break: normal;
  }

  :deep(th),
  :deep(td) {
    padding: var(--zai-space-6) var(--zai-space-10);
    border: var(--zai-border-width-hairline) solid var(--zai-color-border-ai);
    text-align: left;
    white-space: nowrap;
  }

  :deep(th) {
    background: var(--zai-color-surface-ai);
    font-weight: var(--zai-font-weight-semibold);
  }

  :deep(hr) {
    margin: var(--zai-space-12) 0;
    border: none;
    border-top: var(--zai-border-width-hairline) solid var(--zai-color-border-ai);
  }

  :deep(img) {
    max-width: 100%;
    border-radius: var(--zai-radius-sm);
  }
}
</style>
