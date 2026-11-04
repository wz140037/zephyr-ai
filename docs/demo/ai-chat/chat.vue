<script lang="ts" setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from "vue"
import MarkdownIt from "markdown-it"
import { chatAIStream, fetchProviders } from "./chat"
import type { ChatTiming, ChatUsage } from "./chat"
import { fallbackProviders, PROVIDER_STORAGE, type Provider } from "../api/config"

// 渲染 AI 回答的 Markdown。html:false 不解析原始 HTML，天然防 XSS
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
// 只放行安全协议，挡掉 javascript: 之类
md.validateLink = (url: string) => /^(https?:|mailto:|#|\/)/i.test(url)

function renderMd(text: string) {
  return md.render(text || "")
}

// 访客不再需要填 key：请求走同源 /api/chat，由服务端转本机模型
const input = ref("")
const loading = ref(false)

const chatRef = ref<HTMLElement>()
const rootRef = ref<HTMLElement>()

// 移动端把聊天区锁成「一屏高」，让输入框永远在底部可见。
// VitePress 的 Nav / LocalNav 高度各机型不一致，纯 CSS 算不准，这里按实际位置量一次。
const MOBILE_MAX = 640
const fillHeight = ref(0)

function measureHeight() {
  if (typeof window === "undefined") return
  const el = rootRef.value
  if (!el || window.innerWidth > MOBILE_MAX) {
    fillHeight.value = 0
    return
  }
  // visualViewport 会随软键盘收缩，用它算高度，键盘弹出时输入框自然贴着键盘上沿。
  // 留 8px 余量，避免把页面撑出滚动条。
  const vh = window.visualViewport?.height ?? window.innerHeight
  const top = el.getBoundingClientRect().top
  fillHeight.value = Math.max(320, Math.round(vh - top - 8))
}

// 用户往上翻历史时，别被新消息强行拉回底部
let stickToBottom = true

function onChatScroll() {
  const el = chatRef.value
  if (!el) return
  stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
}

onMounted(() => {
  measureHeight()
  loadProviders()
  window.addEventListener("resize", measureHeight)
  window.addEventListener("orientationchange", measureHeight)
  window.visualViewport?.addEventListener("resize", measureHeight)
  chatRef.value?.addEventListener("scroll", onChatScroll, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener("resize", measureHeight)
  window.removeEventListener("orientationchange", measureHeight)
  window.visualViewport?.removeEventListener("resize", measureHeight)
  chatRef.value?.removeEventListener("scroll", onChatScroll)
})

interface Msg {
  role: "ai" | "user"
  content: string
  /** 这一轮由哪个模型回答，切模型后回看对话能分清 */
  model?: string
  /** 这一轮的服务端耗时信息，仅用于展示，不进上下文 */
  timing?: ChatTiming
  usage?: ChatUsage
}

// 模型切换：来源由服务端 /api/providers 下发，前端只负责记住上次的选择。
// 构建时 VitePress 会做 SSR，服务端没有 localStorage，必须判存在
function readStoredProvider(): string {
  if (typeof localStorage === "undefined") return ""
  return localStorage.getItem(PROVIDER_STORAGE) || ""
}

const providerOptions = ref<Provider[]>([...fallbackProviders])
const provider = ref<string>(readStoredProvider() || fallbackProviders[0].id)

function pickAvailable(list: Provider[], want: string): string {
  const hit = list.find((p) => p.id === want && p.available)
  if (hit) return hit.id
  const first = list.find((p) => p.available)
  return first ? first.id : list[0]?.id ?? "local"
}

// 服务端说了算：不可用的来源照样展示，但置灰并给出原因
async function loadProviders() {
  const payload = await fetchProviders()
  if (!payload) {
    // 服务端没回应就保持兜底列表，聊天本身仍会报错，不会静默
    provider.value = pickAvailable(providerOptions.value, provider.value)
    return
  }
  providerOptions.value = payload.providers.length ? payload.providers : [...fallbackProviders]
  provider.value = pickAvailable(providerOptions.value, provider.value || payload.default)
}

const currentProvider = computed(
  () => providerOptions.value.find((p) => p.id === provider.value) ?? providerOptions.value[0]
)

function setProvider(id: string) {
  if (loading.value || id === provider.value) return
  const hit = providerOptions.value.find((p) => p.id === id)
  if (hit && !hit.available) return
  provider.value = id
  if (typeof localStorage !== "undefined") localStorage.setItem(PROVIDER_STORAGE, id)
}

const messages = ref<Msg[]>([
  {
    role: "ai",
    content: "你好，我是 Zephyr AI 助手。右上角可以在本地模型和官方 API 之间切换，有什么可以帮你？"
  }
])

// 传给 API 的多轮历史。UI 里的欢迎语是装饰，不进上下文。
// 只保留最近若干条，避免长对话把 token 顶爆。
const MAX_HISTORY = 20
const history = ref<{ role: "user" | "assistant"; content: string }[]>([])

const disabled = computed(() => {
  return !input.value.trim() || loading.value
})

function scrollBottom(force = false) {
  if (!force && !stickToBottom) return
  nextTick(() => {
    const el = chatRef.value
    if (!el) return
    // 流式输出期间不要用 smooth，连续调用会互相打断、抖动
    el.scrollTop = el.scrollHeight
  })
}

async function send() {
  if (!input.value.trim() || loading.value) return

  // 主动发消息时强制回到底部，并重新跟随
  stickToBottom = true
  scrollBottom(true)
  const question = input.value

  messages.value.push({
    role: "user",
    content: question
  })

  input.value = ""

  // 这一轮用哪个模型，先固定下来（请求进行中切换按钮是禁用的）
  const current = currentProvider.value

  // 记录 AI 消息位置
  const aiIndex = messages.value.length

  messages.value.push({
    role: "ai",
    content: "",
    model: current?.model ?? ""
  })

  // 进上下文：这一轮的提问
  history.value.push({ role: "user", content: question })

  loading.value = true

  chatAIStream(
    provider.value,
    {
      messages: [...history.value]
    },
    {
      onMessage(text) {
        messages.value[aiIndex].content += text
        scrollBottom()
      },
      onEnd(meta) {
        loading.value = false
        messages.value[aiIndex].timing = meta.timing
        messages.value[aiIndex].usage = meta.usage
        // 以服务端回执为准：它才知道最终用的是哪个模型
        if (meta.model) messages.value[aiIndex].model = meta.model

        // 这一轮答完了，把完整回答并进上下文
        const answer = messages.value[aiIndex].content
        if (!answer.trim()) return

        history.value.push({ role: "assistant", content: answer })

        if (history.value.length > MAX_HISTORY) {
          history.value.splice(0, history.value.length - MAX_HISTORY)
        }
        // 截断后保证第一条不是 assistant，符合对话时序
        if (history.value[0]?.role === "assistant") history.value.shift()
      },
      onError(err) {
        console.error("[ai-chat]", err)
        const detail = err instanceof Error ? err.message : String(err)
        messages.value[aiIndex].content = `AI 响应失败：${detail}`
        // 这轮没答上来，把刚压入的提问撤回，别让下一轮带上一个没人回答的问题
        if (history.value[history.value.length - 1]?.role === "user") history.value.pop()
        loading.value = false
      }
    }
  )
}

</script>

<template>
  <div class="chat-ai_container" ref="rootRef" :style="fillHeight ? { height: fillHeight + 'px' } : undefined">

    <!-- Chat -->
    <div class="chat-card">

      <div class="chat-header">
        <div class="dot"></div>
        AI 智能问答

        <!-- 模型切换：本地 llama.cpp ↔ DeepSeek 官方 API -->
        <div class="model-switch" role="group" aria-label="切换回答模型">
          <button
            v-for="p in providerOptions"
            :key="p.id"
            type="button"
            :class="['model-opt', { active: provider === p.id, off: !p.available }]"
            :aria-pressed="provider === p.id"
            :disabled="loading || !p.available"
            :title="p.available ? `${p.label} ${p.badge}（${p.model}）` : `${p.label} 不可用：${p.reason || '服务端未启用'}`"
            @click="setProvider(p.id)"
          >
            {{ p.label }}<span class="opt-extra">{{ p.badge }}</span>
          </button>
        </div>
      </div>

      <div class="chat-window" ref="chatRef">

        <div v-for="(msg, index) in messages" :key="index" :class="['msg', msg.role]">
          <div v-if="msg.role === 'ai'" class="md" v-html="renderMd(msg.content)"></div>
          <template v-else>{{ msg.content }}</template>

          <!-- 服务端回传的耗时，顺带证明是实时流式输出而不是缓存 -->
          <div v-if="msg.role === 'ai' && msg.model && msg.timing" class="msg-meta">
            <span class="meta-model">{{ msg.model }}</span>
            <span v-if="msg.timing.first_token_ms != null">首字 {{ msg.timing.first_token_ms }}ms</span>
            <span v-if="msg.timing.total_ms != null">耗时 {{ (msg.timing.total_ms / 1000).toFixed(1) }}s</span>
            <span v-if="msg.usage?.total_tokens != null">{{ msg.usage.total_tokens }} tokens</span>
          </div>
        </div>

        <!-- typing -->
        <div v-if="loading" class="msg ai typing">
          <span></span>
          <span></span>
          <span></span>
        </div>

      </div>

      <div class="chat-input">

        <input :disabled="loading" v-model="input" placeholder="输入你的问题..." @keydown.enter="send" />

        <button class="send-btn" @click="send" :disabled="disabled || loading">
          <span v-if="!loading">发送</span>
          <span v-else>思考中...</span>
        </button>

      </div>

    </div>

    <!-- capabilities -->
    <div class="caps">

      <div class="cap">
        <h3>本地模型推理</h3>
        <p>Qwen3-4B 跑在本机 llama.cpp 上，量化权重，对话内容不出内网。</p>
      </div>

      <div class="cap">
        <h3>流式响应</h3>
        <p>SSE 逐字返回，首字延迟秒级；多轮上下文由前端维护，服务端无状态。</p>
      </div>

      <div class="cap">
        <h3>密钥不落前端</h3>
        <p>统一走服务端 /api/chat，官方 API 的密钥由服务端配置注入，浏览器只认识 provider 名字。</p>
      </div>

    </div>

  </div>
</template>

<style lang="scss" scoped>
.chat-ai_container {
  width: 100%;
  height: 85vh;
  display: flex;
  flex-direction: column;
  gap: 28px;
  padding: 24px;
  background:
    radial-gradient(circle at 20% 10%, rgba(111, 181, 255, 0.15), transparent 40%),
    radial-gradient(circle at 80% 0%, rgba(139, 107, 255, 0.15), transparent 40%);
  overflow: hidden;
}

/* chat card */

.chat-card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  backdrop-filter: blur(6px);
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid rgba(230, 235, 255, 0.9);
  box-shadow:
    0 10px 30px rgba(0, 0, 0, 0.06);
}

.chat-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 18px;
  border-bottom: 1px solid #eee;
  font-weight: 600;
}

/* 右上角模型切换：分段控件，当前生效的那项高亮 */
.model-switch {
  margin-left: auto;
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: #eef2fb;
  border: 1px solid rgba(226, 232, 248, 0.9);
}

.model-opt {
  padding: 4px 10px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: #7b8496;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color .2s, background .2s, box-shadow .2s;

  /* 模板里的空格会被 Vue 压缩掉，靠 margin 撑开 */
  .opt-extra {
    margin-left: 4px;
  }

  &:hover:not(:disabled):not(.active) {
    color: #4f7fd6;
  }

  &.active {
    background: #fff;
    color: #3b6fd4;
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(63, 108, 210, 0.18);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: .55;
  }

  /* 服务端标为不可用（如官方通道没配密钥） */
  &.off {
    text-decoration: line-through;
  }
}

.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: linear-gradient(135deg, #6fb5ff, #8b6bff);
}

/* 服务端耗时回执 */
.msg-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 6px;
  color: #9aa3b2;
  font-size: 12px;
}

.meta-model {
  color: #6d7ba8;
  font-weight: 500;
}

/* chat window */
.chat-window {
  flex: 1;
  padding: 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.msg {
  max-width: 65%;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.5;

  &.ai {
    background: #f5f7ff;
    border: 1px solid #e6ebff;
    align-self: flex-start;
  }

  &.user {
    align-self: flex-end;
    background: linear-gradient(135deg, #6fb5ff, #8b6bff);
    color: white;
    box-shadow:
      0 4px 12px rgba(111, 181, 255, 0.35);
  }
}

/* AI 回答的 Markdown 内容（v-html 渲染，需 :deep 穿透 scoped） */
.md {
  min-width: 0;
  word-break: break-word;

  :deep(> :first-child) {
    margin-top: 0;
  }

  :deep(> :last-child) {
    margin-bottom: 0;
  }

  :deep(p) {
    margin: 0 0 8px;
  }

  :deep(h1),
  :deep(h2),
  :deep(h3),
  :deep(h4),
  :deep(h5),
  :deep(h6) {
    font-size: 15px;
    font-weight: 600;
    margin: 14px 0 6px;
  }

  :deep(ul),
  :deep(ol) {
    margin: 6px 0;
    padding-left: 22px;
  }

  :deep(li) {
    margin: 3px 0;
  }

  :deep(li > p) {
    margin: 0;
  }

  :deep(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    padding: 1px 5px;
    border-radius: 4px;
    background: rgba(139, 107, 255, 0.1);
    color: #5a4bd6;
  }

  :deep(pre) {
    margin: 10px 0;
    padding: 12px 14px;
    border-radius: 8px;
    background: #1e1f2b;
    overflow-x: auto;

    code {
      background: none;
      color: #e6e6f0;
      padding: 0;
      font-size: 13px;
      line-height: 1.6;
    }
  }

  :deep(a) {
    color: #4f8ef7;
    text-decoration: underline;
    word-break: break-all;
  }

  :deep(blockquote) {
    margin: 8px 0;
    padding: 2px 0 2px 12px;
    border-left: 3px solid #dfe3f0;
    color: #5f6575;
  }

  :deep(table) {
    display: block;
    width: 100%;
    margin: 10px 0;
    border-collapse: collapse;
    font-size: 13px;
    overflow-x: auto;
  }

  :deep(th),
  :deep(td) {
    padding: 6px 10px;
    border: 1px solid #e6ebff;
    text-align: left;
    white-space: nowrap;
  }

  :deep(th) {
    background: #f5f7ff;
    font-weight: 600;
  }

  :deep(hr) {
    margin: 12px 0;
    border: none;
    border-top: 1px solid #e6ebff;
  }

  :deep(img) {
    max-width: 100%;
    border-radius: 6px;
  }
}

/* typing */
.typing {
  display: flex;
  gap: 6px;
  padding: 10px 14px;

  span {
    width: 6px;
    height: 6px;
    background: #8a94a6;
    border-radius: 50%;
    animation: blink 1.4s infinite;
  }

  span:nth-child(2) {
    animation-delay: .2s;
  }

  span:nth-child(3) {
    animation-delay: .4s;
  }
}

@keyframes blink {
  0% {
    opacity: .2
  }

  50% {
    opacity: 1
  }

  100% {
    opacity: .2
  }

}

/* input */

.chat-input {
  display: flex;
  gap: 12px;
  padding: 14px;
  border-top: 1px solid #eee;

  input {
    flex: 1;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid #ddd;
    transition: all .2s;

    &:focus {
      outline: none;
      border-color: #6fb5ff;
      box-shadow:
        0 0 0 3px rgba(111, 181, 255, 0.2);
    }
  }

}

.send-btn {
  width: 120px;
  border-radius: 8px;
  border: none;
  background: linear-gradient(135deg, #6fb5ff, #8b6bff);
  color: white;
  cursor: pointer;
  font-weight: 500;
  transition: all .2s;
  display: flex;
  align-items: center;
  justify-content: center;
}

.send-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow:
    0 6px 16px rgba(111, 181, 255, 0.35);
}

.send-btn:disabled {
  background: #e4e7ef;
  color: #9aa3b2;
  cursor: not-allowed;
  box-shadow: none;
}

/* capability */
.caps {
  display: grid;
  /* 自适应列数：宽屏 3 列，平板 2 列，手机 1 列，不需要媒体查询也不会挤爆 */
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 18px;
}

/* 单卡片 */

.cap {
  position: relative;
  padding: 22px;
  border-radius: 14px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.65);
  border: 1px solid rgba(230, 235, 255, 0.9);
  backdrop-filter: blur(10px);
  transition: all .35s ease;
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.04);
}

/* 顶部渐变光 */
.cap::before {
  content: "";
  position: absolute;
  inset: 0;
  background:
    linear-gradient(120deg,
      rgba(111, 181, 255, 0.15),
      rgba(139, 107, 255, 0.15));
  opacity: 0;
  transition: opacity .35s;
}

/* hover效果 */
.cap:hover {
  transform: translateY(-6px);
  box-shadow:
    0 16px 40px rgba(0, 0, 0, 0.08);
}

.cap:hover::before {
  opacity: 1;
}

/* 标题 */
.cap h3 {
  font-size: 17px;
  font-weight: 600;
  margin-bottom: 8px;
  background: linear-gradient(90deg,
      #6fb5ff,
      #8b6bff);
  -webkit-background-clip: text;
  color: transparent;

}

/* 描述 */
.cap p {
  font-size: 13px;
  line-height: 1.6;
  color: #5f6575;
}

/* subtle装饰线 */
.cap::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 2px;
  background: linear-gradient(90deg,
      transparent,
      #6fb5ff,
      #8b6bff,
      transparent);
  opacity: .6;
}
/* ============ 响应式 ============ */

@media (max-width: 1024px) {
  .chat-ai_container {
    padding: 16px;
    gap: 18px;
  }

  .msg {
    max-width: 78%;
  }
}

/* 手机：竖屏主流宽度 320 ~ 430px */
@media (max-width: 640px) {
  .chat-ai_container {
    /* JS 会写入精确高度；这行是 JS 未生效时的兜底（Nav 48 + LocalNav 48） */
    height: calc(100dvh - 96px);
    min-height: 320px;
    padding: 0;
    gap: 0;
    overflow: hidden;
  }

  /* 卡片撑满一屏 → 输入框天然贴底，内容再多也不会把它挤出屏幕 */
  .chat-card {
    height: 100%;
    border-radius: 0;
    border-left: none;
    border-right: none;
  }

  /* 手机上专注聊天，能力卡片不再占位（整页已不可滚动） */
  .caps {
    display: none;
  }

  .chat-header {
    padding: 10px 14px;
    font-size: 13px;
  }

  /* 窄屏只留主标签，别把标题挤掉 */
  .model-opt {
    padding: 4px 8px;

    .opt-extra {
      display: none;
    }
  }

  .chat-window {
    padding: 12px;
    gap: 10px;
    -webkit-overflow-scrolling: touch;
  }

  .msg {
    max-width: 88%;
    padding: 9px 12px;
    font-size: 14px;
  }

  .chat-input {
    gap: 8px;
    padding: 10px;
    padding-bottom: max(10px, env(safe-area-inset-bottom));

    input {
      /* 关键：flex 子项默认 min-width:auto，会把容器撑破 */
      min-width: 0;
      /* iOS 上小于 16px 会触发输入框自动缩放 */
      font-size: 16px;
      padding: 9px 12px;
    }
  }

  .send-btn {
    flex: 0 0 auto;
    width: auto;
    min-width: 68px;
    padding: 0 14px;
    font-size: 14px;
  }

  .caps {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .cap {
    padding: 16px;
  }

  .cap h3 {
    font-size: 15px;
    margin-bottom: 6px;
  }

  .cap p {
    font-size: 13px;
  }
}

/* 超窄屏：iPhone SE / 小屏安卓 */
@media (max-width: 380px) {
  .msg {
    max-width: 92%;
  }

  .send-btn {
    min-width: 60px;
    padding: 0 10px;
    font-size: 13px;
  }
}

/* 横屏手机：可视高度很矮，只留聊天区 */
/* 横屏手机：宽 844 会被当成桌面，但高度只有 390 左右，必须收紧 */
@media (max-height: 520px) and (orientation: landscape) {
  .chat-ai_container {
    height: 100dvh;
    padding: 8px;
    gap: 8px;
    overflow: hidden;
  }

  .chat-card {
    height: 100%;
  }

  .caps {
    display: none;
  }
}
</style>