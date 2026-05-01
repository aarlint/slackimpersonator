<script setup>
const props = defineProps({ on: Boolean })
const emit = defineEmits(['update:on', 'change'])
function click() { emit('update:on', !props.on); emit('change', !props.on) }
</script>

<template>
  <span :class="['toggle', { on }]" @click="click" role="switch" :aria-checked="on" />
</template>
