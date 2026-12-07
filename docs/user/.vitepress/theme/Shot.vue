<script setup lang="ts">
// A screenshot from the demo instance (scripts/shots.mjs) in the page's language and colour scheme.
// Only the matching image is loaded: the address is set in the browser, once the colour scheme is
// known (the prerendered page would otherwise start loading the light one).
import { computed, onMounted, ref } from "vue";
import { useData, withBase } from "vitepress";
import sizes from "./shots.json";

const props = defineProps<{ name: string; alt: string; caption?: string }>();
const { lang, isDark } = useData();
const mounted = ref(false);
onMounted(() => (mounted.value = true));
const code = computed(() => (lang.value.startsWith("de") ? "de" : "en"));
const src = computed(() => withBase(`/shots/${props.name}-${code.value}-${isDark.value ? "dark" : "light"}.webp`));
const size = computed(() => (sizes as Record<string, { width: number; height: number }>)[`${props.name}-${code.value}`]);
</script>

<template>
  <figure class="shot">
    <a :href="mounted ? src : undefined" target="_blank" rel="noopener">
      <img :src="mounted ? src : undefined" :alt="alt" :width="size?.width" :height="size?.height" decoding="async" />
    </a>
    <figcaption v-if="caption">{{ caption }}</figcaption>
  </figure>
</template>
