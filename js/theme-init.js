/**
 * theme-init.js — Bootstrap de tema.
 *
 * Script clásico (no módulo) cargado en <head> antes del CSS. Su único
 * propósito es fijar `data-theme` antes del primer paint para evitar el
 * destello del tema incorrecto (FOUC).
 *
 * Orden de preferencia:
 *   1. Preferencia guardada por el usuario.
 *   2. Preferencia del sistema (`prefers-color-scheme`).
 *   3. Tema claro.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "calmalab:v1:theme";
  var theme = null;

  try {
    var raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed === "light" || parsed === "dark") {
        theme = parsed;
      }
    }
  } catch (error) {
    /* localStorage puede fallar en modo privado o con permisos restringidos. */
  }

  if (!theme) {
    var query = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
    theme = query && query.matches ? "dark" : "light";
  }

  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
})();
