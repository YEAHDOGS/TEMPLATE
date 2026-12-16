<script>
  // What the taskbar icon opens. It is a normal component: show anything here that is worth a glance.
  import { invoke } from '@tauri-apps/api/core';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
  import logo from './assets/dogs-logo-cropped.png';

  const MESSAGE = 'This is the template.';
  const ICON_SIZE = 14;
</script>

<main class="flex h-full flex-col items-center justify-center gap-3 border border-white/10 bg-app p-4 text-center text-white select-none">
  <img src={logo} alt="" class="pop-up h-12 w-auto" />
  <h1 class="pop-up max-w-full truncate text-base font-light">{MESSAGE}</h1>
  <button
    type="button"
    class="pop-up inline-flex h-8 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-medium text-neutral-200 transition-[color,border-color,transform] duration-150 hover:border-neon-red/40 hover:text-white active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon-red"
    onclick={() => invoke('open_main')}
  >
    Open
    <ArrowUpRight size={ICON_SIZE} aria-hidden="true" />
  </button>
</main>

<style>
  .pop-up {
    animation: pop-up 240ms cubic-bezier(0.2, 1.3, 0.4, 1) backwards;
  }
  .pop-up:nth-child(2) {
    animation-delay: 50ms;
  }
  .pop-up:nth-child(3) {
    animation-delay: 100ms;
  }
  @keyframes pop-up {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pop-up {
      animation: none;
    }
  }
</style>
