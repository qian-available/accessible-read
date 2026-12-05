(function() {
  "use strict";

  var ext = typeof chrome !== "undefined" ? chrome : (typeof browser !== "undefined" ? browser : null);
  var mediaQuery = typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  var currentMode = "system"; // "system" | "light" | "dark"
  var listeners = [];

  function normalizeMode(themeMode, darkMode) {
    if (themeMode === "light" || themeMode === "dark" || themeMode === "system") {
      return themeMode;
    }
    if (typeof darkMode === "boolean") {
      return darkMode ? "dark" : "light";
    }
    return "system";
  }

  function resolveTheme(mode) {
    if (mode === "dark") return "dark";
    if (mode === "light") return "light";
    return mediaQuery && mediaQuery.matches ? "dark" : "light";
  }

  function applyTheme(mode) {
    var normalized = normalizeMode(mode);
    currentMode = normalized;
    var resolved = resolveTheme(normalized);
    var isDark = resolved === "dark";

    if (typeof document !== "undefined") {
      if (document.documentElement) {
        document.documentElement.setAttribute("data-ra-theme", resolved);
        document.documentElement.setAttribute("data-ra-theme-mode", normalized);
      }
      if (document.body) {
        document.body.setAttribute("data-ra-theme", resolved);
        document.body.classList.toggle("dark-mode", isDark);
      }
    }

    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i]({ mode: normalized, resolved: resolved, isDark: isDark });
      } catch (err) {
        console.error("[raTheme] listener error", err);
      }
    }
    return resolved;
  }

  function syncBodyWhenReady() {
    if (typeof document === "undefined") return;
    if (document.body) {
      applyTheme(currentMode);
    } else {
      document.addEventListener("DOMContentLoaded", function() {
        applyTheme(currentMode);
        injectEditorialFonts();
      }, { once: true });
    }
  }

  function injectEditorialFonts() {}

  function loadInitialTheme() {
    // Immediate zero-flash paint using system preference before async storage resolves
    applyTheme("system");

    if (!ext || !ext.storage || !ext.storage.local) {
      syncBodyWhenReady();
      return Promise.resolve(currentMode);
    }

    return new Promise(function(resolve) {
      try {
        ext.storage.local.get(["themeMode", "darkMode"], function(items) {
          var mode = normalizeMode(items && items.themeMode, items && items.darkMode);
          applyTheme(mode);
          syncBodyWhenReady();
          resolve(mode);
        });
      } catch (err) {
        syncBodyWhenReady();
        resolve(currentMode);
      }
    });
  }

  function setMode(mode) {
    var normalized = normalizeMode(mode);
    applyTheme(normalized);

    if (!ext || !ext.storage || !ext.storage.local) {
      return Promise.resolve(normalized);
    }

    return new Promise(function(resolve) {
      if (normalized === "system") {
        ext.storage.local.set({ themeMode: "system" }, function() {
          ext.storage.local.remove(["darkMode"], function() {
            resolve(normalized);
          });
        });
      } else {
        ext.storage.local.set({
          themeMode: normalized,
          darkMode: normalized === "dark"
        }, function() {
          resolve(normalized);
        });
      }
    });
  }

  function cycleMode() {
    // Intuitive cycle: light -> dark -> system -> light (or if currently system: toggle to opposite of resolved!)
    var next;
    if (currentMode === "light") next = "dark";
    else if (currentMode === "dark") next = "system";
    else next = "light";
    return setMode(next);
  }

  function getMode() {
    return currentMode;
  }

  function getResolvedTheme() {
    return resolveTheme(currentMode);
  }

  function subscribe(fn) {
    if (typeof fn === "function") {
      listeners.push(fn);
      try {
        var resolved = resolveTheme(currentMode);
        fn({ mode: currentMode, resolved: resolved, isDark: resolved === "dark" });
      } catch (err) {
        console.error(err);
      }
    }
    return function unsubscribe() {
      var idx = listeners.indexOf(fn);
      if (idx >= 0) listeners.splice(idx, 1);
    };
  }

  // React live to OS color scheme changes when in "system" mode
  if (mediaQuery) {
    var onMediaChange = function() {
      if (currentMode === "system") {
        applyTheme("system");
      }
    };
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", onMediaChange);
    } else if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(onMediaChange);
    }
  }

  // React live to storage changes across all open extension pages
  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener(function(changes, areaName) {
      if (areaName && areaName !== "local") return;
      if ("themeMode" in changes || "darkMode" in changes) {
        ext.storage.local.get(["themeMode", "darkMode"], function(items) {
          var mode = normalizeMode(items && items.themeMode, items && items.darkMode);
          applyTheme(mode);
        });
      }
    });
  }

  // Initialize immediately
  loadInitialTheme();
  if (typeof document !== "undefined" && document.readyState !== "loading") {
    injectEditorialFonts();
  } else if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", injectEditorialFonts, { once: true });
  }

  if (typeof window !== "undefined") {
    window.raTheme = {
      getMode: getMode,
      setMode: setMode,
      cycleMode: cycleMode,
      apply: applyTheme,
      getResolvedTheme: getResolvedTheme,
      subscribe: subscribe
    };
  }
})();
