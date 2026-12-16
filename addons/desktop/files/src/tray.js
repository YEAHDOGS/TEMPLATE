// Starts the taskbar pop-up, which is its own small page (tray.html). The window it opens in is src/tauri/src/tray.rs.
import { mount } from 'svelte'
import './app.css'
import Tray from './Tray.svelte'

mount(Tray, { target: document.getElementById('app') })
