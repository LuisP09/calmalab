/**
 * ui.js — Renderizado del DOM.
 *
 * Construye nodos con createElement y textContent. No accede a localStorage
 * ni decide reglas de negocio: recibe datos y los pinta.
 */

import { clsx } from "./utils.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Crea un elemento con clase y texto opcionales.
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
 * Referencia un icono del sprite SVG local de index.html.
 * @param {string} name
 * @param {string} [extraClass]
 * @returns {SVGSVGElement}
 */
export function createIcon(name, extraClass) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", clsx("icon", extraClass));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

/**
 * Crea un enlace de navegación.
 * @param {{ href: string, icon: string, label: string, active: boolean }} options
 */
function createNavLink({ href, icon, label, active }) {
  const link = el("a", "nav-link");
  link.href = href;
  if (active) {
    link.setAttribute("aria-current", "page");
  }
  link.append(createIcon(icon), document.createTextNode(label));
  return link;
}

/**
 * Pinta la navegación de actividades.
 * @param {HTMLElement} nav
 * @param {Array<{ id: string, name: string, icon: string }>} activities
 * @param {{ home: boolean, activeId: string | null }} state
 */
export function renderNav(nav, activities, { home, activeId }) {
  const links = [
    createNavLink({ href: "#/", icon: "home", label: "Inicio", active: home }),
    ...activities.map((activity) =>
      createNavLink({
        href: `#/${activity.id}`,
        icon: activity.icon,
        label: activity.name,
        active: activity.id === activeId,
      })
    ),
  ];
  nav.replaceChildren(...links);
}

/**
 * Tarjeta de una actividad en la portada.
 * @param {{ id: string, name: string, description: string, icon: string, phase: number, available: boolean }} activity
 */
function createActivityCard(activity) {
  const item = el("li");
  const card = el("a", "card");
  card.href = `#/${activity.id}`;

  const top = el("div", "card__top");
  const iconWrap = el("span", "card__icon-wrap");
  iconWrap.append(createIcon(activity.icon));

  const badge = el(
    "span",
    clsx("badge", activity.available && "badge--available"),
    activity.available ? "Disponible" : `Fase ${activity.phase}`
  );
  top.append(iconWrap, badge);

  const cta = el("span", "card__cta");
  cta.append(
    document.createTextNode(activity.available ? "Empezar" : "Ver actividad"),
    createIcon("arrow-right")
  );

  card.append(
    top,
    el("span", "card__title", activity.name),
    el("span", "card__text", activity.description),
    cta
  );
  item.append(card);
  return item;
}

/**
 * Vista de portada.
 * @param {Array<object>} activities
 * @returns {HTMLElement}
 */
export function renderHomeView(activities) {
  const fragment = document.createDocumentFragment();
  const availableCount = activities.filter((activity) => activity.available).length;
  const plannedCount = activities.length - availableCount;

  const hero = el("section", "hero");
  hero.append(
    el("p", "eyebrow", "Laboratorio de calma"),
    el("h1", "", "CalmaLab"),
    el(
      "p",
      "hero__lead",
      "Actividades breves para bajar el ritmo, respirar mejor y recuperar la concentración. Sin cuentas, sin prisas y sin conexión."
    )
  );

  const list = el("section");
  list.setAttribute("aria-labelledby", "activities-title");

  const summary =
    plannedCount === 0
      ? "Todas disponibles"
      : availableCount === 0
        ? `${plannedCount} en preparación`
        : `${availableCount} disponible${availableCount === 1 ? "" : "s"} · ${plannedCount} en preparación`;

  const head = el("div", "section-head");
  head.append(el("h2", "", "Actividades"), el("p", "section-head__note", summary));
  head.querySelector("h2").id = "activities-title";

  const grid = el("ul", "card-grid");
  grid.append(...activities.map(createActivityCard));

  list.append(head, grid);

  const note = el("aside", "panel panel--note");
  if (availableCount > 0) {
    note.append(
      el(
        "h2",
        "",
        availableCount === 1
          ? "1 actividad disponible"
          : `${availableCount} actividades disponibles`
      ),
      el(
        "p",
        "panel__text",
        plannedCount === 0
          ? "Todas las actividades están disponibles. Cada una guarda solo sus preferencias o récords en este navegador."
          : "Las actividades marcadas como «Disponible» ya se pueden usar. El resto se añadirá en las siguientes fases, una por entrega."
      )
    );
  } else {
    note.append(
      el("h2", "", "Laboratorio en construcción"),
      el(
        "p",
        "panel__text",
        "La estructura, la navegación y el tema claro/oscuro ya funcionan. Cada actividad se añadirá en su propia fase."
      )
    );
  }

  fragment.append(hero, list, note);
  return fragment;
}

/**
 * Vista de una actividad. Si está disponible incluye un contenedor para
 * montarla; si no, muestra el aviso de "próximamente".
 * @param {{ name: string, description: string, icon: string, phase: number, available: boolean }} activity
 * @returns {HTMLElement}
 */
export function renderActivityView(activity) {
  const section = el("section", "activity-view");

  const back = el("a", "back-link");
  back.href = "#/";
  back.append(createIcon("arrow-left"), document.createTextNode("Volver al inicio"));

  const head = el("div", "activity-head");
  head.append(
    el("p", "eyebrow", "Actividad"),
    el("h1", "", activity.name),
    el("p", "panel__text", activity.description)
  );

  section.append(back, head);

  if (activity.available) {
    const stage = el("div", "activity-stage");
    stage.setAttribute("data-activity-stage", activity.id);
    section.append(stage);
    return section;
  }

  const panel = el("div", "panel panel--empty");
  const iconWrap = el("span", "panel__icon-wrap");
  iconWrap.append(createIcon(activity.icon));
  panel.append(
    iconWrap,
    el("h2", "", "Próximamente"),
    el(
      "p",
      "panel__text",
      `Esta actividad se implementará en la fase ${activity.phase}. Mientras tanto, puedes explorar el resto del laboratorio.`
    )
  );

  section.append(panel);
  return section;
}

/**
 * Vista para rutas desconocidas.
 * @returns {HTMLElement}
 */
export function renderNotFoundView() {
  const section = el("section", "activity-view");

  const head = el("div", "activity-head");
  head.append(
    el("p", "eyebrow", "Error"),
    el("h1", "", "Vista no encontrada"),
    el(
      "p",
      "panel__text",
      "La dirección no corresponde a ninguna actividad de CalmaLab. Vuelve al inicio para continuar."
    )
  );

  const back = el("a", "back-link");
  back.href = "#/";
  back.append(createIcon("arrow-left"), document.createTextNode("Volver al inicio"));

  section.append(head, back);
  return section;
}

/**
 * Sincroniza el estado visual y accesible del conmutador de tema.
 *
 * La etiqueta accesible es fija ("Tema oscuro") y el estado se comunica con
 * `aria-pressed`; así el lector de pantalla no recibe una etiqueta de acción
 * contradictoria con el estado del botón.
 * @param {HTMLButtonElement} button
 * @param {"light" | "dark"} theme
 */
export function syncThemeToggle(button, theme) {
  const isDark = theme === "dark";
  button.setAttribute("aria-pressed", String(isDark));
  button.setAttribute("aria-label", "Tema oscuro");
  button.title = "Cambiar tema";
}

/**
 * Anuncia un mensaje a lectores de pantalla sin mover el foco.
 * @param {HTMLElement} region
 * @param {string} message
 */
export function announce(region, message) {
  region.textContent = "";
  window.requestAnimationFrame(() => {
    region.textContent = message;
  });
}

/**
 * Mueve el foco al título de la vista para lectores de pantalla y teclado.
 * @param {HTMLElement} container
 */
export function focusView(container) {
  const heading = container.querySelector("h1");
  if (!heading) {
    return;
  }
  heading.setAttribute("tabindex", "-1");
  heading.focus();
}
