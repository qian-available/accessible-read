/* Sentence boundaries over existing text nodes. Keep links/emphasis and retain
 * the original Text node so React/Vue can still update it after decoration. */
(function () {
  "use strict";
  function collect(el, skipCode) {
    var nodes = [], raw = "";
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeType === 1) {
          if (node.matches("ra-block-trigger, script, style, noscript, template, svg, button, input, textarea, select, [data-ra-ui], [aria-hidden='true'], [hidden], [contenteditable]:not([contenteditable='false'])")) return NodeFilter.FILTER_REJECT;
          if (skipCode && node.matches("pre, code")) return NodeFilter.FILTER_REJECT;
          var style = getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden") return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        nodes.push({node: node, start: raw.length});
        raw += node.data;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) { /* collected by acceptNode */ }
    return {nodes: nodes, raw: raw};
  }

  function split(raw) {
    try {
      if (typeof Intl.Segmenter === "function") {
        return Array.from(new Intl.Segmenter(document.documentElement.lang || undefined, {granularity: "sentence"}).segment(raw), function (part) {
          return {text: part.segment, start: part.index, end: part.index + part.segment.trimEnd().length};
        });
      }
    } catch (_) {}
    var parts = [], pattern = /[^。！？!?\n]+(?:[。！？!?]+[”’」』\"]*|\n|$)|[。！？!?]+/g, match;
    while ((match = pattern.exec(raw))) parts.push({text: match[0], start: match.index, end: match.index + match[0].trimEnd().length});
    return parts;
  }

  function create(el, skipCode) {
    var source = collect(el, skipCode);
    var entries = [];
    split(source.raw).forEach(function (part) {
      var text = part.text.replace(/\s+/g, " ").trim();
      if (!/[\p{L}\p{N}]/u.test(text)) return;
      var end = source.nodes.find(function (item) { return item.start + item.node.length >= part.end; });
      if (end) entries.push({el: el, text: text, sourceStart: part.start, sourceEnd: part.end, endNode: end.node, endOffset: part.end - end.start});
    });
    return {el: el, raw: source.raw, entries: entries, splits: new Map()};
  }

  function decorate(group, factory) {
    // Insert from the end so offsets for earlier sentences remain valid.
    for (var i = group.entries.length - 1; i >= 0; i--) {
      var entry = group.entries[i];
      var node = entry.endNode;
      if (!node.parentNode) continue;
      var trigger = factory(entry);
      var link = node.parentElement.closest("a");
      if (link && group.el.contains(link)) {
        link.after(trigger);
      } else if (entry.endOffset === node.length) {
        node.after(trigger);
      } else {
        var record = group.splits.get(node);
        if (!record) {
          record = {prefix: node.data, fragments: new Set()};
          group.splits.set(node, record);
        }
        var tail = node.splitText(entry.endOffset);
        record.prefix = node.data;
        record.fragments.add(tail);
        tail.before(trigger);
      }
      entry.triggerEl = trigger;
    }
  }

  function restore(group) {
    group.entries.forEach(function (entry) { if (entry.triggerEl) entry.triggerEl.remove(); });
    group.splits.forEach(function (record, original) {
      if (original.isConnected && original.data === record.prefix) {
        // Only merge our own adjacent split fragments; never normalize the page.
        while (record.fragments.has(original.nextSibling)) {
          var tail = original.nextSibling;
          original.appendData(tail.data);
          tail.remove();
          record.fragments.delete(tail);
        }
      } else {
        // A framework replaced the original Text value: old tails are obsolete.
        record.fragments.forEach(function (tail) { tail.remove(); });
      }
    });
    group.splits.clear();
  }

  window.readAloudSentences = {create: create, decorate: decorate, restore: restore};
})();
