// Keep source glyph offsets while joining PDF lines. Speech and highlights must
// refer to the same text even when whitespace or a line-end hyphen is removed.
function paragraphsWithOffsets(items) {
  const lines = [];
  let line = null;
  let previous = null;
  items.forEach((item, itemIndex) => {
    if (typeof item.str !== "string") return;
    const height = Math.max(Math.abs(item.height || item.transform?.[3] || 12), 1);
    const x = item.transform?.[4] || 0;
    const y = item.transform?.[5] || 0;
    if (line && previous) {
      const baselineChanged = Math.abs(y - previous.y) > Math.max(height, previous.height) * .45;
      const columnChanged = x - previous.right > Math.max(height, previous.height) * 4;
      if (baselineChanged || columnChanged) { lines.push(line); line = null; }
    }
    if (!line) line = { chars: [], y, height };
    if (previous && line.chars.length && item.str && !/\s/.test(line.chars.at(-1).char) && !/^\s/.test(item.str)) {
      if (x - previous.right > height * .12) line.chars.push({char: " "});
    }
    // DOM Range offsets use UTF-16 code units, including surrogate pairs.
    for (let offset = 0; offset < item.str.length; offset++) {
      line.chars.push({char: item.str[offset], itemIndex, offset});
    }
    previous = { y, right: x + (item.width || 0), height };
    if (item.hasEOL) { lines.push(line); line = null; previous = null; }
  });
  if (line) lines.push(line);
  const paragraphs = [];
  let chars = [];
  let lastLine = null;
  for (const line of lines) {
    const value = [];
    for (const char of line.chars) {
      if (char.char === "\u00ad") continue;
      if (/\s/.test(char.char)) {
        if (value.length && value.at(-1).char !== " ") value.push({...char, char: " "});
      } else value.push(char);
    }
    if (value.at(-1)?.char === " ") value.pop();
    if (!value.length) continue;
    const gap = lastLine ? Math.abs(line.y - lastLine.y) : 0;
    const text = chars.map(char => char.char).join("");
    const paragraphBreak = lastLine && (gap > Math.max(line.height, lastLine.height) * 1.8
      || Math.abs(line.height - lastLine.height) > lastLine.height * .25
      || /[。！？.!?:：]$/.test(text) || text.length > 600);
    if (paragraphBreak && chars.length) { paragraphs.push(chars); chars = []; }
    if (chars.length) {
      if (/[A-Za-z]-$/.test(text) && /^[a-z]/.test(value[0].char)) chars.pop();
      else if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(text)
        || !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。！？、；：]/u.test(value[0].char)) chars.push({char: " "});
    }
    chars.push(...value);
    lastLine = line;
  }
  if (chars.length) paragraphs.push(chars);
  return paragraphs;
}

export function textItemsToParagraphs(items) {
  return paragraphsWithOffsets(items).map(chars => chars.map(char => char.char).join(""));
}

export function textItemsToReadingBlocks(items) {
  const blocks = [];
  const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, {granularity: "sentence"}) : null;
  let paragraphIndex = 0;
  for (const chars of paragraphsWithOffsets(items)) {
    const text = chars.map(char => char.char).join("");
    const parts = segmenter ? segmenter.segment(text)
      : Array.from(text.matchAll(/[^。！？!?]+[。！？!?]*|[。！？!?]+/g), match => ({segment: match[0], index: match.index}));
    let addedInParagraph = false;
    for (const part of parts) {
      const start = part.index + part.segment.length - part.segment.trimStart().length;
      const end = part.index + part.segment.trimEnd().length;
      const value = text.slice(start, end);
      if (!/[\p{L}\p{N}]/u.test(value)) continue;
      const ranges = [];
      for (let i = start; i < end; i++) {
        const char = chars[i];
        if (char.itemIndex == null) continue;
        const last = ranges.at(-1);
        if (last && last.itemIndex === char.itemIndex && last.end === char.offset) last.end++;
        else ranges.push({itemIndex: char.itemIndex, start: char.offset, end: char.offset + 1});
      }
      blocks.push({text: value, ranges, chars: chars.slice(start, end), paragraphIndex});
      addedInParagraph = true;
    }
    if (addedInParagraph) paragraphIndex++;
  }
  return blocks;
}

// Re-join sentences belonging to the same PDF paragraph without injecting "\n\n"
// so TTS engines synthesize a paragraph continuously instead of pausing per sentence.
export function readingBlocksToParagraphTexts(blocks) {
  if (!Array.isArray(blocks) || !blocks.length) return [];
  const paragraphs = [];
  let currentIndex = null;
  let currentText = "";
  for (const block of blocks) {
    const text = String(block?.text || "").trim();
    if (!text) continue;
    const pIndex = Number.isInteger(block?.paragraphIndex) ? block.paragraphIndex : null;
    if (currentText && pIndex !== null && pIndex === currentIndex) {
      if (/[\u3000-\u303f\uff00-\uffef\u4e00-\u9fff\u3040-\u30ff]$/.test(currentText)
        && /^[\u3000-\u303f\uff00-\uffef\u4e00-\u9fff\u3040-\u30ff]/.test(text)) {
        currentText += text;
      } else {
        currentText += " " + text;
      }
    } else {
      if (currentText) paragraphs.push(currentText);
      currentText = text;
      currentIndex = pIndex;
    }
  }
  if (currentText) paragraphs.push(currentText);
  return paragraphs;
}

// Engines may merge short sentences or split a long sentence. Locate the actual
// speech chunk in source order, instead of assuming its index is a block index.
export function readingRangesForSpeech(blocks, texts, index) {
  if (!Number.isInteger(index) || !texts?.[index]) return [];
  const sourceChars = blocks.flatMap(block => block.chars);
  const normalize = text => text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  let source = "";
  const offsets = [];
  for (let i = 0; i < sourceChars.length; i++) {
    const start = i;
    let value = sourceChars[i].char;
    if (/[\uD800-\uDBFF]/.test(value) && /[\uDC00-\uDFFF]/.test(sourceChars[i + 1]?.char || "")) value += sourceChars[++i].char;
    const normalized = normalize(value);
    source += normalized;
    for (let j = 0; j < normalized.length; j++) offsets.push({start, end: i + 1});
  }
  let cursor = 0;
  for (let i = 0; i <= index; i++) {
    const value = normalize(texts[i]);
    if (!value) continue;
    const start = source.indexOf(value, cursor);
    if (start < 0) return [];
    cursor = start + value.length;
    if (i !== index) continue;
    const ranges = [];
    for (const char of sourceChars.slice(offsets[start].start, offsets[cursor - 1].end)) {
      if (char.itemIndex == null) continue;
      const previous = ranges.at(-1);
      if (previous?.itemIndex === char.itemIndex && previous.end === char.offset) previous.end++;
      else ranges.push({itemIndex: char.itemIndex, start: char.offset, end: char.offset + 1});
    }
    return ranges;
  }
  return [];
}
