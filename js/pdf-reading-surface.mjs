// The PDF remains the visible document; the transparent PDF.js text layer adds
// browser selection and maps speech back to the original glyph positions.
import {TextLayer} from "./vendor/pdfjs/build/pdf.mjs";

const speaker = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4Z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>';

export class PdfReadingSurface {
  constructor(root, callbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.records = [];
    this.version = 0;
    this.currentPage = 0;
    this.sentenceHints = true;
    this.root.addEventListener("scroll", () => {
      this.records.forEach(record => this.clearHover(record));
      this.hovered = null;
      callbacks.onScroll();
      if (this.scrollFrame) return;
      this.scrollFrame = requestAnimationFrame(() => {
        this.scrollFrame = null;
        this.updateCurrentPage();
        this.releaseDistantPages();
      });
    });
    new ResizeObserver(() => {
      const width = this.pageWidth();
      if (!this.records.length || Math.abs(width - this.width) < 1) return;
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.resize(), 160);
    }).observe(root);
  }

  pageWidth() {
    const style = getComputedStyle(this.root);
    return Math.max(100, Math.min(960, this.root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
  }

  clear() {
    ++this.version;
    this.observer?.disconnect();
    clearTimeout(this.resizeTimer);
    this.records.forEach(record => this.release(record));
    this.records = [];
    this.highlight = null;
    this.hovered = null;
    this.root.replaceChildren();
  }

  async open(pdf, getPageData) {
    this.clear();
    const version = this.version;
    this.getPageData = getPageData;
    const first = await pdf.getPage(1);
    if (version !== this.version) return;
    this.width = this.pageWidth();
    this.currentPage = 0;
    const base = first.getViewport({scale: 1});
    for (let index = 0; index < pdf.numPages; index++) {
      const el = document.createElement("section");
      el.className = "pdf-page";
      el.dataset.pageNumber = index + 1;
      el.dataset.loading = "true";
      el.setAttribute("aria-label", "第 " + (index + 1) + " 页");
      const record = {index, el, base, revision: 0};
      this.size(record);
      this.records.push(record);
      this.root.append(el);
    }
    this.root.scrollTop = 0;
    await this.render(this.records[0]);
    if (version !== this.version) return;
    this.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.render(this.records[Number(entry.target.dataset.pageNumber) - 1]);
      }
    }, {root: this.root, rootMargin: "1000px 0px"});
    this.records.forEach(record => this.observer.observe(record.el));
  }

  size(record) {
    record.el.style.width = this.width + "px";
    record.el.style.height = this.width * record.base.height / record.base.width + "px";
  }

  async render(record) {
    if (!record || record.rendered) return;
    if (record.work) return record.work;
    const version = this.version;
    const revision = record.revision;
    const valid = () => version === this.version && revision === record.revision;
    const work = (async () => {
      const data = await this.getPageData(record.index);
      if (!valid()) return;
      record.data = data;
      record.base = data.page.getViewport({scale: 1});
      const previousHeight = record.el.offsetHeight;
      this.size(record);
      if (record.index < this.currentPage) this.root.scrollTop += record.el.offsetHeight - previousHeight;
      const viewport = data.page.getViewport({scale: this.width / record.base.width});
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.width = Math.ceil(viewport.width * pixelRatio);
      canvas.height = Math.ceil(viewport.height * pixelRatio);
      const text = document.createElement("div");
      text.className = "textLayer";
      text.style.setProperty("--total-scale-factor", viewport.scale);
      text.style.setProperty("--scale-round-x", "1px");
      text.style.setProperty("--scale-round-y", "1px");
      const highlights = document.createElement("div");
      highlights.className = "highlight-layer";
      highlights.setAttribute("aria-hidden", "true");
      record.el.replaceChildren(canvas, highlights, text);
      record.highlights = highlights;
      record.canvasTask = data.page.render({canvasContext: canvas.getContext("2d"), viewport,
        transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0]});
      record.textLayer = new TextLayer({textContentSource: data.content, container: text, viewport});
      await Promise.all([record.canvasTask.promise, record.textLayer.render()]);
      if (!valid()) return;
      record.nodes = new Map();
      let divIndex = 0;
      data.content.items.forEach((item, itemIndex) => {
        if (typeof item.str !== "string") return;
        const div = record.textLayer.textDivs[divIndex++];
        div.dataset.pdfItem = itemIndex;
        record.nodes.set(itemIndex, div.firstChild);
      });
      data.blocks.forEach((block, blockIndex) => {
        const last = this.rects(record, block.ranges).at(-1);
        if (!last) return;
        const button = document.createElement("button");
        button.className = "sentence-trigger";
        button.type = "button";
        button.innerHTML = speaker;
        button.dataset.blockIndex = blockIndex;
        button.setAttribute("aria-label", "朗读此句：" + block.text.slice(0, 60));
        button.title = "朗读此句；Shift + 点击或 Alt+C 从此句连读";
        this.positionTrigger(record, button, last);
        button.onmousedown = event => event.preventDefault();
        button.onpointerenter = () => { clearTimeout(record.hoverTimer); record.hoverTimer = null; };
        button.onfocus = () => { this.hovered = {pageIndex: record.index, blockIndex}; };
        button.onclick = event => this.callbacks.onRead(record.index, blockIndex, event.shiftKey);
        record.el.append(button);
      });
      record.el.onpointermove = event => this.hover(record, event);
      record.el.onpointerleave = () => this.scheduleHoverClose(record);
      record.rendered = true;
      record.el.dataset.loading = "false";
      record.el.dataset.hasText = String(data.blocks.length > 0);
      this.paintHighlight();
      this.callbacks.onPageReady(record.index, data);
    })().catch(error => {
      if (valid() && !["RenderingCancelledException", "AbortException"].includes(error.name)) {
        record.el.dataset.loading = "false";
        this.callbacks.onError(error);
      }
    }).finally(() => { if (record.work === work) record.work = null; });
    record.work = work;
    return work;
  }

  release(record) {
    ++record.revision;
    this.clearHover(record);
    if (this.hovered?.pageIndex === record.index) this.hovered = null;
    record.canvasTask?.cancel();
    record.textLayer?.cancel();
    const canvas = record.el.querySelector("canvas");
    if (canvas) canvas.width = canvas.height = 0;
    record.el.replaceChildren();
    record.el.onpointermove = record.el.onpointerleave = record.el.onpointerenter = null;
    record.el.dataset.loading = "true";
    record.rendered = false;
    record.work = record.nodes = record.highlights = record.textLayer = record.canvasTask = null;
  }

  releaseDistantPages() {
    const selection = window.getSelection();
    for (const record of this.records) {
      if (Math.abs(record.index - this.currentPage) > 3 && (record.rendered || record.work)
        && !(selection?.rangeCount && selection.containsNode(record.el, true))) this.release(record);
    }
  }

  async resize() {
    if (!this.records.length) return;
    const anchor = this.records[this.currentPage];
    const offset = (anchor.el.getBoundingClientRect().top - this.root.getBoundingClientRect().top) / this.width;
    this.width = this.pageWidth();
    this.records.forEach(record => { this.release(record); this.size(record); });
    this.root.scrollTop += anchor.el.getBoundingClientRect().top - this.root.getBoundingClientRect().top - offset * this.width;
    await this.render(anchor);
    this.records.filter(record => Math.abs(record.index - this.currentPage) <= 1).forEach(record => this.render(record));
  }

  updateCurrentPage() {
    if (!this.records.length) return;
    const top = this.root.getBoundingClientRect().top;
    const target = top + Math.min(220, this.root.clientHeight / 3);
    const record = this.records.find(record => record.el.getBoundingClientRect().bottom > target) || this.records.at(-1);
    if (this.currentPage !== record.index) {
      this.currentPage = record.index;
      this.callbacks.onPageChange(record.index);
    }
    this.callbacks.onLocationChange?.(this.location());
  }

  location() {
    const record = this.records[this.currentPage];
    if (!record) return {pageIndex: 0, fraction: 0};
    const target = this.root.getBoundingClientRect().top + 32;
    const rect = record.el.getBoundingClientRect();
    return {pageIndex: record.index, fraction: Math.max(0, Math.min(1, (target - rect.top) / rect.height))};
  }

  async showPage(index, scroll = true) {
    const record = this.records[index];
    if (!record) return;
    this.currentPage = index;
    this.callbacks.onPageChange(index);
    if (scroll) {
      const padding = parseFloat(getComputedStyle(this.root).paddingTop);
      this.root.scrollTop += record.el.getBoundingClientRect().top - this.root.getBoundingClientRect().top - padding;
    }
    await this.render(record);
    this.releaseDistantPages();
    this.callbacks.onLocationChange?.(this.location());
  }

  async goTo(index, destination) {
    await this.showPage(index);
    const record = this.records[index];
    if (!record?.data || !destination) return;
    const type = destination[1]?.name;
    const top = type === "XYZ" ? destination[3] : ["FitH", "FitBH"].includes(type) ? destination[2] : type === "FitR" ? destination[5] : null;
    if (!Number.isFinite(top)) return;
    const page = record.data.page;
    const viewport = page.getViewport({scale: this.width / record.base.width});
    const left = type === "XYZ" && Number.isFinite(destination[2]) ? destination[2] : page.view[0];
    const y = viewport.convertToViewportPoint(left, top)[1];
    this.root.scrollTop += record.el.getBoundingClientRect().top - this.root.getBoundingClientRect().top + Math.max(0, Math.min(viewport.height, y)) - 20;
    this.updateCurrentPage();
  }

  domRanges(record, ranges) {
    if (!record.nodes) return [];
    return ranges.flatMap(part => {
      const node = record.nodes.get(part.itemIndex);
      if (!node || part.start >= node.length) return [];
      const range = document.createRange();
      range.setStart(node, part.start);
      range.setEnd(node, Math.min(node.length, part.end));
      return [range];
    });
  }

  rects(record, ranges) {
    return this.domRanges(record, ranges).flatMap(range => Array.from(range.getClientRects())).filter(rect => rect.width > 0 && rect.height > 0);
  }

  clearHover(record) {
    clearTimeout(record.hoverTimer);
    record.hoverTimer = null;
    record.activeTrigger?.classList.remove("is-hovered");
    record.activeTrigger = record.hoverLine = null;
  }

  scheduleHoverClose(record) {
    if (record.hoverTimer) return;
    record.hoverTimer = setTimeout(() => this.clearHover(record), 900);
  }

  setSentenceHints(enabled) {
    this.sentenceHints = enabled;
    this.root.dataset.sentenceHints = String(enabled);
    this.records.forEach(record => this.clearHover(record));
  }

  positionTrigger(record, button, rect) {
    const page = record.el.getBoundingClientRect();
    const size = 30;
    let left = rect.right - page.left + 7;
    let top = rect.top - page.top + (rect.height - size) / 2;
    if (left + size > page.width - 4) {
      left = rect.right - page.left - size;
      top = rect.bottom - page.top + 5;
    }
    button.style.left = Math.max(4, Math.min(page.width - size - 4, left)) + "px";
    button.style.top = Math.max(0, Math.min(page.height - size, top)) + "px";
  }

  hover(record, event) {
    if (event.target.closest("button")) {
      clearTimeout(record.hoverTimer);
      record.hoverTimer = null;
      return;
    }
    if (event.buttons || !window.getSelection()?.isCollapsed) { this.clearHover(record); return; }
    const span = event.target.closest("[data-pdf-item]");
    if (!span) { this.scheduleHoverClose(record); return; }
    const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const range = !caret && document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const offset = caret?.offset ?? range?.startOffset ?? 0;
    const itemIndex = Number(span.dataset.pdfItem);
    const index = record.data.blocks.findIndex(block => block.ranges.some(part => part.itemIndex === itemIndex && offset >= part.start && offset <= part.end));
    if (index < 0) { this.scheduleHoverClose(record); return; }
    if (this.hovered && this.hovered.pageIndex !== record.index) this.clearHover(this.records[this.hovered.pageIndex]);
    this.hovered = {pageIndex: record.index, blockIndex: index};
    const button = record.el.querySelector('[data-block-index="' + index + '"]');
    if (!button || !this.sentenceHints) return;
    if (record.activeTrigger === button && record.hoverLine && event.clientY >= record.hoverLine.top - 2 && event.clientY <= record.hoverLine.bottom + 2) {
      clearTimeout(record.hoverTimer);
      record.hoverTimer = null;
      return;
    }
    const rects = this.rects(record, record.data.blocks[index].ranges);
    const line = rects.find(rect => event.clientY >= rect.top - 2 && event.clientY <= rect.bottom + 2 && event.clientX >= rect.left - 2 && event.clientX <= rect.right + 2) || rects.at(-1);
    this.clearHover(record);
    if (line) this.positionTrigger(record, button, line);
    record.activeTrigger = button;
    record.hoverLine = line;
    button.classList.add("is-hovered");
  }

  selection() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!this.root.contains(range.startContainer) || !this.root.contains(range.endContainer)) return null;
    const text = selection.toString().replace(/\s+/g, " ").trim();
    if (!text) return null;
    const pages = this.records.filter(record => record.rendered && range.intersectsNode(record.el)).map(record => ({
      pageIndex: record.index,
      ranges: Array.from(record.nodes).flatMap(([itemIndex, node]) => {
        if (!node || !range.intersectsNode(node)) return [];
        const start = range.startContainer === node ? range.startOffset : 0;
        const end = range.endContainer === node ? range.endOffset : node.length;
        return end > start ? [{itemIndex, start, end}] : [];
      })
    }));
    for (const record of this.records) {
      if (!record.rendered || !range.intersectsNode(record.el)) continue;
      for (const [itemIndex, node] of record.nodes) {
        if (!node || !range.intersectsNode(node)) continue;
        const offset = range.startContainer === node ? range.startOffset : 0;
        const blockIndex = record.data.blocks.findIndex(block => block.ranges.some(part => part.itemIndex === itemIndex && part.end > offset));
        if (blockIndex < 0) continue;
        const block = record.data.blocks[blockIndex];
        const charOffset = block.chars.findIndex(char => char.itemIndex === itemIndex && char.offset >= offset);
        return {text, range: range.cloneRange(), pages, pageIndex: record.index, blockIndex, charOffset: Math.max(0, charOffset)};
      }
    }
    // Selection reading must not depend on sentence extraction succeeding.
    return {text, range: range.cloneRange(), pages, pageIndex: pages[0]?.pageIndex, blockIndex: null, charOffset: 0};
  }

  setHighlight(highlight) {
    if (this.highlight?.key === highlight?.key) return;
    this.highlight = highlight;
    this.paintHighlight();
    if (highlight) this.followHighlight();
  }

  followHighlight() {
    const active = this.highlight;
    if (!active) return;
    const record = this.records[active.pageIndex ?? active.pages?.[0]?.pageIndex];
    if (!record) return;
    if (!record.rendered) {
      this.render(record).then(() => {
        if (record.rendered && this.highlight?.key === active.key) this.followHighlight();
      });
      return;
    }
    const mark = record.highlights?.firstElementChild;
    if (!mark) return;
    const rect = mark.getBoundingClientRect();
    const bounds = this.root.getBoundingClientRect();
    if (rect.top < bounds.top + 16 || rect.bottom > bounds.bottom - 16) {
      this.root.scrollTop += rect.top - bounds.top - this.root.clientHeight / 4;
    }
  }

  paintHighlight() {
    for (const record of this.records) {
      if (!record.highlights) continue;
      record.highlights.replaceChildren();
      const active = this.highlight;
      if (!active) continue;
      const parts = active.pages?.find(page => page.pageIndex === record.index)?.ranges
        || (active.pageIndex === record.index ? active.ranges : []);
      const rects = this.rects(record, parts);
      const pageRect = record.el.getBoundingClientRect();
      for (const rect of rects) {
        if (!rect.width || !rect.height || rect.bottom <= pageRect.top || rect.top >= pageRect.bottom) continue;
        const el = document.createElement("span");
        el.className = "reading-highlight";
        Object.assign(el.style, {left: rect.left - pageRect.left + "px", top: rect.top - pageRect.top + "px", width: rect.width + "px", height: rect.height + "px"});
        record.highlights.append(el);
      }
    }
  }
}
