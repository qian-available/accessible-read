/* Shared native select styling for extension pages and the isolated page panel.
 * Keep the browser's keyboard, type-ahead, option groups and change events. */
(function () {
  "use strict";
  var css = `
    @supports (appearance: base-select) {
      select:not([multiple]):not([size]), select[size="1"] {
        --ra-choice-surface: var(--ra-surface, var(--surface, #fff));
        --ra-choice-ink: var(--ra-ink, var(--ink, #141413));
        --ra-choice-muted: var(--ra-ink-secondary, var(--muted, #66635c));
        --ra-choice-border: var(--ra-border-strong, var(--line, #e2dfd4));
        --ra-choice-accent: var(--ra-accent, var(--accent, #d97757));
        appearance: base-select;
        display: inline-flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-width: 0;
        max-width: 100%;
        height: auto;
        min-height: 36px;
        padding: 8px 12px;
        border: 1px solid var(--ra-choice-border);
        border-radius: 10px;
        background: var(--ra-choice-surface);
        color: var(--ra-choice-ink);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.45;
        text-align: start;
        white-space: normal;
        overflow-wrap: anywhere;
        cursor: pointer;
        transition: border-color 140ms ease, box-shadow 140ms ease;
      }
      select:not([multiple]):not([size]):is(:hover, :open), select[size="1"]:is(:hover, :open) {
        border-color: var(--ra-choice-accent);
      }
      select:not([multiple]):not([size]):focus-visible, select[size="1"]:focus-visible {
        outline: none;
        border-color: var(--ra-choice-accent);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--ra-choice-accent) 18%, transparent);
      }
      select:not([multiple]):not([size])::picker-icon, select[size="1"]::picker-icon {
        content: "";
        flex: none;
        width: 8px;
        height: 8px;
        margin: -4px 2px 0 4px;
        border-right: 1.5px solid var(--ra-choice-muted);
        border-bottom: 1.5px solid var(--ra-choice-muted);
        transform: rotate(45deg);
        transition: transform 140ms ease;
      }
      select:not([multiple]):not([size]):open::picker-icon, select[size="1"]:open::picker-icon { transform: translateY(4px) rotate(225deg); }
      select:not([multiple]):not([size])::picker(select), select[size="1"]::picker(select) {
        appearance: base-select;
        width: anchor-size(width);
        min-width: anchor-size(width);
        max-width: calc(100vw - 24px);
        max-height: min(360px, 60vh);
        margin-block: 6px;
        padding: 5px;
        border: 1px solid var(--ra-choice-border);
        border-radius: 12px;
        background: var(--ra-choice-surface);
        color: var(--ra-choice-ink);
        font: inherit;
        box-shadow: 0 8px 28px #14141324, 0 2px 5px #1414130a;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--ra-choice-border) transparent;
        overscroll-behavior: contain;
      }
      select option {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 36px;
        padding: 8px 10px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--ra-choice-ink);
        font: inherit;
        font-weight: 400;
        line-height: 1.5;
        white-space: normal;
        overflow-wrap: anywhere;
        cursor: pointer;
      }
      select option + option { margin-top: 2px; }
      select option:enabled:hover {
        background: color-mix(in srgb, var(--ra-choice-accent) 8%, var(--ra-choice-surface));
      }
      select option:checked {
        background: color-mix(in srgb, var(--ra-choice-accent) 15%, var(--ra-choice-surface));
        color: var(--ra-choice-ink);
        font-weight: 600;
      }
      select option:focus-visible {
        outline: 1px solid var(--ra-choice-accent);
        outline-offset: -1px;
        background: color-mix(in srgb, var(--ra-choice-accent) 10%, var(--ra-choice-surface));
      }
      select option::checkmark {
        order: 1;
        flex: none;
        margin-left: auto;
        color: var(--ra-choice-accent);
        font-size: 14px;
      }
      select optgroup { padding: 4px 0; }
      select optgroup + optgroup { border-top: 1px solid var(--ra-choice-border); }
      select optgroup::before {
        padding: 6px 10px;
        color: var(--ra-choice-muted);
        font-size: 11px;
        font-weight: 500;
      }
      select:disabled, select option:disabled { opacity: .5; cursor: default; }
      .ra-select-wrap:has(select)::after { content: none; }
      .ra-select-wrap .ra-select-caret { display: none; }
      @media (prefers-reduced-motion: reduce) {
        select, select::picker-icon { transition: none; }
      }
    }
  `;
  window.__readAloudSelectCss = css;
  var extensionPage = /^(chrome|moz)-extension:$/.test(location.protocol);
  // Let Escape close the native picker before the enclosing editor or panel.
  // Do not cancel the browser's default key action or intercept site controls.
  if (window.__readAloudSelectKeyHandler) document.removeEventListener("keydown", window.__readAloudSelectKeyHandler, true);
  window.__readAloudSelectKeyHandler = function (event) {
    if (event.key !== "Escape") return;
    var target = event.composedPath()[0];
    var select = target && target.closest && target.closest("select");
    if (!select || !select.matches(":open")) return;
    var root = select.getRootNode();
    if (extensionPage || root.host && root.host.matches("read-aloud-immersive-root")) event.stopImmediatePropagation();
  };
  document.addEventListener("keydown", window.__readAloudSelectKeyHandler, true);
  if (extensionPage) {
    var style = document.querySelector("style[data-ra-select-styles]") || document.createElement("style");
    style.setAttribute("data-ra-select-styles", "");
    style.textContent = css;
    if (!style.isConnected) document.head.appendChild(style);
  }
})();
