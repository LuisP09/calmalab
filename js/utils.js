/**
 * utils.js — Funciones puras y reutilizables.
 *
 * Regla: sin efectos secundarios ni acceso a APIs del navegador.
 */

/**
 * Une nombres de clase descartando valores falsy.
 * @param {...(string | false | null | undefined)} values
 * @returns {string}
 */
export function clsx(...values) {
  return values.filter(Boolean).join(" ");
}

/**
 * Comparación superficial de dos objetos planos.
 * @param {Record<string, unknown>} a
 * @param {Record<string, unknown>} b
 * @returns {boolean}
 */
export function shallowEqual(a, b) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every((key) => Object.is(a[key], b[key]));
}

/**
 * Comprueba que un valor sea un tema válido.
 * @param {unknown} value
 * @returns {value is "light" | "dark"}
 */
export function isTheme(value) {
  return value === "light" || value === "dark";
}
