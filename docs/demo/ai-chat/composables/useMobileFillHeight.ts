import { computed, onBeforeUnmount, onMounted, ref, type CSSProperties, type Ref } from "vue"
import {
  MOBILE_CHAT_MAX_WIDTH,
  MOBILE_HEIGHT_MARGIN,
  SHORT_VIEWPORT_MAX_HEIGHT
} from "../constants/chat"

/**
 * 竖屏窄屏与所有矮视口都把聊天区锁成可视范围内的一屏高。
 * 使用 visualViewport 处理软键盘收缩与平移，容器底部不超出可视视口。
 */
export function useMobileFillHeight(rootRef: Ref<HTMLElement | undefined>) {
  const fillHeight = ref(0)
  let frameId = 0

  function measureHeight(): void {
    if (typeof window === "undefined") return
    const el = rootRef.value
    const viewport = window.visualViewport
    const viewportHeight = viewport?.height ?? window.innerHeight

    if (
      !el ||
      (window.innerWidth > MOBILE_CHAT_MAX_WIDTH && viewportHeight > SHORT_VIEWPORT_MAX_HEIGHT)
    ) {
      fillHeight.value = 0
      return
    }

    const viewportTop = viewport?.offsetTop ?? 0
    const top = Math.max(0, el.getBoundingClientRect().top - viewportTop)
    fillHeight.value = Math.max(0, Math.round(viewportHeight - top - MOBILE_HEIGHT_MARGIN))
  }

  function scheduleMeasure(): void {
    if (typeof window === "undefined") return
    if (frameId) window.cancelAnimationFrame(frameId)
    frameId = window.requestAnimationFrame(() => {
      frameId = 0
      measureHeight()
    })
  }

  const containerStyle = computed<CSSProperties | undefined>(() =>
    fillHeight.value > 0 ? { height: `${fillHeight.value}px` } : undefined
  )

  onMounted(() => {
    measureHeight()
    scheduleMeasure()
    window.addEventListener("resize", scheduleMeasure)
    window.addEventListener("orientationchange", scheduleMeasure)
    window.visualViewport?.addEventListener("resize", scheduleMeasure)
    window.visualViewport?.addEventListener("scroll", scheduleMeasure)
  })

  onBeforeUnmount(() => {
    if (frameId) window.cancelAnimationFrame(frameId)
    window.removeEventListener("resize", scheduleMeasure)
    window.removeEventListener("orientationchange", scheduleMeasure)
    window.visualViewport?.removeEventListener("resize", scheduleMeasure)
    window.visualViewport?.removeEventListener("scroll", scheduleMeasure)
  })

  return { fillHeight, containerStyle, measureHeight }
}
