/**
 * Alert sound — a short two-tone chime synthesized via the Web Audio API.
 *
 * No audio asset to ship/host, and no autoplay issues: the AudioContext is
 * created lazily on first use (which happens after a user has interacted with
 * the page to create/enable alerts). All calls are SSR- and failure-safe.
 */
let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = audioCtx ?? new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

function beep(ctx: AudioContext, freq: number, start: number, duration: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.type = 'sine';
  osc.frequency.value = freq;
  const t0 = ctx.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

let unlockInstalled = false;
let creationScheduled = false;

/**
 * Constructing an AudioContext opens the audio device: about 80 ms on the main
 * thread, which made the first press on the page (often the first drawing
 * click or symbol pick) stutter. Where the autoplay policy follows sticky
 * activation (Chromium, Firefox: `navigator.userActivation`), a context made
 * after the first gesture may start, so it is made once the user has paused:
 * no pointer, wheel, touch or key input for QUIET_INPUT_MS, in an idle period.
 * An idle period alone was not enough: between the moves of a drawing preview
 * the browser reports 40-50 ms idle, and production (2026-12-12) still dropped
 * a 50 ms frame while a trend line followed the cursor. Until then an alert
 * creates the context itself (playAlertSound). Safari needs it inside the
 * gesture handler and keeps the synchronous path.
 */
const IDLE_SLICE_MS = 40;
const QUIET_INPUT_MS = 1_000;
const INPUT_EVENTS = ['pointermove', 'pointerdown', 'wheel', 'touchmove', 'keydown'] as const;

function canCreateAfterGesture(): boolean {
  return typeof window.requestIdleCallback === 'function' &&
    typeof navigator !== 'undefined' &&
    'userActivation' in navigator;
}

/**
 * Create and resume the AudioContext after the first user gesture. Autoplay
 * policy keeps a context created later (an alert firing while the tab sits in
 * the background) suspended, so the chime was silent exactly when needed.
 */
export function installAlertSoundUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const events = ['pointerdown', 'keydown', 'touchstart'] as const;
  const done = () => {
    for (const name of events) window.removeEventListener(name, unlock, true);
  };
  const activate = () => {
    const ctx = getCtx();
    if (!ctx) return;
    if (ctx.state === 'running') {
      done();
      return;
    }
    // Still suspended (Safari, or a policy that wants a transient gesture):
    // the next gesture resumes it; the context already exists, so it is cheap.
    void ctx.resume().then(() => {
      if (ctx.state === 'running') done();
    }).catch(() => undefined);
  };
  function unlock() {
    if (!audioCtx && canCreateAfterGesture()) {
      if (creationScheduled) return;
      creationScheduled = true;
      let lastInputAt = performance.now();
      const noteInput = () => {
        lastInputAt = performance.now();
      };
      for (const name of INPUT_EVENTS) {
        window.addEventListener(name, noteInput, { capture: true, passive: true });
      }
      const createWhenIdle = (deadline: IdleDeadline) => {
        // An alert may have created it meanwhile (playAlertSound).
        const quiet = deadline.timeRemaining() >= IDLE_SLICE_MS &&
          performance.now() - lastInputAt >= QUIET_INPUT_MS;
        if (!audioCtx && !quiet) {
          window.requestIdleCallback(createWhenIdle, { timeout: QUIET_INPUT_MS });
          return;
        }
        for (const name of INPUT_EVENTS) {
          window.removeEventListener(name, noteInput, { capture: true });
        }
        creationScheduled = false;
        activate();
      };
      window.requestIdleCallback(createWhenIdle, { timeout: QUIET_INPUT_MS });
      return;
    }
    activate();
  }
  for (const name of events) window.addEventListener(name, unlock, true);
}

/** Play the alert chime (rising two-tone). Safe to call anywhere. */
export function playAlertSound(): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume();
    beep(ctx, 880, 0, 0.18);
    beep(ctx, 1320, 0.16, 0.22);
  } catch {
    /* ignore audio failures */
  }
}
