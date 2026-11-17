/**
 * state.js — Estado de la aplicación y persistencia.
 *
 * No toca el DOM. La persistencia es "best effort": si localStorage no está
 * disponible (modo privado, cuota, permisos), la app sigue funcionando en
 * memoria sin lanzar errores.
 */

import { shallowEqual } from "./utils.js";

const STORAGE_PREFIX = "calmalab:v1:";

/**
 * Lee y deserializa una entrada de localStorage.
 * @param {string} key  clave sin prefijo
 * @param {unknown} fallback  valor devuelto si no existe o es inválido
 * @returns {unknown}
 */
export function readStorage(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

/**
 * Serializa y guarda un valor en localStorage.
 * @param {string} key  clave sin prefijo
 * @param {unknown} value
 * @returns {boolean} true si se guardó correctamente
 */
export function writeStorage(key, value) {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Crea un store mínimo con suscripciones.
 * @template {Record<string, unknown>} T
 * @param {T} initialState
 */
export function createStore(initialState) {
  let state = { ...initialState };
  const listeners = new Set();

  return {
    /** @returns {T} copia del estado actual */
    getState() {
      return { ...state };
    },

    /**
     * Fusiona un parche y notifica solo si algo cambió.
     * @param {Partial<T>} patch
     */
    setState(patch) {
      const next = { ...state, ...patch };
      if (shallowEqual(state, next)) {
        return;
      }
      state = next;
      listeners.forEach((listener) => listener(state));
    },

    /**
     * Suscribe un listener a los cambios de estado.
     * @param {(state: T) => void} listener
     * @returns {() => void} cancelación de la suscripción
     */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
