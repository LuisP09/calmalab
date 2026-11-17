/**
 * focus-timer.js — Temporizador de enfoque (Pomodoro).
 *
 * Bloques alternos de enfoque y descanso. El tiempo restante se calcula desde
 * anclas de tiempo (`performance.now()` y `Date.now()`), nunca restando frames
 * ni acumulando intervalos: así cambiar de pestaña o suspender el equipo no
 * introduce deriva. `Date.now()` cubre el tiempo de pared (incluida la
 * suspensión); `performance.now()` evita que un ajuste hacia atrás del reloj
 * reduzca el tiempo transcurrido. Al desmontar se cancela la animación y se
 * retiran todos los listeners.
 */

export const meta = {
  id: "focus-timer",
  name: "Temporizador de enfoque",
  description:
    "Bloques de trabajo y descanso para mantener la atención sin agotarte.",
  icon: "timer",
  phase: 3,
};

const STORAGE_KEY = "activity:focus-timer";
const MINUTE_MS = 60_000;

const BLOCK_TYPES = Object.freeze({
  focus: { id: "focus", label: "Enfoque", next: "break" },
  break: { id: "break", label: "Descanso", next: "focus" },
});

const LIMITS = Object.freeze({
  focusMinutes: { min: 1, max: 180, fallback: 25 },
  breakMinutes: { min: 1, max: 60, fallback: 5 },
});

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/**
 * @param {number} seconds
 * @returns {string} formato mm:ss
 */
function formatClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/**
 * @param {number} ms
 * @returns {string} formato mm:ss redondeando hacia arriba
 */
function formatRemaining(ms) {
  return formatClock(Math.ceil(ms / 1000));
}

/**
 * @param {unknown} value
 * @param {{ min: number, max: number, fallback: number }} limits
 * @returns {number} minutos válidos
 */
function sanitizeMinutes(value, { min, max, fallback }) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return rounded < min || rounded > max ? fallback : rounded;
}

/**
 * @param {unknown} stored
 * @returns {{ focusMinutes: number, breakMinutes: number }}
 */
function readDurations(stored) {
  const source = stored && typeof stored === "object" ? stored : {};
  return {
    focusMinutes: sanitizeMinutes(source.focusMinutes, LIMITS.focusMinutes),
    breakMinutes: sanitizeMinutes(source.breakMinutes, LIMITS.breakMinutes),
  };
}

/**
 * @param {HTMLElement} root
 * @param {{ announce: (message: string) => void, storage: { read: Function, write: Function } }} ctx
 * @returns {() => void}
 */
export function mount(root, ctx) {
  root.replaceChildren();

  const durations = readDurations(ctx.storage.read(STORAGE_KEY, null));

  let blockType = "focus";
  let phase = "idle"; // idle | running | paused
  let remainingMs = durations.focusMinutes * MINUTE_MS;
  let remainingAtStart = remainingMs;
  let startedPerf = 0;
  let startedWall = 0;
  let maxElapsed = 0;
  let rafId = 0;
  let lastShownSeconds = -1;
  let lastShownBlock = "";

  /* ------------------------------ DOM ------------------------------ */

  const wrapper = el("div", "focus-timer");

  const stage = el("div", "focus-timer__stage");

  const blockLabel = el("p", "focus-timer__block", BLOCK_TYPES[blockType].label);

  const timeLabel = el("p", "focus-timer__time", formatClock(Math.ceil(remainingMs / 1000)));
  timeLabel.setAttribute("role", "timer");
  timeLabel.setAttribute("aria-live", "off");

  const progress = el("div", "focus-timer__progress");
  progress.setAttribute("aria-hidden", "true");
  const progressBar = el("div", "focus-timer__progress-bar");
  progress.append(progressBar);

  stage.append(blockLabel, timeLabel, progress);

  const status = el("p", "focus-timer__status", "Listo para empezar");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("aria-atomic", "true");

  const controls = el("div", "focus-timer__controls");

  const focusField = el("div", "field");
  const focusLabel = el("label", "field__label", "Enfoque (min)");
  focusLabel.htmlFor = "focus-timer-focus";
  const focusInput = el("input", "field__input");
  focusInput.type = "number";
  focusInput.id = "focus-timer-focus";
  focusInput.min = String(LIMITS.focusMinutes.min);
  focusInput.max = String(LIMITS.focusMinutes.max);
  focusInput.step = "1";
  focusInput.inputMode = "numeric";
  focusInput.value = String(durations.focusMinutes);
  focusField.append(focusLabel, focusInput);

  const breakField = el("div", "field");
  const breakLabel = el("label", "field__label", "Descanso (min)");
  breakLabel.htmlFor = "focus-timer-break";
  const breakInput = el("input", "field__input");
  breakInput.type = "number";
  breakInput.id = "focus-timer-break";
  breakInput.min = String(LIMITS.breakMinutes.min);
  breakInput.max = String(LIMITS.breakMinutes.max);
  breakInput.step = "1";
  breakInput.inputMode = "numeric";
  breakInput.value = String(durations.breakMinutes);
  breakField.append(breakLabel, breakInput);

  const toggleButton = el("button", "btn btn--primary", "Iniciar");
  toggleButton.type = "button";
  const resetButton = el("button", "btn", "Reiniciar");
  resetButton.type = "button";

  controls.append(focusField, breakField, toggleButton, resetButton);
  wrapper.append(stage, status, controls);
  root.append(wrapper);

  /* --------------------------- Tiempo ---------------------------- */

  /** @param {string} type */
  function durationFor(type) {
    return (type === "focus" ? durations.focusMinutes : durations.breakMinutes) * MINUTE_MS;
  }

  /**
   * Tiempo transcurrido desde el ancla, tomando la referencia más generosa.
   * Si el reloj de pared se adelanta y después se corrige, el transcurrido no
   * retrocede: se reancla en el máximo alcanzado y sigue avanzando desde ahí.
   */
  function elapsedNow() {
    const perfElapsed = performance.now() - startedPerf;
    const wallElapsed = Date.now() - startedWall;
    const elapsed = Math.max(perfElapsed, wallElapsed);
    if (elapsed < maxElapsed) {
      startedPerf = performance.now() - maxElapsed;
      startedWall = Date.now() - maxElapsed;
      return maxElapsed;
    }
    maxElapsed = elapsed;
    return maxElapsed;
  }

  function currentRemaining() {
    if (phase !== "running") {
      return remainingMs;
    }
    return Math.max(0, remainingAtStart - elapsedNow());
  }

  function cancelFrame() {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /* --------------------------- Render ---------------------------- */

  function paint() {
    const total = durationFor(blockType);
    const remaining = Math.min(currentRemaining(), total);
    const seconds = Math.ceil(remaining / 1000);

    if (seconds !== lastShownSeconds) {
      lastShownSeconds = seconds;
      timeLabel.textContent = formatClock(seconds);
    }

    if (blockType !== lastShownBlock) {
      lastShownBlock = blockType;
      blockLabel.textContent = BLOCK_TYPES[blockType].label;
      wrapper.dataset.block = blockType;
    }

    const fraction = total > 0 ? 1 - remaining / total : 0;
    progressBar.style.transform = `scaleX(${Math.min(1, Math.max(0, fraction)).toFixed(4)})`;
  }

  function syncControls() {
    const running = phase === "running";
    const idle = phase === "idle";
    toggleButton.textContent = running
      ? "Pausar"
      : phase === "paused"
        ? "Reanudar"
        : "Iniciar";
    /* Las duraciones solo se editan en reposo: evita mutar un bloque en curso. */
    if (
      !idle &&
      (document.activeElement === focusInput || document.activeElement === breakInput)
    ) {
      /* Deshabilitar un campo con foco lo expulsaría a body (WCAG 2.4.3);
         se mueve el foco al botón principal antes de deshabilitarlo. */
      toggleButton.focus();
    }
    focusInput.disabled = !idle;
    breakInput.disabled = !idle;
  }

  function setStatus(message) {
    status.textContent = message;
  }

  /* --------------------------- Control --------------------------- */

  function start() {
    if (phase === "running") {
      return;
    }
    const resuming = phase === "paused";
    remainingAtStart = remainingMs;
    startedPerf = performance.now();
    startedWall = Date.now();
    /* El acumulador monótono es por tramo: al iniciar o reanudar vuelve a 0. */
    maxElapsed = 0;
    phase = "running";
    syncControls();
    setStatus(
      resuming
        ? `Reanudado. Quedan ${formatRemaining(remainingMs)}.`
        : `Bloque de ${BLOCK_TYPES[blockType].label.toLowerCase()} en marcha. ` +
            `Quedan ${formatRemaining(remainingMs)}.`
    );
    paint();
    rafId = window.requestAnimationFrame(frame);
  }

  function pause() {
    if (phase !== "running") {
      return;
    }
    remainingMs = currentRemaining();
    phase = "paused";
    cancelFrame();
    syncControls();
    setStatus(`En pausa. Quedan ${formatRemaining(remainingMs)}.`);
    paint();
  }

  function reset() {
    cancelFrame();
    phase = "idle";
    remainingMs = durationFor(blockType);
    remainingAtStart = remainingMs;
    syncControls();
    setStatus(
      `Bloque de ${BLOCK_TYPES[blockType].label.toLowerCase()} reiniciado. ` +
        `Quedan ${formatRemaining(remainingMs)}.`
    );
    paint();
  }

  function completeBlock() {
    cancelFrame();
    const finished = BLOCK_TYPES[blockType];
    blockType = finished.next;
    phase = "idle";
    remainingMs = durationFor(blockType);
    remainingAtStart = remainingMs;
    syncControls();
    setStatus(
      `Bloque de ${finished.label.toLowerCase()} completado. ` +
        `${BLOCK_TYPES[blockType].label} listo para empezar ` +
        `(${formatRemaining(remainingMs)}).`
    );
    paint();
  }

  function frame() {
    if (phase !== "running") {
      return;
    }
    if (currentRemaining() <= 0) {
      completeBlock();
      return;
    }
    paint();
    rafId = window.requestAnimationFrame(frame);
  }

  /* --------------------------- Eventos --------------------------- */

  function onToggle() {
    if (phase === "running") {
      pause();
    } else {
      start();
    }
  }

  function onConfigChange() {
    const nextFocus = readInputMinutes(focusInput, durations.focusMinutes, LIMITS.focusMinutes);
    const nextBreak = readInputMinutes(breakInput, durations.breakMinutes, LIMITS.breakMinutes);

    durations.focusMinutes = nextFocus;
    durations.breakMinutes = nextBreak;
    focusInput.value = String(nextFocus);
    breakInput.value = String(nextBreak);

    ctx.storage.write(STORAGE_KEY, {
      focusMinutes: nextFocus,
      breakMinutes: nextBreak,
    });

    if (phase === "idle") {
      remainingMs = durationFor(blockType);
      remainingAtStart = remainingMs;
      paint();
    }
    setStatus("Duraciones actualizadas.");
  }

  /**
   * @param {HTMLInputElement} input
   * @param {number} previous
   * @param {{ min: number, max: number }} limits
   */
  function readInputMinutes(input, previous, { min, max }) {
    const value = Number(input.value);
    if (!Number.isFinite(value) || input.value.trim() === "") {
      return previous;
    }
    const rounded = Math.round(value);
    return Math.min(max, Math.max(min, rounded));
  }

  /**
   * Al ocultar la pestaña se pausa el pintado; al volver se recalcula el
   * restante desde las anclas, sin contar el tiempo oculto dos veces.
   */
  function onVisibilityChange() {
    if (document.hidden) {
      if (phase === "running") {
        cancelFrame();
      }
      return;
    }
    if (phase !== "running") {
      return;
    }
    if (currentRemaining() <= 0) {
      completeBlock();
      return;
    }
    paint();
    if (rafId === 0) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  toggleButton.addEventListener("click", onToggle);
  resetButton.addEventListener("click", reset);
  focusInput.addEventListener("change", onConfigChange);
  breakInput.addEventListener("change", onConfigChange);
  document.addEventListener("visibilitychange", onVisibilityChange);

  syncControls();
  paint();

  /* --------------------------- Cleanup --------------------------- */

  return function unmount() {
    cancelFrame();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    toggleButton.removeEventListener("click", onToggle);
    resetButton.removeEventListener("click", reset);
    focusInput.removeEventListener("change", onConfigChange);
    breakInput.removeEventListener("change", onConfigChange);
    root.replaceChildren();
  };
}
