// Reader mode styles, applied inside the overlay's shadow root.
// Restyled in Anthropic Editorial Brand Aesthetic (Warm Paper / Deep Charcoal / Terracotta).
var readAloudReaderCss = `
.ra-root {
  all: initial;
  display: block;
  position: absolute;
  inset: 0;
  --bg: #f1efe7;
  --page: #faf9f5;
  --page-border: #e2dfd4;
  --text: #141413;
  --byline: #6f6d66;
  --divider: #b0aea5;
  --rule: #e8e6dc;
  --link: #d97757;
  --accent: #d97757;
  --accent-hover: #c56546;
  --chunk: rgba(217, 119, 87, 0.16);
  --mark: rgba(217, 119, 87, 0.34);
  --chunk-hover: rgba(20, 20, 19, 0.04);
  --serif: "Lora", "ReadAloud Reader Serif", "Songti SC", "Noto Serif SC", "Source Han Serif SC", Georgia, serif;
  --sans: "Poppins", "ReadAloud Reader Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  color: var(--text);
  font-family: var(--serif);
  font-size: 16px;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
  -webkit-text-size-adjust: 100%;
}
.ra-root.theme-dark {
  --bg: #141413;
  --page: #1c1b19;
  --page-border: rgba(250, 249, 245, 0.08);
  --text: #faf9f5;
  --byline: #b0aea5;
  --divider: #6f6d66;
  --rule: rgba(250, 249, 245, 0.10);
  --link: #e38667;
  --accent: #d97757;
  --accent-hover: #e38667;
  --chunk: rgba(217, 119, 87, 0.22);
  --mark: rgba(217, 119, 87, 0.42);
  --chunk-hover: rgba(250, 249, 245, 0.05);
  color-scheme: dark;
}
.ra-root *, .ra-root *::before, .ra-root *::after {
  box-sizing: border-box;
}

/* page */
.ra-scroller {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--bg);
  outline: none;
}
.ra-root.minimized {
  /* "all: initial" resets the host's pointer-events: none; let the page receive input around the control bar */
  pointer-events: none;
}
.ra-root.minimized .ra-scroller {
  display: none;
}
.ra-page {
  max-width: 900px;
  min-height: 100%;
  margin: 0 auto;
  padding: 68px 24px 150px;
  background: var(--page);
  border: 1px solid var(--page-border);
  border-top: none;
  border-bottom: none;
  box-shadow: 0 0 40px rgba(20, 20, 19, 0.04);
}
.ra-column {
  margin: 0 auto;
  max-width: 680px;
}
.size-small .ra-column { max-width: 580px; }
.size-large .ra-column { max-width: 780px; }

/* header */
.ra-site {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--sans);
  font-weight: 600;
  font-size: 12.5px;
  letter-spacing: 0.02em;
  color: var(--byline);
}
.size-large .ra-site { font-size: 14px; }
.ra-site img {
  width: 16px;
  height: 16px;
  border-radius: 3px;
}
.ra-title {
  display: block;
  margin: 20px 0 16px;
  font-family: var(--serif);
  font-weight: 600;
  font-size: 40px;
  line-height: 1.2;
  letter-spacing: -0.02em;
  color: var(--text);
}
.size-small .ra-title { margin: 16px 0 14px; font-size: 32px; line-height: 1.22; }
.size-large .ra-title { margin: 16px 0 22px; font-size: 46px; line-height: 1.18; }
.ra-byline {
  margin: 0 0 28px;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--rule);
  font-family: var(--sans);
  font-weight: 500;
  font-size: 13.5px;
  color: var(--byline);
}
.size-small .ra-byline { margin-bottom: 20px; font-size: 12px; }
.size-large .ra-byline { padding-bottom: 24px; font-size: 16px; }
.ra-byline .ra-divider {
  margin: 0 8px;
  font-weight: 400;
  color: var(--divider);
}

/* body */
.ra-body {
  font-size: 20px;
  line-height: 1.82;
}
.size-small .ra-body { font-size: 17px; line-height: 1.78; }
.size-large .ra-body { font-size: 25px; line-height: 1.75; }
.type-sans .ra-title, .type-sans .ra-body {
  font-family: var(--sans);
}
.ra-body p {
  margin: 0 0 1.15em;
  overflow-wrap: break-word;
}
.ra-placeholder {
  font-family: var(--sans);
  font-size: 15px;
  color: var(--byline);
}
.ra-chunk, .ra-chunk mark {
  padding: 0.14em 0.08em;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
.ra-chunk {
  border-radius: 5px;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.ra-root.is-source .ra-chunk {
  cursor: pointer;
}
.ra-root.is-source .ra-chunk:hover {
  background-color: var(--chunk-hover);
}
.ra-root.is-source .ra-chunk.active {
  background-color: var(--chunk);
}
.ra-chunk mark {
  color: inherit;
  background-color: var(--mark);
  border-radius: 4px;
}

/* error */
.ra-error {
  position: fixed;
  left: 50%;
  bottom: 88px;
  transform: translateX(-50%);
  width: max-content;
  max-width: min(560px, calc(100% - 32px));
  padding: 11px 16px;
  border-radius: 12px;
  background: #faf9f5;
  color: #141413;
  border: 1px solid rgba(217, 119, 87, 0.45);
  box-shadow: 0 10px 28px rgba(20, 20, 19, 0.22);
  font-family: var(--sans);
  font-size: 13.5px;
  line-height: 1.5;
  pointer-events: auto;
}
.ra-root.theme-dark .ra-error {
  background: #252420;
  color: #faf9f5;
  border-color: rgba(217, 119, 87, 0.5);
}
.ra-error[hidden] {
  display: none;
}
.ra-error a {
  color: var(--accent);
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}

/* control bar */
.ra-bar {
  position: fixed;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 3px;
  max-width: calc(100% - 24px);
  padding: 6px 9px;
  border-radius: 999px;
  background: rgba(24, 23, 21, 0.95);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(250, 249, 245, 0.12);
  color: #faf9f5;
  box-shadow: 0 12px 32px rgba(20, 20, 19, 0.36);
  font-family: var(--sans);
  font-size: 13px;
  line-height: 1;
  pointer-events: auto;
  user-select: none;
}
.ra-bar button, .ra-menu button {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.ra-bar button {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: inherit;
  transition: background-color 150ms ease, transform 110ms ease;
}
.ra-bar button:hover { background: rgba(250, 249, 245, 0.12); }
.ra-bar button:active { transform: scale(0.95); }
.ra-bar button:focus-visible, .ra-menu button:focus-visible {
  outline: 2px solid #d97757;
  outline-offset: 2px;
}
.ra-bar button[hidden] { display: none; }
.ra-bar button.ra-primary {
  width: 40px;
  height: 40px;
  background: #d97757;
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(217, 119, 87, 0.36);
}
.ra-bar button.ra-primary:hover { background: #e38667; }
.ra-bar svg {
  width: 21px;
  height: 21px;
  fill: currentColor;
}
.ra-bar .ra-text-button {
  font-family: var(--serif);
  font-size: 17px;
  font-weight: 600;
}
.ra-loading {
  flex: none;
  width: 40px;
  height: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.ra-loading[hidden] { display: none; }
.ra-loading::after {
  content: "";
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2.5px solid rgba(250, 249, 245, 0.22);
  border-top-color: #d97757;
  animation: ra-spin 0.85s linear infinite;
}
@keyframes ra-spin { to { transform: rotate(360deg); } }
.ra-status {
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 260px;
  padding: 0 10px;
  white-space: nowrap;
  color: #b0aea5;
}
.ra-status[hidden], .ra-voice[hidden] { display: none; }
.ra-voice {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #faf9f5;
  font-weight: 500;
}
.ra-progress { flex: none; white-space: pre; }
.ra-sep {
  flex: none;
  width: 1px;
  height: 22px;
  margin: 0 4px;
  background: rgba(250, 249, 245, 0.16);
}
@media (max-width: 560px) {
  .ra-status { display: none; }
}

/* display menu */
.ra-menu {
  position: fixed;
  left: 50%;
  bottom: 84px;
  transform: translateX(-50%);
  display: grid;
  grid-template-columns: auto auto;
  align-items: center;
  gap: 10px 16px;
  padding: 15px 18px;
  border-radius: 16px;
  background: rgba(24, 23, 21, 0.97);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(250, 249, 245, 0.12);
  color: #faf9f5;
  box-shadow: 0 14px 36px rgba(20, 20, 19, 0.42);
  font-family: var(--sans);
  font-size: 13px;
  pointer-events: auto;
}
.ra-menu[hidden] { display: none; }
.ra-menu .ra-group {
  justify-self: start;
  display: flex;
  padding: 3px;
  gap: 2px;
  border-radius: 10px;
  background: #141413;
  border: 1px solid rgba(250, 249, 245, 0.08);
}
.ra-menu .ra-group button {
  min-width: 64px;
  height: 29px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: #b0aea5;
  transition: background-color 150ms ease, color 150ms ease;
}
.ra-menu .ra-group button:hover { color: #faf9f5; }
.ra-menu .ra-group button.selected {
  background: #d97757;
  color: #ffffff;
  cursor: default;
}

.ra-bar button.ra-speed-button {
  width: 52px;
  border-radius: 18px;
  font-family: var(--sans);
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.ra-bar button:disabled, .ra-speed-options button:disabled {
  opacity: 0.45;
  cursor: default;
}
.ra-bar button.ra-speed-button[aria-expanded="true"] { background: rgba(250, 249, 245, 0.14); }
@media (max-width: 400px) {
  .ra-bar { gap: 0; padding: 6px; }
  .ra-bar button { width: 30px; height: 34px; }
  .ra-bar button.ra-primary { width: 36px; height: 36px; }
  .ra-bar button.ra-speed-button { width: 44px; }
}

.ra-speed-menu {
  width: min(304px, calc(100% - 24px));
  grid-template-columns: 1fr;
  gap: 10px;
}
.ra-speed-options {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.ra-speed-options button {
  height: 34px;
  border-radius: 8px;
  background: #141413;
  border: 1px solid rgba(250, 249, 245, 0.08);
  color: #faf9f5;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  transition: background-color 150ms ease;
}
.ra-speed-options button:hover { background: #2d2c27; }
.ra-speed-options button.selected {
  background: #d97757;
  border-color: #d97757;
  color: #ffffff;
}

@media (prefers-reduced-motion: reduce) {
  .ra-chunk { transition: none; }
  .ra-loading::after { animation-duration: 2s; }
}
@media print {
  .ra-bar, .ra-menu, .ra-error { display: none; }
}
`
