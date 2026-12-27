<template>
  <FolderPickerDialog />
</template>

<script setup lang="ts">
// Mounted once at the app root; hosts the dialogs that any screen can open.
import { watch } from 'vue'
import { useRoute } from 'vue-router'
import { useFolderPicker } from '@/composables/useFolderPicker'
import FolderPickerDialog from './FolderPickerDialog.vue'

// "Précédent" leaves the screen the dialog was opened from.
const route = useRoute()
const picker = useFolderPicker()
watch(() => route.fullPath, picker.close)
</script>
