<script>
  // Sign-in button that becomes the user's profile and sign-out buttons. Its height and minimum width never change,
  // so nothing around it moves when the session loads.
  import LogIn from '@lucide/svelte/icons/log-in';
  import LogOut from '@lucide/svelte/icons/log-out';
  import { session } from './session.svelte.js';

  const BUTTON_CLASS =
    'h-8 short:h-6 inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 short:px-2 text-xs font-medium text-neutral-200 transition-[color,border-color,opacity,transform] duration-150 hover:border-neon-red/40 hover:text-white active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon-red disabled:opacity-50';
  const ICON_SIZE = 14;
  const SIGN_IN_FAILED = 'Sign-in needs a connection';

  let busy = $state(false);
  let failed = $state(false);

  /** Runs one session action at a time and reports when Clerk can't be reached. */
  async function run(action) {
    busy = true;
    failed = false;
    try {
      await action();
    } catch {
      failed = true;
    }
    busy = false;
  }
</script>

<div class="flex min-w-24 items-center justify-end gap-2" aria-live="polite">
  {#if session.user}
    <button type="button" class={BUTTON_CLASS} disabled={busy} onclick={() => run(() => session.openProfile())}>
      <img src={session.user.imageUrl} alt="" width="18" height="18" class="size-4.5 rounded-full" />
      <span class="max-w-32 truncate">{session.user.name}</span>
    </button>
    <button type="button" class={BUTTON_CLASS} disabled={busy} aria-label="Sign out" onclick={() => run(() => session.signOut())}>
      <LogOut size={ICON_SIZE} aria-hidden="true" />
    </button>
  {:else}
    <button type="button" class={BUTTON_CLASS} disabled={busy} onclick={() => run(() => session.signIn())}>
      <LogIn size={ICON_SIZE} aria-hidden="true" />
      {failed ? SIGN_IN_FAILED : 'Sign in'}
    </button>
  {/if}
</div>
