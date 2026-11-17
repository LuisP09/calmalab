/**
 * memory.js — Juego de concentración.
 *
 * Encuentra las parejas en un tablero de 4×4 o 4×6. Las cartas ocultas no
 * exponen su símbolo en el DOM ni en la etiqueta accesible: el icono y el
 * nombre se añaden solo al descubrir la carta y se retiran al ocultarla.
 */

export const meta = {
  id: "memory",
  name: "Juego de concentración",
  description:
    "Encuentra las parejas con calma y entrena la memoria a corto plazo.",
  icon: "grid",
  phase: 5,
};

const STORAGE_KEY = "activity:memory";
const FLIP_BACK_MS = 900;
const COLUMNS = 4;
const DEFAULT_BOARD = "4x4";

const BOARDS = Object.freeze({
  "4x4": { id: "4x4", label: "4 × 4", rows: 4, pairs: 8 },
  "4x6": { id: "4x6", label: "4 × 6", rows: 6, pairs: 12 },
});

const SYMBOLS = Object.freeze([
  { id: "lotus", label: "Loto" },
  { id: "wind", label: "Viento" },
  { id: "waves", label: "Olas" },
  { id: "moon", label: "Luna" },
  { id: "sun", label: "Sol" },
  { id: "leaf", label: "Hoja" },
  { id: "cloud", label: "Nube" },
  { id: "star", label: "Estrella" },
  { id: "drop", label: "Gota" },
  { id: "mountain", label: "Montaña" },
  { id: "flower", label: "Flor" },
  { id: "snowflake", label: "Copo de nieve" },
]);

const SVG_NS = "http://www.w3.org/2000/svg";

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
 * @param {unknown} value
 * @returns {boolean}
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Baraja en sitio con Fisher–Yates.
 * @template T
 * @param {T[]} items
 * @returns {T[]}
 */
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Un récord válido no puede tener menos movimientos que parejas ni ser
 * absurdamente grande (protege la interfaz de datos corruptos).
 * @param {unknown} value
 * @param {number} pairs
 * @returns {{ moves: number } | null}
 */
function sanitizeRecord(value, pairs) {
  if (!isObject(value)) {
    return null;
  }
  const moves = value.moves;
  if (!Number.isInteger(moves) || moves < pairs || moves > 9999) {
    return null;
  }
  return { moves };
}

/**
 * @param {unknown} stored
 * @returns {{ board: string, records: Record<string, { moves: number }> }}
 */
function readState(stored) {
  const source = isObject(stored) ? stored : {};
  const board = Object.hasOwn(BOARDS, source.board) ? source.board : DEFAULT_BOARD;
  const rawRecords = isObject(source.records) ? source.records : {};
  const records = {};
  for (const id of Object.keys(BOARDS)) {
    const record = sanitizeRecord(rawRecords[id], BOARDS[id].pairs);
    if (record) {
      records[id] = record;
    }
  }
  return { board, records };
}

/**
 * Crea el icono del símbolo. Solo se llama cuando la carta está descubierta.
 * @param {string} symbolId
 * @returns {SVGSVGElement}
 */
function createSymbolIcon(symbolId) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon memory__icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#icon-${symbolId}`);
  svg.append(use);
  return svg;
}

/**
 * @param {number} row
 * @param {number} column
 * @returns {string}
 */
function hiddenLabel(row, column) {
  return `Carta oculta, fila ${row + 1}, columna ${column + 1}`;
}

/**
 * @param {HTMLElement} root
 * @param {{ announce: (message: string) => void,
 *   storage: { read: Function, write: Function } }} ctx
 * @returns {() => void}
 */
export function mount(root, ctx) {
  root.replaceChildren();

  const saved = readState(ctx.storage.read(STORAGE_KEY, null));
  const store = { board: saved.board, records: saved.records };

  let deck = [];
  let cardNodes = [];
  const matched = new Set();
  let activeIndex = 0;
  let phase = "playing"; // playing | resolving | won
  let firstIndex = null;
  let secondIndex = null;
  let moves = 0;
  let disposed = false;
  let generation = 0;
  let flipTimer = 0;

  /* ------------------------------ DOM ------------------------------ */

  const wrapper = el("div", "memory");

  const intro = el(
    "p",
    "memory__intro",
    "Encuentra todas las parejas. Las cartas ocultas no muestran su símbolo."
  );

  const controls = el("div", "memory__controls");

  const boardField = el("div", "field");
  const boardLabel = el("label", "field__label", "Tablero");
  boardLabel.htmlFor = "memory-board";
  const boardSelect = el("select", "field__select");
  boardSelect.id = "memory-board";
  for (const boardDef of Object.values(BOARDS)) {
    const option = el(
      "option",
      undefined,
      `${boardDef.label} · ${boardDef.pairs} parejas`
    );
    option.value = boardDef.id;
    boardSelect.append(option);
  }
  boardSelect.value = store.board;
  boardField.append(boardLabel, boardSelect);

  const newGameButton = el("button", "btn btn--primary", "Nueva partida");
  newGameButton.type = "button";

  controls.append(boardField, newGameButton);

  const stats = el("div", "memory__stats");
  const movesText = el("p", "memory__stat");
  const recordText = el("p", "memory__stat");
  stats.append(movesText, recordText);

  const status = el("p", "memory__status", "Listo para jugar.");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("aria-atomic", "true");

  const board = el("div", "memory__board");
  board.dataset.board = store.board;
  board.dataset.phase = phase;
  board.setAttribute("role", "group");
  board.setAttribute("aria-label", "Cartas del juego de concentración");
  board.setAttribute("aria-describedby", "memory-help");

  const help = el(
    "p",
    "memory__help",
    "Con el teclado: flechas para moverte, Inicio y Fin para los extremos de " +
      "la fila, y Enter o Espacio para girar una carta. Tab sale del tablero."
  );
  help.id = "memory-help";

  wrapper.append(intro, controls, stats, status, board, help);
  root.append(wrapper);

  /* ---------------------------- Utilidades ---------------------------- */

  function boardDefinition() {
    return BOARDS[store.board];
  }

  /**
   * Convierte un valor de `data-index` en un índice de carta válido.
   * Centraliza la comprobación de activación, clic, foco y teclado.
   * @param {unknown} value
   * @returns {number | null} índice válido o `null`
   */
  function toCardIndex(value) {
    if (typeof value !== "string" && typeof value !== "number") {
      return null;
    }
    if (typeof value === "string" && value.trim() === "") {
      return null;
    }
    const index = Number(value);
    return Number.isInteger(index) && index >= 0 && index < deck.length
      ? index
      : null;
  }

  /** @returns {boolean} true si el récord se pudo guardar */
  function persist() {
    return ctx.storage.write(STORAGE_KEY, store);
  }

  function paintStats() {
    movesText.textContent = `Movimientos: ${moves}`;
    const record = store.records[store.board];
    recordText.textContent = record
      ? `Récord de ${boardDefinition().label}: ${record.moves} movimientos`
      : `Récord de ${boardDefinition().label}: sin registrar`;
  }

  function setStatus(message) {
    status.textContent = message;
  }

  function setPhase(next) {
    phase = next;
    board.dataset.phase = next;
  }

  /**
   * @param {string} boardId
   * @returns {{ pairId: string, label: string, icon: string }[]}
   */
  function buildDeck(boardId) {
    const { pairs } = BOARDS[boardId];
    const pool = shuffle(SYMBOLS.slice());
    const cards = [];
    for (const symbol of pool.slice(0, pairs)) {
      cards.push({ pairId: symbol.id, label: symbol.label, icon: symbol.id });
      cards.push({ pairId: symbol.id, label: symbol.label, icon: symbol.id });
    }
    return shuffle(cards);
  }

  /* ------------------------------ Cartas ------------------------------ */

  function positionOf(index) {
    return { row: Math.floor(index / COLUMNS), column: index % COLUMNS };
  }

  function cardState(index) {
    if (matched.has(index)) {
      return "matched";
    }
    return index === firstIndex || index === secondIndex ? "revealed" : "hidden";
  }

  /**
   * Actualiza una carta existente sin reconstruir el tablero. Al ocultarla se
   * vacía su contenido y la etiqueta vuelve a ser genérica.
   * @param {number} index
   */
  function renderCard(index) {
    const node = cardNodes[index];
    const card = deck[index];
    if (!node || !card) {
      return;
    }

    const state = cardState(index);
    const { row, column } = positionOf(index);
    node.classList.toggle("is-revealed", state !== "hidden");
    node.classList.toggle("is-matched", state === "matched");
    node.replaceChildren();

    if (state === "hidden") {
      node.setAttribute("aria-label", hiddenLabel(row, column));
      return;
    }

    node.append(createSymbolIcon(card.icon));
    const label =
      state === "matched"
        ? `${card.label}, emparejada, fila ${row + 1}, columna ${column + 1}`
        : `${card.label}, fila ${row + 1}, columna ${column + 1}`;
    node.setAttribute("aria-label", label);
  }

  /**
   * Crea el botón de una carta oculta. No incluye símbolo ni pista alguna.
   * @param {number} index
   * @returns {HTMLButtonElement}
   */
  function createCardNode(index) {
    const node = el("button", "memory__card");
    node.type = "button";
    node.dataset.index = String(index);
    node.tabIndex = index === activeIndex ? 0 : -1;
    const { row, column } = positionOf(index);
    node.setAttribute("aria-label", hiddenLabel(row, column));
    return node;
  }

  function updateTabStops() {
    cardNodes.forEach((node, index) => {
      node.tabIndex = index === activeIndex ? 0 : -1;
    });
  }

  /* ------------------------------ Partida ----------------------------- */

  /**
   * Inicia una partida nueva e invalida cualquier callback pendiente.
   * @param {string} [message]
   */
  function startNewGame(message) {
    generation += 1;
    window.clearTimeout(flipTimer);
    flipTimer = 0;
    setPhase("playing");
    firstIndex = null;
    secondIndex = null;
    moves = 0;
    matched.clear();
    deck = buildDeck(store.board);
    activeIndex = 0;
    cardNodes = deck.map((_card, index) => createCardNode(index));
    board.dataset.board = store.board;
    board.replaceChildren(...cardNodes);
    paintStats();
    setStatus(
      message ??
        `Nueva partida de ${boardDefinition().label} con ` +
          `${boardDefinition().pairs} parejas.`
    );
  }

  /**
   * @param {number} index
   */
  function activate(index) {
    if (toCardIndex(index) === null || disposed || phase !== "playing") {
      return;
    }
    if (matched.has(index) || index === firstIndex || index === secondIndex) {
      return;
    }

    if (firstIndex === null) {
      firstIndex = index;
      renderCard(index);
      const { row, column } = positionOf(index);
      setStatus(
        `${deck[index].label}, fila ${row + 1}, columna ${column + 1}.`
      );
      return;
    }

    secondIndex = index;
    renderCard(index);
    moves += 1;
    paintStats();

    const first = deck[firstIndex];
    const second = deck[index];

    if (first.pairId === second.pairId) {
      matched.add(firstIndex);
      matched.add(index);
      renderCard(firstIndex);
      renderCard(index);
      firstIndex = null;
      secondIndex = null;
      setStatus(
        `Pareja de ${first.label} encontrada. ` +
          `${matched.size / 2} de ${boardDefinition().pairs} parejas.`
      );
      checkWin();
      return;
    }

    setPhase("resolving");
    setStatus(
      `No coinciden: ${first.label} y ${second.label}. ` +
        "Se ocultarán en un momento."
    );
    scheduleFlipBack();
  }

  function checkWin() {
    if (matched.size !== deck.length) {
      return;
    }

    setPhase("won");
    const definition = boardDefinition();
    const previous = store.records[store.board];
    const isRecord = !previous || moves < previous.moves;
    let saved = true;

    if (isRecord) {
      store.records[store.board] = { moves };
      saved = persist();
      paintStats();
    }

    setStatus(
      `¡Has encontrado las ${definition.pairs} parejas en ${moves} movimientos! ` +
        (isRecord
          ? saved
            ? "Nuevo récord."
            : "Nuevo récord, pero no se pudo guardar en este navegador."
          : `Récord actual: ${store.records[store.board].moves}.`)
    );
  }

  function scheduleFlipBack() {
    const scheduledFor = generation;
    window.clearTimeout(flipTimer);
    flipTimer = window.setTimeout(() => {
      flipTimer = 0;
      if (disposed || scheduledFor !== generation || phase !== "resolving") {
        return;
      }
      const first = firstIndex;
      const second = secondIndex;
      firstIndex = null;
      secondIndex = null;
      setPhase("playing");
      if (first !== null) {
        renderCard(first);
      }
      if (second !== null) {
        renderCard(second);
      }
      setStatus("Las cartas se han vuelto a ocultar. Sigue buscando parejas.");
    }, FLIP_BACK_MS);
  }

  /* ------------------------------ Eventos ----------------------------- */

  function onBoardClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest("button[data-index]");
    if (!button || !board.contains(button)) {
      return;
    }
    const index = toCardIndex(button.dataset.index);
    if (index === null) {
      return;
    }
    // Sincroniza el punto de tabulación con la carta clicada sin mover el foco:
    // algunos navegadores no enfocan un botón al pulsarlo con el ratón.
    activeIndex = index;
    updateTabStops();
    activate(index);
  }

  function onBoardFocusIn(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const index = toCardIndex(target.dataset.index);
    if (index === null || index === activeIndex) {
      return;
    }
    activeIndex = index;
    updateTabStops();
  }

  function onBoardKeyDown(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const index = toCardIndex(target.dataset.index);
    if (index === null) {
      return;
    }

    const row = Math.floor(index / COLUMNS);
    const column = index % COLUMNS;
    let next = index;

    switch (event.key) {
      case "ArrowLeft":
        next = column > 0 ? index - 1 : index;
        break;
      case "ArrowRight":
        next =
          column < COLUMNS - 1 && index + 1 < deck.length ? index + 1 : index;
        break;
      case "ArrowUp":
        next = index - COLUMNS >= 0 ? index - COLUMNS : index;
        break;
      case "ArrowDown":
        next = index + COLUMNS < deck.length ? index + COLUMNS : index;
        break;
      case "Home":
        next = row * COLUMNS;
        break;
      case "End":
        next = Math.min(deck.length - 1, row * COLUMNS + COLUMNS - 1);
        break;
      default:
        return;
    }

    event.preventDefault();
    if (next === index) {
      return;
    }
    activeIndex = next;
    updateTabStops();
    cardNodes[next].focus();
  }

  function onBoardChange() {
    if (Object.hasOwn(BOARDS, boardSelect.value)) {
      store.board = boardSelect.value;
    }
    const saved = persist();
    const message =
      `Tablero ${boardDefinition().label} seleccionado. ` +
      `Nueva partida con ${boardDefinition().pairs} parejas.`;
    startNewGame(
      saved
        ? message
        : `${message} No se pudo guardar la preferencia de tablero en este navegador.`
    );
  }

  function onNewGame() {
    startNewGame();
  }

  /* ------------------------------ Arranque ---------------------------- */

  board.addEventListener("click", onBoardClick);
  board.addEventListener("keydown", onBoardKeyDown);
  board.addEventListener("focusin", onBoardFocusIn);
  boardSelect.addEventListener("change", onBoardChange);
  newGameButton.addEventListener("click", onNewGame);

  startNewGame(
    `Partida de ${boardDefinition().label} con ` +
      `${boardDefinition().pairs} parejas.`
  );

  /* ------------------------------ Limpieza ---------------------------- */

  return function unmount() {
    disposed = true;
    generation += 1;
    window.clearTimeout(flipTimer);
    flipTimer = 0;
    board.removeEventListener("click", onBoardClick);
    board.removeEventListener("keydown", onBoardKeyDown);
    board.removeEventListener("focusin", onBoardFocusIn);
    boardSelect.removeEventListener("change", onBoardChange);
    newGameButton.removeEventListener("click", onNewGame);
    cardNodes = [];
    root.replaceChildren();
  };
}
