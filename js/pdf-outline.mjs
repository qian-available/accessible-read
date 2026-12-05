const chevron = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>';

export class PdfOutline {
  constructor(list, status, navigate) {
    this.list = list;
    this.status = status;
    this.navigate = navigate;
    this.version = 0;
    this.entries = [];
    this.location = {pageIndex: 0, fraction: 0};
  }

  clear() {
    ++this.version;
    this.entries = [];
    this.location = {pageIndex: 0, fraction: 0};
    this.active = null;
    this.preferred = null;
    this.list.replaceChildren();
    this.status.textContent = "正在加载目录…";
  }

  async load(pdf) {
    this.clear();
    const version = this.version;
    let items;
    try { items = await pdf.getOutline(); }
    catch (_) { /* A damaged outline must not prevent document reading. */ }
    if (version !== this.version) return;
    const fallback = !items?.length;
    this.status.textContent = fallback ? "此 PDF 未提供章节目录，可按页跳转。" : "";
    if (fallback) items = Array.from({length: pdf.numPages}, (_, pageIndex) => ({title: "第 " + (pageIndex + 1) + " 页", pageIndex, items: []}));
    const refs = new Map();
    const resolve = async entry => {
      if (entry.pageIndex != null) return;
      let dest = entry.item.dest;
      if (typeof dest === "string") dest = await pdf.getDestination(dest);
      if (!Array.isArray(dest) || !dest.length) throw new Error("此目录项没有有效的页码位置。");
      const ref = dest[0];
      let pageIndex;
      if (Number.isInteger(ref)) pageIndex = ref;
      else {
        const key = ref.num + ":" + ref.gen;
        if (!refs.has(key)) refs.set(key, pdf.getPageIndex(ref));
        pageIndex = await refs.get(key);
      }
      if (pageIndex < 0 || pageIndex >= pdf.numPages) throw new Error("此目录项的页码超出文档范围。");
      entry.pageIndex = pageIndex;
      entry.dest = dest;
      if (version !== this.version) return;
      const page = await pdf.getPage(pageIndex + 1);
      const viewport = page.getViewport({scale: 1});
      const type = dest[1]?.name;
      const top = type === "XYZ" ? dest[3] : ["FitH", "FitBH"].includes(type) ? dest[2] : type === "FitR" ? dest[5] : null;
      if (Number.isFinite(top)) {
        const left = type === "XYZ" && Number.isFinite(dest[2]) ? dest[2] : page.view[0];
        entry.fraction = Math.max(0, Math.min(1, viewport.convertToViewportPoint(left, top)[1] / viewport.height));
      }
    };
    const build = (items, parent, ancestors = [], depth = 0) => {
      for (const item of items) {
        const li = document.createElement("li");
        const row = document.createElement("div");
        row.className = "outline-row";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "outline-link";
        const title = document.createElement("span");
        title.className = "outline-title";
        title.textContent = item.title || "未命名章节";
        const number = document.createElement("span");
        number.className = "outline-page";
        const entry = {item, button, row, ancestors, pageIndex: item.pageIndex, fraction: 0, dest: null};
        this.entries.push(entry);
        button.append(title, number);
        button.onclick = async () => {
          try {
            await resolve(entry);
            if (version !== this.version) return;
            this.preferred = entry;
            await this.navigate(entry.pageIndex, entry.dest);
          } catch (error) { this.status.textContent = error.message || "无法跳转到这个目录项。"; }
        };
        if (item.items?.length) {
          const toggle = document.createElement("button");
          toggle.className = "outline-disclosure";
          toggle.type = "button";
          toggle.innerHTML = chevron;
          const children = document.createElement("ul");
          children.id = "outline-children-" + this.entries.length;
          children.hidden = depth > 0 || item.count < 0;
          const updateToggle = () => {
            toggle.setAttribute("aria-expanded", String(!children.hidden));
            toggle.setAttribute("aria-controls", children.id);
            toggle.setAttribute("aria-label", (children.hidden ? "展开：" : "收起：") + title.textContent);
          };
          updateToggle();
          toggle.onclick = () => { children.hidden = !children.hidden; updateToggle(); };
          row.append(toggle, button);
          li.append(row, children);
          build(item.items, children, [...ancestors, {children, updateToggle}], depth + 1);
        } else {
          const spacer = document.createElement("span");
          spacer.className = "outline-spacer";
          row.append(spacer, button);
          li.append(row);
        }
        parent.append(li);
        entry.updateNumber = () => { if (!fallback) number.textContent = entry.pageIndex == null ? "" : entry.pageIndex + 1; };
      }
    };
    build(items, this.list);
    // Resolve a few destinations at a time; large outlines should not flood the
    // PDF worker with page lookups or hold up the first visible document page.
    let next = 0;
    await Promise.all(Array.from({length: Math.min(4, this.entries.length)}, async () => {
      while (next < this.entries.length && version === this.version) {
        const entry = this.entries[next++];
        try { await resolve(entry); }
        catch (_) { entry.button.title = "此目录项无法定位"; }
        if (version !== this.version) return;
        entry.updateNumber();
      }
    }));
    if (version === this.version) this.updateLocation(this.location);
  }

  updateLocation(location) {
    this.location = location;
    let current = null;
    for (const entry of this.entries) {
      if (entry.pageIndex == null) continue;
      if (entry.pageIndex < location.pageIndex || entry.pageIndex === location.pageIndex && entry.fraction <= location.fraction + .02) {
        if (!current || entry.pageIndex > current.pageIndex || entry.pageIndex === current.pageIndex
          && (entry.fraction > current.fraction || entry.fraction === current.fraction && entry === this.preferred)) current = entry;
      }
    }
    if (current === this.active) return;
    this.active?.button.removeAttribute("aria-current");
    this.active = current;
    if (current) {
      current.button.setAttribute("aria-current", "location");
      current.ancestors.forEach(({children, updateToggle}) => { children.hidden = false; updateToggle(); });
    }
  }
}
