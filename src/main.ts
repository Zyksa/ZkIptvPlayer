import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@/styles/index.css'
import App from './App.vue'
import { getPlatform } from './platform'
import { createAppRouter } from './router'

document.documentElement.dataset.platform = getPlatform().mode

// Pinia first: the router asks the session store whether a screen may be opened.
createApp(App).use(createPinia()).use(createAppRouter()).mount('#app')
