<script setup>
import Icon from './Icon.vue'
import { channelKind, avatarLetters, avatarColor } from '../store/utils'
const props = defineProps({ id: String, name: String, size: { type: Number, default: 22 } })
</script>

<template>
  <span class="avatar" :style="{ background: avatarColor(name), width: size + 'px', height: size + 'px', fontSize: (size * 0.42) + 'px' }">
    <Icon v-if="channelKind(id) === 'channel'" name="hash" :size="size * 0.5" />
    <Icon v-else-if="channelKind(id) === 'group'" name="users" :size="size * 0.5" />
    <span v-else>{{ avatarLetters(name) }}</span>
  </span>
</template>
