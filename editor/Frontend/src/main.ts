import { createApp } from 'vue'
import App from './App.vue'
import PanelPage from './components/PanelPage.vue'
import './styles/index.css'
import './styles.css'

// Native docking opens one CEF tab per panel at #/Panel/<kind>; every other hash is the editor.
const panelRoute = window.location.hash.startsWith('#/Panel/')
createApp(panelRoute ? PanelPage : App).mount('#app')
