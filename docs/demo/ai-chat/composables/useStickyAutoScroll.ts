import { nextTick, onBeforeUnmount, onMounted, type Ref } from "vue"
import { AUTO_SCROLL_THRESHOLD } from "../constants/chat"

/** 流式输出时跟随到底部；用户向上翻历史后不再强行拉回底部。 */
export function useStickyAutoScroll(containerRef: Ref<HTMLElement | undefined>) {
  let stickToBottom = true
  let frameId = 0

  function cancelScheduledScroll(): void {
    if (!frameId) return
    cancelAnimationFrame(frameId)
    frameId = 0
  }

  function onScroll(): void {
    const el = containerRef.value
    if (!el) return
    stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < AUTO_SCROLL_THRESHOLD
  }

  function scheduleScroll(): void {
    const apply = () => {
      const el = containerRef.value
      if (!el || !stickToBottom) return
      // 流式输出期间不要用 smooth，连续调用会互相打断、抖动。
      el.scrollTop = el.scrollHeight
    }

    // 布局变化后先立即同步一次，降低流式高度增长期间的可视延迟。
    apply()

    void nextTick(() => {
      apply()
      if (typeof requestAnimationFrame !== "function") return
      cancelScheduledScroll()
      frameId = requestAnimationFrame(() => {
        frameId = 0
        // 再校正一次，覆盖同帧内 Markdown 渲染或元数据插入造成的高度变化。
        apply()
      })
    })
  }

  function scrollToBottom(force = false): void {
    if (force) stickToBottom = true
    if (!stickToBottom) return
    scheduleScroll()
  }

  function stickAndScroll(): void {
    stickToBottom = true
    scrollToBottom(true)
  }

  onMounted(() => {
    containerRef.value?.addEventListener("scroll", onScroll, { passive: true })
  })

  onBeforeUnmount(() => {
    cancelScheduledScroll()
    containerRef.value?.removeEventListener("scroll", onScroll)
  })

  return { scrollToBottom, stickAndScroll }
}
