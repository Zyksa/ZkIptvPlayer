<template>
  <span class="safe-image" :data-fit="fit">
    <!-- Always there until the picture is: a slow or missing one never leaves a hole. -->
    <span
      v-if="!isLoaded"
      class="safe-image-fallback"
      :data-tone="look.tone"
      :data-shape="fit === 'cover' ? look.shape : undefined"
      :style="{ '--letters': Math.max(2, initials.length) }"
      aria-hidden="true"
    >{{ initials }}</span>
    <img
      v-if="address && !hasFailed"
      ref="image"
      :key="address"
      :src="address"
      alt=""
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      referrerpolicy="no-referrer"
      draggable="false"
      :data-loaded="isLoaded ? '' : undefined"
      @load="onLoad"
      @error="fail"
    >
  </span>
</template>

<script setup lang="ts">
// Picture of a provider, or a poster drawn from the title. Fills its parent, which gives the size.
import './media.css'
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { initialsOf, lookOf } from './image-fallback'
import { hasFailedRecently, imageAddress, rememberFailure } from './image-source'

const props = withDefaults(defineProps<{
  src?: string
  /** Gives the initials and the colour. Never read out: write the title next to the picture. */
  title: string
  /** Displayed width in CSS pixels, to ask for a picture of the right size. */
  width: number
  /** cover: a poster. contain: a logo, never cropped. */
  fit?: 'cover' | 'contain'
  /** Only for the main picture of a page. */
  eager?: boolean
}>(), { fit: 'cover' })

const image = useTemplateRef('image')
const isLoaded = ref(false)
const hasFailed = ref(false)

const address = computed(() => imageAddress(props.src, props.width))
const initials = computed(() => initialsOf(props.title, props.fit === 'cover' ? 'poster' : 'logo'))
const look = computed(() => lookOf(props.title))

watch(address, (next) => {
  isLoaded.value = false
  hasFailed.value = next !== null && hasFailedRecently(next)
}, { immediate: true })

function onLoad(event: Event) {
  // Some providers answer with a transparent dot instead of an error.
  const { naturalWidth, naturalHeight } = event.target as HTMLImageElement
  if (naturalWidth === 1 && naturalHeight === 1) fail()
  else isLoaded.value = true
}

function fail() {
  hasFailed.value = true
  isLoaded.value = false
  if (address.value) rememberFailure(address.value)
}

onBeforeUnmount(() => {
  // A detached picture goes on downloading, and a slow provider only answers six at a time.
  if (image.value && !image.value.complete) image.value.removeAttribute('src')
})
</script>
