/**
 * breathing.js — Actividad de respiración guiada.
 *
 * Dos patrones fijos (4-4-4 y 4-7-8). El ciclo se calcula con marcas de
 * tiempo (`performance.now`) y `requestAnimationFrame`, nunca acumulando
 * intervalos. Al desmontar se cancelan la animación y los listeners globales.
 */

export const meta = {
  id: "breathing",
  name: "Respiración guiada",
  description:
    "Sigue un círculo que se expande y se contrae para regular el ritmo de la respiración.",
  icon: "wind",
  phase: 2,
};

const STORAGE_KEY = "activity:breathing";
const DEFAULT_PATTERN = "4-4-4";
const MIN_SCALE = 0.6;

const PATTERNS = Object.freeze({
  "4-4-4": {
    id: "4-4-4",
    label: "Equilibrada · 4-4-4",
    inhale: 4,
    hold: 4,
    exhale: 4,
  },
  "4-7-8": {
    id: "4-7-8",
    label: "Relajante · 4-7-8",
    inhale: 4,
    hold: 7,
    exhale: 8,
  },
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
 * Construye los tramos del ciclo en milisegundos.
 * @param {{ inhale: number, hold: number, exhale: number }} pattern
 */
function segmentsFor(pattern) {
  const phases = [
    { id: "inhale", label: "Inhala", seconds: pattern.inhale },
    { id: "hold", label: "Mantén", seconds: pattern.hold },
    { id: "exhale", label: "Exhala", seconds: pattern.exhale },
  ];

  let cursor = 0;
  return phases.map((phase) => {
    const start = cursor;
    cursor += phase.seconds * 1000;
    return { ...phase, start, end: cursor };
  });
}

/** @param {number} t  progreso 0..1 */
function easeInOutSine(t) {
  return (1 - Math.cos(Math.PI * t)) / 2;
}

/**
 * Escala del círculo según la fase.
 * @param {string} phaseId
 * @param {number} progress 0..1 dentro de la fase
 */
function scaleFor(phaseId, progress) {
  if (phaseId === "inhale") {
    return MIN_SCALE + (1 - MIN_SCALE) * easeInOutSine(progress);
  }
  if (phaseId === "exhale") {
    return 1 - (1 - MIN_SCALE) * easeInOutSine(progress);
  }
  return 1;
}

/**
 * @param {unknown} stored
 * @returns {string} id de patrón válido
 */
function readPattern(stored) {
  if (!stored || typeof stored !== "object") {
    return DEFAULT_PATTERN;
  }
  const value = /** @type {{ pattern?: unknown }} */ (stored).pattern;
  return typeof value === "string" && Object.hasOwn(PATTERNS, value)
    ? value
    : DEFAULT_PATTERN;
}

/**
 * @param {HTMLElement} root
 * @param {{ announce: (message: string) => void, storage: { read: Function, write: Function } }} ctx
 * @returns {() => void}
 */
export function mount(root, ctx) {
  root.replaceChildren();

  let patternId = readPattern(ctx.storage.read(STORAGE_KEY, null));
  let segments = segmentsFor(PATTERNS[patternId]);
  let cycleMs = segments[segments.length - 1].end;

  let elapsed = 0;
  let running = false;
  let rafId = 0;
  let lastFrame = 0;
  let lastPhaseId = "";
  let lastCount = -1;

  /* ------------------------------ DOM ------------------------------ */

  const wrapper = el("div", "breathing");

  const stage = el("div", "breathing__stage");

  const orb = el("div", "breathing__orb");
  orb.setAttribute("aria-hidden", "true");

  const readout = el("div", "breathing__readout");
  const phaseLabel = el("p", "breathing__phase", "Listo");
  const countLabel = el("p", "breathing__count", "");
  countLabel.setAttribute("aria-hidden", "true");
  readout.append(phaseLabel, countLabel);

  const progress = el("div", "breathing__progress");
  progress.setAttribute("aria-hidden", "true");
  const progressBar = el("div", "breathing__progress-bar");
  progress.append(progressBar);

  stage.append(orb, readout, progress);

  const status = el("p", "breathing__status", "Listo para empezar");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("aria-atomic", "true");

  const controls = el("div", "breathing__controls");

  const field = el("div", "field");
  const label = el("label", "field__label", "Patrón");
  label.htmlFor = "breathing-pattern";
  const select = el("select", "field__select");
  select.id = "breathing-pattern";
  Object.values(PATTERNS).forEach((pattern) => {
    const option = el("option", "", pattern.label);
    option.value = pattern.id;
    select.append(option);
  });
  select.value = patternId;
  field.append(label, select);

  const toggleButton = el("button", "btn btn--primary", "Iniciar");
  toggleButton.type = "button";
  const stopButton = el("button", "btn", "Detener");
  stopButton.type = "button";
  stopButton.disabled = true;

  controls.append(field, toggleButton, stopButton);
  wrapper.append(stage, status, controls);
  root.append(wrapper);

  /* --------------------------- Render ---------------------------- */

  function findSegment(value) {
    return (
      segments.find((segment) => value >= segment.start && value < segment.end) ??
      segments[segments.length - 1]
    );
  }

  function renderIdle() {
    lastPhaseId = "";
    lastCount = -1;
    phaseLabel.textContent = "Listo";
    countLabel.textContent = "";
    orb.style.setProperty("--orb-scale", String(MIN_SCALE));
    progressBar.style.transform = "scaleX(0)";
  }

  function paint(value) {
    const segment = findSegment(value);
    const segmentProgress =
      (value - segment.start) / (segment.end - segment.start);
    const remaining = Math.max(1, Math.ceil((segment.end - value) / 1000));

    if (segment.id !== lastPhaseId) {
      lastPhaseId = segment.id;
      phaseLabel.textContent = segment.label;
      if (running) {
        status.textContent = `${segment.label}, ${segment.seconds} segundos`;
      }
    }

    if (remaining !== lastCount) {
      lastCount = remaining;
      countLabel.textContent = String(remaining);
    }

    orb.style.setProperty("--orb-scale", scaleFor(segment.id, segmentProgress).toFixed(3));
    progressBar.style.transform = `scaleX(${(value / cycleMs).toFixed(4)})`;
  }

  /* --------------------------- Control --------------------------- */

  function frame(now) {
    if (!running) {
      return;
    }
    elapsed += now - lastFrame;
    lastFrame = now;
    if (elapsed >= cycleMs) {
      elapsed %= cycleMs;
    }
    paint(elapsed);
    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (running) {
      return;
    }
    running = true;
    lastFrame = performance.now();
    lastPhaseId = "";
    lastCount = -1;
    toggleButton.textContent = "Pausar";
    stopButton.disabled = false;
    status.textContent = "Respiración en curso";
    rafId = window.requestAnimationFrame(frame);
  }

  function pause() {
    running = false;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
    toggleButton.textContent = "Reanudar";
    status.textContent = "En pausa";
  }

  function reset({ announce = true } = {}) {
    running = false;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
    elapsed = 0;
    toggleButton.textContent = "Iniciar";
    /* Deshabilitar el botón con foco lo expulsa hacia body (WCAG 2.4.3);
       se mueve el foco al botón principal antes de deshabilitarlo. */
    if (document.activeElement === stopButton) {
      toggleButton.focus();
    }
    stopButton.disabled = true;
    renderIdle();
    if (announce) {
      status.textContent = "Sesión detenida";
    }
  }

  function onToggle() {
    if (running) {
      pause();
    } else {
      start();
    }
  }

  function onStop() {
    reset();
  }

  function onPatternChange() {
    const next = select.value;
    if (!Object.hasOwn(PATTERNS, next)) {
      return;
    }
    patternId = next;
    segments = segmentsFor(PATTERNS[patternId]);
    cycleMs = segments[segments.length - 1].end;
    reset({ announce: false });
    status.textContent = `Patrón ${PATTERNS[patternId].label} seleccionado`;
    ctx.storage.write(STORAGE_KEY, { pattern: patternId });
  }

  /**
   * Al ocultar la pestaña se pausa la animación; al volver se retoma sin
   * acumular el tiempo transcurrido.
   */
  function onVisibilityChange() {
    if (document.hidden) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
      return;
    }
    /* Siempre se reinicia la marca de tiempo al volver a ser visible: si
       `start` ocurrió con la pestaña ya oculta, `rafId` no es 0 y el guard
       anterior no reajustaría `lastFrame`, sumando el tiempo oculto al
       primer frame renderizado. */
    if (running) {
      lastFrame = performance.now();
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(frame);
      }
    }
  }

  toggleButton.addEventListener("click", onToggle);
  stopButton.addEventListener("click", onStop);
  select.addEventListener("change", onPatternChange);
  document.addEventListener("visibilitychange", onVisibilityChange);

  renderIdle();

  /* --------------------------- Cleanup --------------------------- */

  return function unmount() {
    running = false;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    toggleButton.removeEventListener("click", onToggle);
    stopButton.removeEventListener("click", onStop);
    select.removeEventListener("change", onPatternChange);
    root.replaceChildren();
  };
}
