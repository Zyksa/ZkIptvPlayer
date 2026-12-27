import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@/styles/index.css'
import App from './App.vue'
import { createAppRouter } from './router'

// Pinia first: the router asks the session store whether a screen may be opened.
createApp(App).use(createPinia()).use(createAppRouter()).mount('#app')
