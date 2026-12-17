<script setup lang="ts">
import type { CapabilityCard } from "../types/chat"

defineProps<{
  items: readonly CapabilityCard[]
}>()
</script>

<template>
  <section class="caps" aria-label="能力说明">
    <div v-for="item in items" :key="item.title" class="cap">
      <h3>{{ item.title }}</h3>
      <p>{{ item.description }}</p>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.caps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(var(--zai-chat-cap-min-width), 1fr));
  gap: var(--zai-space-18);
}

.cap {
  position: relative;
  padding: var(--zai-space-22);
  border-radius: var(--zai-radius-card);
  overflow: hidden;
  background: var(--zai-color-surface-card);
  border: var(--zai-border-width-hairline) solid var(--zai-color-border-soft);
  backdrop-filter: blur(var(--zai-blur-cap));
  transition: all var(--zai-motion-normal) ease;
  box-shadow: var(--zai-shadow-cap);
}

.cap::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--zai-gradient-brand-soft);
  opacity: 0;
  transition: opacity var(--zai-motion-normal);
}

.cap:hover {
  transform: translateY(var(--zai-hover-lift-cap));
  box-shadow: var(--zai-shadow-cap-hover);
}

.cap:hover::before {
  opacity: 1;
}

.cap h3 {
  font-size: var(--zai-font-size-lg);
  font-weight: var(--zai-font-weight-semibold);
  margin-bottom: var(--zai-space-8);
  background: var(--zai-gradient-brand-text);
  -webkit-background-clip: text;
  color: transparent;
}

.cap p {
  font-size: var(--zai-font-size-sm);
  line-height: var(--zai-line-height-relaxed);
  color: var(--zai-color-text-body);
}

.cap::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: var(--zai-chat-cap-line-width);
  background: var(--zai-gradient-cap-line);
  opacity: var(--zai-opacity-decorative);
}

@media (max-width: 640px) {
  .caps {
    display: none;
    grid-template-columns: 1fr;
    gap: var(--zai-space-10);
  }

  .cap {
    padding: var(--zai-space-16);
  }

  .cap h3 {
    font-size: var(--zai-font-size-md);
    margin-bottom: var(--zai-space-6);
  }

  .cap p {
    font-size: var(--zai-font-size-sm);
  }
}

@media (max-height: 520px) {
  .caps {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cap,
  .cap::before {
    transition: none;
  }

  .cap:hover {
    transform: none;
  }
}
</style>
