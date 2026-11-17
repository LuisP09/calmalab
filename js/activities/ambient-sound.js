/**
 * ambient-sound.js — Actividad de sonido ambiente.
 *
 * Genera ruido procedural con la Web Audio API: no descarga archivos ni usa
 * servicios externos. El AudioContext se crea en el primer clic, se suspende al
 * pausar o detener y se cierra al desmontar.
 *
 * El estado solicitado por el usuario (`requested`) se mantiene separado del
 * estado real del contexto (`context.state`): una suspensión o interrupción del
 * navegador no se interpreta como una pausa pedida.
 */

export const meta = {
  id: "ambient-sound",
  name: "Sonido ambiente",
  description:
    "Ruido suave generado en el navegador para tapar distracciones.",
  icon: "waves",
  phase: 4,
};

const STORAGE_KEY = "activity:ambient-sound";
const DEFAULT_SOUND = "rain";
const DEFAULT_VOLUME = 50;
const NOISE_SECONDS = 6;
const LOOP_FADE_SECONDS = 0.05;
const FADE_IN_SECONDS = 0.4;
const FADE_OUT_SECONDS = 0.25;
const CROSSFADE_SECONDS = 0.3;
const SUSPEND_DELAY_MS = 320;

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
 * Convierte el volumen 0..100 en ganancia con una curva perceptual.
 * @param {number} value
 * @returns {number}
 */
function volumeToGain(value) {
  const normalized = Math.min(100, Math.max(0, value)) / 100;
  return normalized * normalized;
}

/* ----------------------------- Síntesis ----------------------------- */

/**
 * Genera un buffer de ruido de 6 s con un crossfade en el punto de bucle.
 * @param {AudioContext} context
 * @param {"white" | "brown"} kind
 * @returns {AudioBuffer}
 */
function createNoiseBuffer(context, kind) {
  const sampleRate = context.sampleRate;
  const length = Math.floor(sampleRate * NOISE_SECONDS);
  const fade = Math.min(
    Math.floor(sampleRate * LOOP_FADE_SECONDS),
    Math.floor(length / 4)
  );
  const total = length + fade;
  const raw = new Float32Array(total);
  let last = 0;

  for (let i = 0; i < total; i += 1) {
    const white = Math.random() * 2 - 1;
    if (kind === "brown") {
      last = (last + 0.02 * white) / 1.02;
      raw[i] = last * 3.5;
    } else {
      raw[i] = white;
    }
  }

  const buffer = context.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = raw[i];
  }

  /* Equal-power: el inicio se mezcla con la continuación del final para que
     el bucle no tenga un salto audible. */
  for (let i = 0; i < fade; i += 1) {
    const theta = ((i / fade) * Math.PI) / 2;
    data[i] = raw[i] * Math.sin(theta) + raw[length + i] * Math.cos(theta);
  }

  let peak = 0;
  for (let i = 0; i < length; i += 1) {
    peak = Math.max(peak, Math.abs(data[i]));
  }
  if (peak > 0) {
    const scale = 0.9 / peak;
    for (let i = 0; i < length; i += 1) {
      data[i] *= scale;
    }
  }

  return buffer;
}

/**
 * @param {AudioContext} context
 * @param {AudioBuffer} buffer
 * @returns {AudioBufferSourceNode}
 */
function createLoopingSource(context, buffer) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

/**
 * Crea un LFO senoidal que modula un AudioParam.
 * @param {AudioContext} context
 * @param {number} frequency
 * @param {number} depth
 * @param {AudioParam} target
 * @returns {[OscillatorNode, GainNode]}
 */
function createLfo(context, frequency, depth, target) {
  const lfo = context.createOscillator();
  lfo.type = "sine";
  lfo.frequency.value = frequency;
  const amount = context.createGain();
  amount.gain.value = depth;
  lfo.connect(amount).connect(target);
  return [lfo, amount];
}

/**
 * @typedef {{ output: AudioNode, sources: AudioScheduledSourceNode[],
 *   nodes: AudioNode[] }} RecipeGraph
 */

/** @returns {RecipeGraph} */
function buildRain(context, buffer) {
  const source = createLoopingSource(context, buffer);
  const highpass = context.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 350;
  highpass.Q.value = 0.6;
  const lowpass = context.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 6500;
  lowpass.Q.value = 0.7;
  const body = context.createGain();
  body.gain.value = 0.85;
  const [lfo, lfoAmount] = createLfo(context, 0.07, 0.1, body.gain);
  source.connect(highpass).connect(lowpass).connect(body);
  return {
    output: body,
    sources: [source, lfo],
    nodes: [source, highpass, lowpass, body, lfo, lfoAmount],
  };
}

/** @returns {RecipeGraph} */
function buildWind(context, buffer) {
  const source = createLoopingSource(context, buffer);
  const lowpass = context.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 480;
  lowpass.Q.value = 0.9;
  const body = context.createGain();
  body.gain.value = 0.88;
  const [cutoffLfo, cutoffAmount] = createLfo(
    context,
    0.06,
    240,
    lowpass.frequency
  );
  const [gainLfo, gainAmount] = createLfo(context, 0.045, 0.1, body.gain);
  source.connect(lowpass).connect(body);
  return {
    output: body,
    sources: [source, cutoffLfo, gainLfo],
    nodes: [
      source,
      lowpass,
      body,
      cutoffLfo,
      cutoffAmount,
      gainLfo,
      gainAmount,
    ],
  };
}

/** @returns {RecipeGraph} */
function buildWhite(context, buffer) {
  const source = createLoopingSource(context, buffer);
  const lowpass = context.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 12000;
  const body = context.createGain();
  body.gain.value = 0.8;
  source.connect(lowpass).connect(body);
  return { output: body, sources: [source], nodes: [source, lowpass, body] };
}

/** @returns {RecipeGraph} */
function buildBrown(context, buffer) {
  const source = createLoopingSource(context, buffer);
  const lowpass = context.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 1200;
  const body = context.createGain();
  body.gain.value = 0.9;
  source.connect(lowpass).connect(body);
  return { output: body, sources: [source], nodes: [source, lowpass, body] };
}

const RECIPES = Object.freeze({
  rain: { id: "rain", label: "Lluvia", noise: "white", build: buildRain },
  wind: { id: "wind", label: "Viento", noise: "brown", build: buildWind },
  "white-noise": {
    id: "white-noise",
    label: "Ruido blanco",
    noise: "white",
    build: buildWhite,
  },
  "brown-noise": {
    id: "brown-noise",
    label: "Ruido marrón",
    noise: "brown",
    build: buildBrown,
  },
});

/**
 * @param {unknown} stored
 * @returns {{ sound: string, volume: number }}
 */
function readPrefs(stored) {
  const source = stored && typeof stored === "object" ? stored : {};
  const sound =
    typeof source.sound === "string" && Object.hasOwn(RECIPES, source.sound)
      ? source.sound
      : DEFAULT_SOUND;
  const volume =
    typeof source.volume === "number" && Number.isFinite(source.volume)
      ? Math.min(100, Math.max(0, Math.round(source.volume)))
      : DEFAULT_VOLUME;
  return { sound, volume };
}

/**
 * @param {HTMLElement} root
 * @param {{ announce: (message: string) => void,
 *   storage: { read: Function, write: Function } }} ctx
 * @returns {() => void}
 */
export function mount(root, ctx) {
  root.replaceChildren();

  const prefs = readPrefs(ctx.storage.read(STORAGE_KEY, null));

  let requested = "idle"; // idle | playing | paused
  let soundId = prefs.sound;
  let volume = prefs.volume;
  let context = null;
  let buffers = null;
  let graph = null;
  const liveGraphs = new Set();
  let contextQueue = Promise.resolve();
  let suspendTimer = 0;
  let generation = 0;
  let disposed = false;
  let starting = false;
  let statusMessage = "";
  let errorMessage = "";
  let audioUnavailable = false;

  /* ------------------------------ DOM ------------------------------ */

  const wrapper = el("div", "ambient-sound");
  wrapper.dataset.state = "idle";

  const stage = el("div", "ambient-sound__stage");
  const soundName = el("p", "ambient-sound__name", RECIPES[soundId].label);
  const stateText = el("p", "ambient-sound__state", "Detenido.");
  stateText.setAttribute("role", "status");
  stateText.setAttribute("aria-live", "polite");
  stateText.setAttribute("aria-atomic", "true");
  stage.append(soundName, stateText);

  const controls = el("div", "ambient-sound__controls");

  const soundField = el("div", "field");
  const soundLabel = el("label", "field__label", "Sonido");
  soundLabel.htmlFor = "ambient-sound-select";
  const select = el("select", "field__select");
  select.id = "ambient-sound-select";
  Object.values(RECIPES).forEach((recipe) => {
    const option = el("option", "", recipe.label);
    option.value = recipe.id;
    select.append(option);
  });
  select.value = soundId;
  soundField.append(soundLabel, select);

  const volumeField = el("div", "field ambient-sound__volume");
  const volumeHead = el("div", "ambient-sound__volume-head");
  const volumeLabel = el("label", "field__label", "Volumen");
  volumeLabel.htmlFor = "ambient-sound-volume";
  const volumeValue = el("span", "ambient-sound__volume-value", `${volume} %`);
  volumeValue.setAttribute("aria-hidden", "true");
  volumeHead.append(volumeLabel, volumeValue);
  const volumeInput = el("input", "field__range");
  volumeInput.type = "range";
  volumeInput.id = "ambient-sound-volume";
  volumeInput.min = "0";
  volumeInput.max = "100";
  volumeInput.step = "1";
  volumeInput.value = String(volume);
  volumeInput.setAttribute("aria-valuetext", `${volume} por ciento`);
  volumeField.append(volumeHead, volumeInput);

  const toggleButton = el("button", "btn btn--primary", "Reproducir");
  toggleButton.type = "button";
  const stopButton = el("button", "btn", "Detener");
  stopButton.type = "button";
  stopButton.disabled = true;

  controls.append(soundField, volumeField, toggleButton, stopButton);

  const note = el(
    "p",
    "ambient-sound__note",
    "El audio se genera en tu navegador; no se descarga ningún archivo."
  );

  wrapper.append(stage, controls, note);
  root.append(wrapper);

  /* --------------------------- Estado ----------------------------- */

  function getActualState() {
    if (!context) {
      return "closed";
    }
    return context.state === "interrupted" ? "suspended" : context.state;
  }

  function setStatus(message) {
    if (message === statusMessage) {
      return;
    }
    statusMessage = message;
    stateText.textContent = message;
  }

  function updateUi() {
    const actual = getActualState();
    const running = actual === "running";

    let visual = "idle";
    if (requested === "playing") {
      visual = running ? "playing" : "interrupted";
    } else if (requested === "paused") {
      visual = "paused";
    }
    wrapper.dataset.state = visual;

    if (starting) {
      toggleButton.textContent = "Cancelar";
    } else if (requested === "playing") {
      toggleButton.textContent = running ? "Pausar" : "Reanudar";
    } else if (requested === "paused") {
      toggleButton.textContent = "Reanudar";
    } else {
      toggleButton.textContent = "Reproducir";
    }

    const shouldDisableStop = requested === "idle";
    if (shouldDisableStop && document.activeElement === stopButton) {
      toggleButton.focus();
    }
    stopButton.disabled = shouldDisableStop;
    if (audioUnavailable && document.activeElement === toggleButton) {
      select.focus();
    }
    toggleButton.disabled = audioUnavailable;

    if (audioUnavailable) {
      setStatus("El audio no está disponible en este navegador.");
      return;
    }
    if (errorMessage) {
      setStatus(errorMessage);
      return;
    }

    if (requested === "idle") {
      setStatus("Detenido.");
    } else if (requested === "paused") {
      setStatus(`En pausa. Sonido: ${RECIPES[soundId].label}.`);
    } else if (starting) {
      setStatus("Iniciando audio…");
    } else if (running) {
      setStatus(`Reproduciendo ${RECIPES[soundId].label.toLowerCase()}.`);
    } else {
      setStatus("Audio interrumpido por el navegador. Pulsa Reanudar.");
    }
  }

  /* ------------------------ AudioContext -------------------------- */

  function runContextOp(operation) {
    const run = contextQueue.then(() => {
      if (disposed || !context) {
        return undefined;
      }
      return operation(context);
    });
    contextQueue = run.catch(() => {});
    return run;
  }

  function resumeContext() {
    return runContextOp((audio) =>
      audio.state === "running" ? undefined : audio.resume()
    );
  }

  function suspendContext() {
    return runContextOp((audio) =>
      audio.state === "running" ? audio.suspend() : undefined
    );
  }

  function ensureContext() {
    if (disposed) {
      return null;
    }
    if (context && context.state === "closed") {
      context.removeEventListener("statechange", onContextStateChange);
      stopAllGraphsImmediately();
      graph = null; // El grafo pertenecía al contexto cerrado.
      context = null;
      buffers = null;
    }
    if (context) {
      return context;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) {
      audioUnavailable = true;
      updateUi();
      return null;
    }
    try {
      context = new Ctor();
      context.addEventListener("statechange", onContextStateChange);
      buffers = { white: null, brown: null };
      return context;
    } catch (error) {
      context = null;
      audioUnavailable = true;
      updateUi();
      return null;
    }
  }

  /* --------------------------- Grafo ------------------------------ */

  function getBuffer(kind) {
    if (!context || !buffers) {
      return null;
    }
    if (!buffers[kind]) {
      buffers[kind] = createNoiseBuffer(context, kind);
    }
    return buffers[kind];
  }

  function buildGraph(id) {
    if (!context) {
      return null;
    }
    const recipe = RECIPES[id];
    if (!recipe) {
      return null;
    }
    let built = null;
    let master = null;
    try {
      const buffer = getBuffer(recipe.noise);
      if (!buffer) {
        return null;
      }
      built = recipe.build(context, buffer);
      master = context.createGain();
      master.gain.value = 0;
      built.output.connect(master);
      master.connect(context.destination);
      const next = {
        output: built.output,
        sources: built.sources,
        nodes: [...built.nodes, master],
        master,
      };
      liveGraphs.add(next);
      return next;
    } catch (error) {
      /* Libera lo que sí llegó a crearse. Los nodos internos de una receta que
         falla antes de devolver su grafo no se conectan al destino y quedan
         disponibles para el recolector. */
      if (master) {
        try {
          master.disconnect();
        } catch (disconnectError) {
          /* Nodo ya desconectado. */
        }
      }
      if (built) {
        built.nodes.forEach((node) => {
          try {
            node.disconnect();
          } catch (disconnectError) {
            /* Nodo ya desconectado. */
          }
        });
      }
      return null;
    }
  }

  function startGraph(target) {
    target.sources.forEach((source) => {
      try {
        source.start();
      } catch (error) {
        /* La fuente ya estaba iniciada. */
      }
    });
  }

  function disposeGraph(target) {
    liveGraphs.delete(target);
    target.nodes.forEach((node) => {
      try {
        node.disconnect();
      } catch (error) {
        /* Nodo ya desconectado. */
      }
    });
  }

  function stopGraphNow(target) {
    target.sources.forEach((source) => {
      try {
        source.stop();
      } catch (error) {
        /* Fuente ya detenida. */
      }
    });
    disposeGraph(target);
  }

  function stopGraphAfter(target, delay, onDone) {
    const audio = context;
    const when = audio ? audio.currentTime + delay : 0;
    target.sources.forEach((source) => {
      try {
        source.stop(when);
      } catch (error) {
        /* Fuente ya detenida. */
      }
    });
    const primary = target.sources[0];
    if (!primary) {
      disposeGraph(target);
      if (onDone) {
        onDone();
      }
      return;
    }
    primary.onended = () => {
      disposeGraph(target);
      if (onDone) {
        onDone();
      }
    };
  }

  function stopAllGraphsImmediately() {
    Array.from(liveGraphs).forEach((target) => {
      target.sources.forEach((source) => {
        try {
          source.stop();
        } catch (error) {
          /* Fuente ya detenida. */
        }
      });
      disposeGraph(target);
    });
    liveGraphs.clear();
  }

  function muteAllGraphs() {
    const audio = context;
    if (!audio) {
      return;
    }
    const now = audio.currentTime;
    liveGraphs.forEach((target) => {
      try {
        target.master.gain.cancelScheduledValues(now);
        target.master.gain.value = 0;
      } catch (error) {
        /* Nodo ya desconectado. */
      }
    });
  }

  function fadeIn(target, seconds) {
    const audio = context;
    if (!audio || !target) {
      return false;
    }
    try {
      const now = audio.currentTime;
      const gain = target.master.gain;
      const current = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current, now);
      gain.linearRampToValueAtTime(volumeToGain(volume), now + seconds);
      return true;
    } catch (error) {
      return false;
    }
  }

  function fadeOut(target, seconds) {
    const audio = context;
    if (!audio || !target) {
      return false;
    }
    try {
      const now = audio.currentTime;
      const gain = target.master.gain;
      const current = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current, now);
      gain.linearRampToValueAtTime(0, now + seconds);
      return true;
    } catch (error) {
      return false;
    }
  }

  function applyVolume() {
    const audio = context;
    if (
      !audio ||
      !graph ||
      requested !== "playing" ||
      getActualState() !== "running"
    ) {
      return;
    }
    try {
      const now = audio.currentTime;
      const gain = graph.master.gain;
      const current = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current, now);
      gain.setTargetAtTime(volumeToGain(volume), now, 0.06);
    } catch (error) {
      /* El control de volumen no debe romper la actividad. */
    }
  }

  function onContextStateChange() {
    if (disposed) {
      return;
    }
    const actual = getActualState();
    if (actual !== "running") {
      muteAllGraphs();
    } else if (requested === "playing" && !starting && graph) {
      if (fadeIn(graph, CROSSFADE_SECONDS)) {
        errorMessage = "";
      } else {
        errorMessage = "No se pudo reanudar el audio. Vuelve a intentarlo.";
      }
    }
    /* La rama siguiente es defensiva: si una suspensión externa llega mientras
       el usuario pidió pausa, el contexto no debe quedarse en `running`. No se
       reprodujo durante la estabilización; se conserva para cubrir estados
       tardíos o `interrupted`. */
    if (requested === "paused" && actual === "running") {
      suspendContext().catch(() => {});
    }
    updateUi();
  }

  /* --------------------------- Acciones --------------------------- */

  function clearSuspendTimer() {
    if (suspendTimer) {
      window.clearTimeout(suspendTimer);
      suspendTimer = 0;
    }
  }

  async function play() {
    if (disposed || audioUnavailable) {
      return;
    }
    errorMessage = "";
    requested = "playing";
    starting = true;
    generation += 1;
    const myGen = generation;
    clearSuspendTimer();
    updateUi();

    const audio = ensureContext();
    if (!audio) {
      starting = false;
      requested = "idle";
      updateUi();
      return;
    }

    try {
      await resumeContext();
    } catch (error) {
      if (disposed || myGen !== generation) {
        return;
      }
      starting = false;
      requested = "idle";
      errorMessage = "No se pudo iniciar el audio. Vuelve a intentarlo.";
      updateUi();
      return;
    }

    if (disposed || myGen !== generation || requested !== "playing") {
      return;
    }

    if (!graph) {
      graph = buildGraph(soundId);
      if (!graph) {
        starting = false;
        requested = "idle";
        errorMessage = "No se pudo preparar el sonido.";
        updateUi();
        return;
      }
      try {
        startGraph(graph);
      } catch (error) {
        stopGraphNow(graph);
        graph = null;
        starting = false;
        requested = "idle";
        errorMessage = "No se pudo iniciar el audio. Vuelve a intentarlo.";
        updateUi();
        return;
      }
    }

    const current = graph;
    starting = false;
    if (!fadeIn(current, FADE_IN_SECONDS)) {
      stopGraphNow(current);
      if (graph === current) {
        graph = null;
      }
      requested = "idle";
      errorMessage = "No se pudo iniciar el audio. Vuelve a intentarlo.";
      updateUi();
      return;
    }
    updateUi();
  }

  function pause() {
    if (requested !== "playing") {
      return;
    }
    requested = "paused";
    starting = false;
    generation += 1;
    const myGen = generation;
    clearSuspendTimer();
    if (graph && !fadeOut(graph, FADE_OUT_SECONDS)) {
      muteAllGraphs();
    }
    suspendTimer = window.setTimeout(() => {
      suspendTimer = 0;
      if (disposed || myGen !== generation || requested !== "paused") {
        return;
      }
      suspendContext().catch(() => {});
    }, SUSPEND_DELAY_MS);
    updateUi();
  }

  function stop() {
    if (requested === "idle" && !graph && liveGraphs.size === 0) {
      return;
    }
    requested = "idle";
    starting = false;
    generation += 1;
    const myGen = generation;
    clearSuspendTimer();
    errorMessage = "";

    const target = graph;
    graph = null;

    if (target) {
      if (getActualState() === "running") {
        if (fadeOut(target, FADE_OUT_SECONDS)) {
          stopGraphAfter(target, FADE_OUT_SECONDS + 0.05, () => {
            if (disposed || myGen !== generation) {
              return;
            }
            suspendContext().catch(() => {});
          });
        } else {
          stopGraphNow(target);
          suspendContext().catch(() => {});
        }
      } else {
        stopGraphNow(target);
        /* Una reanudación pendiente puede dejar el contexto en `running`
           después de detener; la suspensión encolada lo devuelve a reposo. */
        suspendContext().catch(() => {});
      }
    } else {
      suspendContext().catch(() => {});
    }

    updateUi();
  }

  function crossfadeTo(nextId) {
    const old = graph;
    const next = buildGraph(nextId);
    if (!next) {
      return false;
    }
    try {
      startGraph(next);
    } catch (error) {
      stopGraphNow(next);
      return false;
    }
    if (!fadeIn(next, CROSSFADE_SECONDS)) {
      stopGraphNow(next);
      return false;
    }
    graph = next;
    if (old) {
      if (fadeOut(old, CROSSFADE_SECONDS)) {
        stopGraphAfter(old, CROSSFADE_SECONDS + 0.05, null);
      } else {
        stopGraphNow(old);
      }
    }
    return true;
  }

  function onToggle() {
    if (starting) {
      stop();
      return;
    }
    if (requested === "playing" && getActualState() === "running") {
      pause();
    } else {
      play().catch(() => {});
    }
  }

  function onSoundChange() {
    const next = select.value;
    if (!Object.hasOwn(RECIPES, next)) {
      return;
    }

    const canCrossfade =
      requested === "playing" &&
      getActualState() === "running" &&
      Boolean(graph);
    if (canCrossfade) {
      if (!crossfadeTo(next)) {
        select.value = soundId;
        errorMessage = "No se pudo cambiar el sonido. Se mantiene el anterior.";
        updateUi();
        return;
      }
    } else if (graph) {
      stopGraphNow(graph);
      graph = null;
    }

    soundId = next;
    soundName.textContent = RECIPES[next].label;
    errorMessage = "";
    persist();
    updateUi();
  }

  function onVolumeInput() {
    const next = Number(volumeInput.value);
    if (!Number.isFinite(next)) {
      return;
    }
    volume = Math.min(100, Math.max(0, Math.round(next)));
    volumeInput.setAttribute("aria-valuetext", `${volume} por ciento`);
    volumeValue.textContent = `${volume} %`;
    applyVolume();
  }

  function onVolumeChange() {
    persist();
  }

  function persist() {
    ctx.storage.write(STORAGE_KEY, { sound: soundId, volume });
  }

  /* --------------------------- Arranque --------------------------- */

  select.addEventListener("change", onSoundChange);
  volumeInput.addEventListener("input", onVolumeInput);
  volumeInput.addEventListener("change", onVolumeChange);
  toggleButton.addEventListener("click", onToggle);
  stopButton.addEventListener("click", stop);

  updateUi();

  /* --------------------------- Limpieza --------------------------- */

  return function unmount() {
    if (disposed) {
      return;
    }
    disposed = true;
    generation += 1;
    starting = false;
    requested = "idle";
    clearSuspendTimer();

    if (context) {
      context.removeEventListener("statechange", onContextStateChange);
    }

    select.removeEventListener("change", onSoundChange);
    volumeInput.removeEventListener("input", onVolumeInput);
    volumeInput.removeEventListener("change", onVolumeChange);
    toggleButton.removeEventListener("click", onToggle);
    stopButton.removeEventListener("click", stop);

    stopAllGraphsImmediately();
    graph = null;

    /* `close()` no pasa por `contextQueue`: `disposed` y `context = null`
       vuelven inertes las operaciones pendientes, y encolarlo podría retrasar
       el teardown si la cola espera una promesa del navegador. */
    const audio = context;
    context = null;
    buffers = null;

    if (audio) {
      try {
        const closing = audio.close();
        if (closing && typeof closing.catch === "function") {
          closing.catch(() => {});
        }
      } catch (error) {
        /* El contexto ya estaba cerrado. */
      }
    }

    root.replaceChildren();
  };
}
