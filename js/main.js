/**
 * main.js — Arranque y composición de CalmaLab.
 *
 * Conecta el store, el tema, el router por hash y las actividades. El registro
 * ACTIVITIES declara qué módulos están disponibles; el router se encarga de
 * montarlos y de desmontarlos antes de cambiar de vista.
 */

import { createStore, readStorage, writeStorage } from "./state.js";
import * as ambientSound from "./activities/ambient-sound.js";
import * as breathing from "./activities/breathing.js";
import * as focusTimer from "./activities/focus-timer.js";
import * as memory from "./activities/memory.js";
import { isTheme } from "./utils.js";
import {
  announce,
  focusView,
  renderActivityView,
  renderHomeView,
  renderNav,
  renderNotFoundView,
  syncThemeToggle,
} from "./ui.js";

const THEME_KEY = "theme";

/**
 * Normaliza una entrada del registro. `available` se deriva del módulo para
 * que el render (`ui.js`) y el montaje (`main.js`) no usen fuentes distintas.
 * @param {{ id: string, name: string, description: string, icon: string, phase: number }} meta
 * @param {{ meta: object, mount: Function } | null} [module]
 * @returns {{ id: string, name: string, description: string, icon: string,
 *   phase: number, module: object | null, available: boolean }}
 */
const defineActivity = (meta, module = null) => ({
  ...meta,
  module,
  available: Boolean(module),
});

/**
 * Registro de actividades. Añadir una nueva = crear su módulo en
 * js/activities/, importarlo y pasarlo como segundo argumento de
 * `defineActivity`: eso ya la marca como disponible (ver docs/ARCHITECTURE.md).
 * Activities sin módulo se muestran como "Fase N / Próximamente".
 */
const ACTIVITIES = Object.freeze([
  defineActivity(breathing.meta, breathing),
  defineActivity(focusTimer.meta, focusTimer),
  defineActivity(ambientSound.meta, ambientSound),
  defineActivity(memory.meta, memory),
]);

const root = document.documentElement;
const nav = document.getElementById("activity-nav");
const view = document.getElementById("view");
const live = document.getElementById("live-region");
const toggle = document.getElementById("theme-toggle");
const skipLink = document.querySelector(".skip-link");
const mainContent = document.getElementById("contenido");

/** Contexto que recibe cada actividad: sin acceso directo al store global. */
const activityContext = {
  announce: (message) => announce(live, message),
  storage: { read: readStorage, write: writeStorage },
};

let activeCleanup = null;

/* --------------------------------------------------------------------------
   Tema
   -------------------------------------------------------------------------- */

const storedTheme = readStorage(THEME_KEY, null);
const initialTheme = isTheme(root.dataset.theme)
  ? root.dataset.theme
  : isTheme(storedTheme)
    ? storedTheme
    : "light";

const store = createStore({ theme: initialTheme });

store.subscribe(({ theme }) => {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  syncThemeToggle(toggle, theme);
});

syncThemeToggle(toggle, initialTheme);

toggle.addEventListener("click", () => {
  const next = store.getState().theme === "dark" ? "light" : "dark";
  store.setState({ theme: next });
  writeStorage(THEME_KEY, next);
  announce(live, next === "dark" ? "Tema oscuro activado" : "Tema claro activado");
});

/* --------------------------------------------------------------------------
   Enlace de salto
   -------------------------------------------------------------------------- */

/**
 * El router considera ruta cualquier hash (`#contenido` acabaría en «Vista no
 * encontrada»). Se cancela la navegación por defecto del enlace y se mueve el
 * foco al contenido principal; el `href` se conserva como respaldo sin JS
 * (ADR-025). Los clics con modificador mantienen el comportamiento nativo.
 * @param {MouseEvent} event
 */
function onSkipLinkClick(event) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  event.preventDefault();
  mainContent.focus();
}

if (skipLink && mainContent) {
  skipLink.addEventListener("click", onSkipLinkClick);
}

/* --------------------------------------------------------------------------
   Ciclo de vida de actividades
   -------------------------------------------------------------------------- */

/** Desmonta la actividad activa, si la hay. */
function unmountActivity() {
  const cleanup = activeCleanup;
  activeCleanup = null;
  if (typeof cleanup !== "function") {
    return;
  }
  try {
    cleanup();
  } catch (error) {
    /* Un fallo al limpiar no debe impedir montar la siguiente vista. */
    console.error("[CalmaLab] Error al desmontar la actividad:", error);
  }
}

/**
 * Monta el módulo de la actividad en su contenedor y guarda su limpieza.
 * Un fallo del módulo no rompe el router: queda registrado y se avisa a
 * lectores de pantalla por la región `aria-live` existente.
 * @param {{ module: object | null, name?: string }} activity
 */
function mountActivity(activity) {
  if (!activity.module) {
    return;
  }

  const stage = view.querySelector("[data-activity-stage]");
  if (!stage) {
    return;
  }

  try {
    activeCleanup = activity.module.mount(stage, activityContext) ?? null;
  } catch (error) {
    activeCleanup = null;
    console.error(`[CalmaLab] Error al montar "${activity.name}":`, error);
    announce(live, `${activity.name} no se pudo cargar. Prueba con otra actividad.`);
  }
}

/* --------------------------------------------------------------------------
   Router por hash
   -------------------------------------------------------------------------- */

/**
 * @param {string} hash
 * @returns {{ name: "home" } | { name: "activity", id: string }}
 */
function parseRoute(hash) {
  const path = hash.replace(/^#\/?/, "").replace(/\/+$/, "");
  if (!path) {
    return { name: "home" };
  }

  /* `#contenido` es el respaldo sin JS del enlace de salto. Si la navegación
     nativa llega con ese fragmento (abrir en pestaña nueva, modificadores o
     apertura manual), debe mostrar la portada y no la vista 404 (ADR-025). */
  if (path === "contenido") {
    return { name: "home" };
  }

  let id = path;
  try {
    id = decodeURIComponent(path);
  } catch (error) {
    /* Hash malformado: se usa tal cual y acabará en "no encontrada". */
  }
  return { name: "activity", id };
}

function resolveRoute() {
  const route = parseRoute(window.location.hash);
  if (route.name === "home") {
    return { home: true, activeId: null, activity: null };
  }

  const activity = ACTIVITIES.find((item) => item.id === route.id) ?? null;
  return {
    home: false,
    activeId: activity ? activity.id : null,
    activity,
  };
}

/**
 * @param {{ moveFocus?: boolean }} [options]
 */
function render({ moveFocus = false } = {}) {
  const { home, activeId, activity } = resolveRoute();

  unmountActivity();
  renderNav(nav, ACTIVITIES, { home, activeId });

  if (home) {
    view.replaceChildren(renderHomeView(ACTIVITIES));
    document.title = "CalmaLab — Laboratorio de calma";
  } else if (activity) {
    view.replaceChildren(renderActivityView(activity));
    document.title = `CalmaLab — ${activity.name}`;
    mountActivity(activity);
  } else {
    view.replaceChildren(renderNotFoundView());
    document.title = "CalmaLab — Vista no encontrada";
  }

  if (moveFocus) {
    focusView(view);
    if (home) {
      announce(live, "Inicio");
    } else if (activity) {
      announce(
        live,
        activity.available
          ? activity.name
          : `${activity.name}. Próximamente en la fase ${activity.phase}.`
      );
    } else {
      announce(live, "Vista no encontrada");
    }
  }
}

window.addEventListener("hashchange", () => render({ moveFocus: true }));
window.addEventListener("pagehide", unmountActivity);

/* Restaurar la vista si el navegador recupera la página desde bfcache:
   `pagehide` ya desmontó la actividad y no hay `hashchange` ni recarga. */
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    render();
  }
});

render();
