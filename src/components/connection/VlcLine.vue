<template>
  <div v-if="vlcCheck?.installed === false" class="connect-vlc" role="status">
    <TriangleAlert aria-hidden="true" />
    <p>VLC n'est pas installé. Vous pouvez vous connecter, mais ZkPlayer a besoin de VLC pour lire vos vidéos.</p>
    <div class="flex flex-wrap gap-2">
      <a class="ui-button" data-variant="secondary" data-size="md" :href="VLC_DOWNLOAD_URL" target="_blank" rel="noopener noreferrer">Télécharger VLC</a>
      <UiButton :loading="isCheckingVlc" @click="checkVlc">{{ isCheckingVlc ? 'Vérification…' : 'Vérifier à nouveau' }}</UiButton>
    </div>
  </div>
  <p v-else class="connect-vlc" data-ready role="status">
    <template v-if="vlcCheck"><Check aria-hidden="true" />VLC est prêt sur cet ordinateur</template>
  </p>
</template>

<script setup lang="ts">
import { Check, TriangleAlert } from 'lucide-vue-next'
import { VLC_DOWNLOAD_URL, checkVlc, isCheckingVlc, vlcCheck } from '@/components/shell/vlc-check'
import { UiButton } from '@/ui'
</script>
