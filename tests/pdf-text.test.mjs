import assert from "node:assert/strict";
import {textItemsToParagraphs, textItemsToReadingBlocks, readingBlocksToParagraphTexts, readingRangesForSpeech} from "../js/pdf-text.mjs";

const item = (str, y = 700, height = 12) => ({str, width: str.length * 6, height, transform: [height, 0, 0, height, 40, y], hasEOL: true});
const read = (items, ranges) => ranges.map(range => items[range.itemIndex].str.slice(range.start, range.end)).join("");

const chinese = [item("本课程分为 X 射线衍射分析（XRD）和", 700), item("电子显微分析（EM）两部分。学习目标。", 684)];
assert.equal(textItemsToParagraphs(chinese)[0], "本课程分为 X 射线衍射分析（XRD）和电子显微分析（EM）两部分。学习目标。");
const chineseBlocks = textItemsToReadingBlocks(chinese);
assert.deepEqual(chineseBlocks.map(block => block.text), ["本课程分为 X 射线衍射分析（XRD）和电子显微分析（EM）两部分。", "学习目标。"]);
assert.equal(read(chinese, chineseBlocks[0].ranges), chineseBlocks[0].text);

const hyphenated = [item("An inter-", 700), item("national ex\u00adample. Next sentence.", 684)];
const hyphenBlocks = textItemsToReadingBlocks(hyphenated);
assert.equal(hyphenBlocks[0].text, "An international example.");
assert.equal(read(hyphenated, hyphenBlocks[0].ranges), "An international example.");
assert.equal(hyphenBlocks[1].ranges[0].start, hyphenated[1].str.indexOf("Next"));

const spaced = [item("  Native   PDF reading. Second sentence. 😀 中文。")];
const blocks = textItemsToReadingBlocks(spaced);
assert.equal(blocks[0].text, "Native PDF reading.");
assert.equal(blocks[1].text, "Second sentence.");
assert.ok(blocks[2].ranges[0].start >= spaced[0].str.indexOf("😀"));
const merged = readingRangesForSpeech(blocks, ["Native PDF reading. Second sentence.", "😀 中文。"], 0);
assert.equal(read(spaced, merged).replace(/\s+/g, ""), "NativePDFreading.Secondsentence");
const split = readingRangesForSpeech(blocks, ["Native PDF", "reading.", "Second sentence.", "中文。"], 1);
assert.equal(read(spaced, split), "reading");

const repeated = [item("Repeat. Repeat.")];
const repeatedBlocks = textItemsToReadingBlocks(repeated);
assert.equal(readingRangesForSpeech(repeatedBlocks, ["Repeat.", "Repeat."], 1)[0].start, 8);
assert.deepEqual(readingRangesForSpeech(blocks, ["missing text"], 0), []);
assert.deepEqual(textItemsToReadingBlocks([{type: "beginMarkedContent"}, item("")]), []);

const multiPara = [
  item("第一段第一句。第一段第二句。", 700),
  item("第二段第一句。第二段第二句。", 660),
];
const multiBlocks = textItemsToReadingBlocks(multiPara);
assert.deepEqual(readingBlocksToParagraphTexts(multiBlocks), [
  "第一段第一句。第一段第二句。",
  "第二段第一句。第二段第二句。",
]);
assert.deepEqual(readingBlocksToParagraphTexts(blocks), ["Native PDF reading. Second sentence. 😀 中文。"]);
console.log("PASS PDF sentence offsets, CJK line joining, dehyphenation, whitespace, UTF-16, merged/split speech, repeated text, paragraph joining and empty pages");
