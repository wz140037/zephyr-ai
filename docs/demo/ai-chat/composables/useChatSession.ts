import { computed, onScopeDispose, ref, type Ref } from "vue"
import { streamChat, type ChatMeta } from "../../api/chat"
import type { Provider } from "../../api/provider"
import { CHAT_SYSTEM_PROMPT } from "../config/chat"
import {
  CHAT_ERROR_PREFIX,
  EMPTY_RESPONSE_REASON,
  WELCOME_MESSAGE
} from "../constants/chat"
import type { ChatViewMessage } from "../types/chat"
import {
  appendAssistantAnswer,
  prepareHistoryForRequest,
  removePendingQuestion,
  type ChatHistoryMessage
} from "../utils/chat-history"

interface UseChatSessionOptions {
  selectedProviderId: Readonly<Ref<string>>
  currentProvider: Readonly<Ref<Provider | undefined>>
  providerCatalogReady: Readonly<Ref<boolean>>
}

function createWelcomeMessage(): ChatViewMessage {
  return { id: 0, ...WELCOME_MESSAGE }
}

/** 对话页运行时状态：消息、待发送输入、流式加载、成功的上下文历史。 */
export function useChatSession({
  selectedProviderId,
  currentProvider,
  providerCatalogReady
}: UseChatSessionOptions) {
  const input = ref("")
  const loading = ref(false)
  const messages = ref<ChatViewMessage[]>([createWelcomeMessage()])
  const history: ChatHistoryMessage[] = []

  let nextMessageId = 1
  let activeRequestId = 0
  let activeController: AbortController | null = null

  const canSend = computed(
    () =>
      Boolean(input.value.trim()) &&
      !loading.value &&
      providerCatalogReady.value &&
      currentProvider.value?.available === true
  )

  function send(): void {
    if (!canSend.value) return

    const question = input.value
    const providerId = selectedProviderId.value
    const provider = currentProvider.value
    if (!provider?.available) return

    const requestId = ++activeRequestId
    activeController?.abort()
    const controller = new AbortController()
    activeController = controller

    input.value = ""
    messages.value.push({ id: nextMessageId++, role: "user", content: question })

    const aiIndex = messages.value.length
    messages.value.push({
      id: nextMessageId++,
      role: "ai",
      content: "",
      model: provider.model
    })

    history.push({ role: "user", content: question })
    const requestMessages = prepareHistoryForRequest(history)
    loading.value = true

    void streamChat(
      {
        providerId,
        messages: requestMessages,
        systemPrompt: CHAT_SYSTEM_PROMPT
      },
      {
        signal: controller.signal,
        onMessage(text) {
          if (requestId !== activeRequestId) return
          const target = messages.value[aiIndex]
          if (target) target.content += text
        },
        onEnd(meta: ChatMeta) {
          if (requestId !== activeRequestId) return

          loading.value = false
          const target = messages.value[aiIndex]
          if (!target) {
            removePendingQuestion(history)
            return
          }

          const accepted = appendAssistantAnswer(history, target.content)
          if (!accepted) {
            target.content = `${CHAT_ERROR_PREFIX}${EMPTY_RESPONSE_REASON}`
            target.isError = true
            target.timing = undefined
            target.usage = undefined
            return
          }

          target.timing = meta.timing
          target.usage = meta.usage
          // 以服务端回执为准：它才知道最终用的是哪个模型
          if (meta.model) target.model = meta.model
        },
        onError(err) {
          if (requestId !== activeRequestId) return

          console.error("[ai-chat]", err)
          const detail = err instanceof Error ? err.message : String(err)
          const target = messages.value[aiIndex]
          if (target) {
            target.content = `${CHAT_ERROR_PREFIX}${detail}`
            target.isError = true
            target.timing = undefined
            target.usage = undefined
          }
          removePendingQuestion(history)
          loading.value = false
        }
      }
    ).finally(() => {
      if (requestId === activeRequestId && activeController === controller) {
        activeController = null
      }
    })
  }

  onScopeDispose(() => {
    activeRequestId += 1
    activeController?.abort()
    activeController = null
  })

  return {
    input,
    loading,
    messages,
    canSend,
    send
  }
}
