import { createApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import '@/styles/index.css'
import './demo.css'
import Demo from './Demo.vue'

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
})

createApp(Demo).use(router).mount('#app')
