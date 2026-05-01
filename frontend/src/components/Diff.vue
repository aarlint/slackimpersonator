<script setup>
import { computed } from 'vue'
import { diffWords } from '../store/utils'
const props = defineProps({ original: String, edited: String })
const tokens = computed(() => props.edited ? diffWords(props.original, props.edited) : null)
</script>

<template>
  <span v-if="!tokens" :style="{ color: 'var(--fg)' }">{{ original }}</span>
  <span v-else style="line-height: 1.6">
    <template v-for="(t, i) in tokens" :key="i">
      <span v-if="t.t === 'eq'">{{ t.v }}</span>
      <span v-else-if="t.t === 'del'" class="diff-del">{{ t.v }}</span>
      <span v-else class="diff-add">{{ t.v }}</span>
    </template>
  </span>
</template>

<style>
.diff-del { background: oklch(0.70 0.16 18 / 0.18); color: oklch(0.85 0.12 18); text-decoration: line-through; text-decoration-color: oklch(0.70 0.16 18 / 0.5); border-radius: 2px; padding: 0 1px; }
.diff-add { background: oklch(0.78 0.16 145 / 0.18); color: oklch(0.92 0.12 145); border-radius: 2px; padding: 0 1px; }
</style>
