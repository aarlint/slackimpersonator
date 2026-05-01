import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import './styles.css'

import Dashboard from './pages/Dashboard.vue'
import Conversations from './pages/Conversations.vue'
import Personas from './pages/Personas.vue'
import Activity from './pages/Activity.vue'
import Audit from './pages/Audit.vue'
import Tools from './pages/Tools.vue'
import Settings from './pages/Settings.vue'
import Experiments from './pages/Experiments.vue'
import You from './pages/You.vue'
import Pending from './pages/Pending.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/dashboard' },
    { path: '/dashboard', component: Dashboard, name: 'dashboard' },
    { path: '/conversations', component: Conversations, name: 'conversations' },
    { path: '/personas', component: Personas, name: 'personas' },
    { path: '/activity', component: Activity, name: 'activity' },
    { path: '/audit', component: Audit, name: 'audit' },
    { path: '/tools', component: Tools, name: 'tools' },
    { path: '/settings', component: Settings, name: 'settings' },
    { path: '/experiments', component: Experiments, name: 'experiments' },
    { path: '/you', component: You, name: 'you' },
    { path: '/pending', component: Pending, name: 'pending' },
    { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
  ],
})

createApp(App).use(createPinia()).use(router).mount('#app')
