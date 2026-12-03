/**
 * Heuristic parsing for interventions (complete form of the F2.1 fallback path; 2026-10 feedback "the agent side has
 * no card feature").
 *
 * When the upstream runtime does not implement `org.agentteams.run` v2, an agent's natural reply form for a
 * clarifying question is "lead-in/question sentence + textually numbered option list" (e.g.
 * `想确认一下你指的是哪个：\n1）选项A\n2）选项B`). This parser upgrades such
 * messages into a v2-shaped intervention payload rendered by InterventionCard;
 * after submission it uses the existing fallback write-back ("convert to a natural-language message back to the room"), with zero upstream changes.
 *
 * False-positive protection (conservative parsing):
 * - lines inside code blocks (``` fences) are ignored;
 * - requires both a question/lead-in line (containing ？/? or ending with ：/:) or a question-type label
 *   (e.g. "页面类型（单选）", "内容板块（多选）") + at least 2 consecutive options;
 * - both digits `1） 1. 1、 1)` and letters `A. A、 A)` (A-F, either case) are accepted; the two kinds are not mixed;
 * - options must increase consecutively from 1 / A; digits ≤9, letters ≤6 (limit of the index shortcut keys);
 * - circled numbers `① ② ③` (①-⑳, used for multi-select) may be written on the same line;
 * - subsequent body text inside the option rows that does not start with a number is not merged in.
 */

export interface HeuristicQuestion {
  question: string;
  options: Array<{ id: string; label: string }>;
  multi_select?: boolean;
}

export interface HeuristicIntervention {
  /** Title of the first question group (the only question in single-question form). */
  question: string;
  options: Array<{ id: string; label: string }>;
  /** Multi-question form: multiple "title + options" groups in one message, paged in order of appearance. */
  questions?: HeuristicQuestion[];
  /** Original message text before the option block (intro etc., still rendered along with the card). */
  before: string;
  /** Original message text after the option block (other questions in the same message, still rendered). */
  after: string;
}

/**
 * Option line forms (2026-10 install verification + fallback):
 * - digits `1） 1. 1、 1) 1 = 1 - 1 →`, letters `A. A、 A) A = A -`;
 * - wrapped forms `(1) （1） 【1】 (A)`;
 * - the `选项1：` prefix;
 * - HTML ordered lists `<ol><li>` are first restored into `1.` lines (formatted_body fallback).
 * The digit and letter kinds cannot be mixed.
 */
const SEP_CLASS = '[）).、:：=＝\\-–—|｜→]';
const DIGIT_MARKER = String.raw`(?:[（(\[【]\s*(\d{1,2})\s*[）)\]】]|(?:选项\s*)?(\d{1,2})\s*${SEP_CLASS})`;
const ALPHA_MARKER = String.raw`(?:[（(\[【]\s*([A-Fa-f])\s*[）)\]】]|(?:选项\s*)?([A-Fa-f])\s*${SEP_CLASS})`;
const DIGIT_OPTION_RE = new RegExp(String.raw`^\s*${DIGIT_MARKER}\s*(.+?)\s*$`);
const ALPHA_OPTION_RE = new RegExp(String.raw`^\s*${ALPHA_MARKER}\s*(.+?)\s*$`);
// Online agents also write `- **A** 尾焰特效 + 更强加速感`: after stripping the
// bullet and bold markers the separator is a plain space. Restrict this form
// to uppercase letters so ordinary prose ("a quick ...") is not swallowed.
const ALPHA_SPACE_OPTION_RE = /^\s*([A-F])\s+(\S.*?)\s*$/;
// Inline options on the heading row (`**风格**：A 深色 ／ B 浅色 ／ C 赛博`).
const INLINE_ALPHA_OPTION_RE = /(?:^|[／/|｜;；])\s*([A-F])\s+/g;
const DIGIT_INLINE_RE = new RegExp(
  String.raw`(?:[（(\[【]\s*(\d{1,2})\s*[）)\]】]|(?:^|\s)(?:选项\s*)?(\d{1,2})\s*${SEP_CLASS})\s*`,
  'g'
);
const ALPHA_INLINE_RE = new RegExp(
  String.raw`(?:[（(\[【]\s*([A-Fa-f])\s*[）)\]】]|(?:^|\s)(?:选项\s*)?([A-Fa-f])\s*${SEP_CLASS})\s*`,
  'g'
);

const ALPHA_INDEX = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Circled-number options (common for multi-select): must be consecutive starting from ①. */
const CIRCLED_INDEX = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const CIRCLED_RE = /[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/g;

/** Minimum interrogative semantics for a lead-in line (avoids false hits on ordinary lists like "步骤如下："). */
const GUIDE_HINT_RE = /(哪个|哪些|哪种|是否|要不要|选|(?:请|需要|想|麻烦|先|再)[^：:]{0,8}确认|偏好|倾向|还是)/;

/** Process/tutorial semantics: not treated as an option question even if it contains "选" (avoids false hits on ordinary Markdown lists). */
const PROCEDURE_HINT_RE = /(步骤|流程|如下|教程|指南)/;

/** Question-type labels: "页面类型（单选）", "内容板块（多选，选你要的）". */
const TYPE_LABEL_RE = /[（(][^）)]*(?:单选|多选|可多选)[^）)]*[）)]/;

function isQuestionish(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/[?？]\s*$/.test(t)) return true;
  if (/[：:]\s*$/.test(t)) {
    return t.length <= 40 && GUIDE_HINT_RE.test(t) && !PROCEDURE_HINT_RE.test(t);
  }
  return false;
}

/** Strip Markdown decoration from a title line (`**页面类型**：` / `### 页面类型` / `- 页面类型`). */
function stripInlineMarkdown(line: string): string {
  return line
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/`/g, '')
    .trim();
}

/** Strip the leading index from a title (`1. 页面类型` / `2、视觉风格`). */
function stripHeadingOrdinal(line: string): string {
  return stripInlineMarkdown(line).replace(/^\d{1,2}\s*[.)、]\s*/, '').trim();
}

function normalizeQuestion(line: string): string {
  return stripInlineMarkdown(line).replace(/[：:]\s*$/, '：');
}

interface HeadingInfo {
  index: number;
  question: string;
  multiSelect: boolean;
}

/**
 * The title line above an option block. Besides question/lead-in lines, question-type labels are accepted (install verification round 3:
 * QwenPaw writes label headers without a question mark such as "**页面类型（单选）**").
 */
function parseHeading(line: string): { question: string; multiSelect: boolean } | null {
  const t = stripInlineMarkdown(line);
  if (!t) return null;
  const multiSelect = /多选|可多选|多项选择/.test(t);
  if (isQuestionish(t)) {
    return t.length <= 120 ? { question: normalizeQuestion(t), multiSelect } : null;
  }
  if (t.length <= 50 && TYPE_LABEL_RE.test(t)) {
    return { question: normalizeQuestion(t), multiSelect };
  }
  return null;
}

function headingAbove(lines: string[], start: number): HeadingInfo | null {
  for (let j = start - 1; j >= 0; j -= 1) {
    const t = (lines[j] ?? '').trim();
    if (!t) continue;
    const isOptionRow = Boolean(matchOption(t, 'digit') || matchOption(t, 'alpha'));
    if (isOptionRow) {
      // Numbered titles like `1. **页面类型**（单选）` would be taken by matchOption as
      // numeric options. If it is a type label once the index is removed, accept it as a title; otherwise require it to be
      // a paragraph of its own (previous line empty), so options like "1. 是否继续？" are not misjudged as titles.
      const ordinal = stripHeadingOrdinal(t);
      if (ordinal === stripInlineMarkdown(t)) return null;
      const heading = parseHeading(ordinal);
      if (!heading) return null;
      const standalone = j === 0 || !(lines[j - 1] ?? '').trim();
      if (!TYPE_LABEL_RE.test(ordinal) && !standalone) return null;
      return { index: j, ...heading };
    }
    const heading = parseHeading(t);
    return heading ? { index: j, ...heading } : null;
  }
  return null;
}

/** Single-line circled-number options (① A ② B …), must be consecutive starting from ①. */
function parseCircledLine(line: string): Array<{ id: string; label: string }> | null {
  const t = stripInlineMarkdown(line);
  if (!t) return null;
  const matches = [...t.matchAll(CIRCLED_RE)];
  if (matches.length < 2) return null;
  if (t.slice(0, matches[0].index).trim()) return null;
  const items: Array<{ id: string; label: string }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const marker = matches[i][0];
    if (CIRCLED_INDEX.indexOf(marker) !== i) return null;
    const labelStart = (matches[i].index ?? 0) + marker.length;
    const labelEnd = i + 1 < matches.length ? (matches[i + 1].index ?? t.length) : t.length;
    const label = t.slice(labelStart, labelEnd).trim();
    if (!label) return null;
    items.push({ id: `opt-${marker}`, label });
  }
  return items;
}

/**
 * Single-line multiple options (`A. 甲 B. 乙 C. 丙` / `1）甲 2）乙`). QwenPaw often squeezes the whole
 * option group into one line; line-by-line scanning would treat it as "one option" and miss the whole group.
 */
function parseInlineLine(
  line: string,
  kind: 'digit' | 'alpha'
): Array<{ id: string; label: string }> | null {
  const t = stripInlineMarkdown(line);
  if (!t) return null;
  const re = kind === 'digit' ? DIGIT_INLINE_RE : ALPHA_INLINE_RE;
  re.lastIndex = 0;
  const matches = [...t.matchAll(re)];
  if (matches.length < 2) return null;
  if (matches[0].index !== 0) return null;
  const maxItems = kind === 'digit' ? 9 : 6;
  const items: Array<{ id: string; label: string }> = [];
  for (let i = 0; i < matches.length && i < maxItems; i += 1) {
    const raw = matches[i][1] ?? matches[i][2];
    const seq = kind === 'digit' ? Number(raw) : ALPHA_INDEX.indexOf(raw.toUpperCase()) + 1;
    if (seq !== i + 1) return null;
    const labelStart = (matches[i].index ?? 0) + matches[i][0].length;
    const labelEnd = i + 1 < matches.length ? (matches[i + 1].index ?? t.length) : t.length;
    const label = t.slice(labelStart, labelEnd).trim();
    if (!label) return null;
    items.push({
      id: kind === 'digit' ? `opt-${seq}` : `opt-${raw.toUpperCase()}`,
      label,
    });
  }
  return items;
}

interface OptionMatch {
  id: string;
  label: string;
  seq: number;
}

/**
 * Options written on the heading row itself
 * (`**风格**：A 深色科技风 ／ B 浅色极简 ／ C 赛博朋克`). Only an explicit
 * colon separates the heading from the options, the whole option run must
 * start at A / ① and stay consecutive — prose containing "A / B" is not
 * promoted on its own.
 */
function parseInlineAlphaOptions(text: string): Array<{ id: string; label: string }> | null {
  const matches = [...text.matchAll(INLINE_ALPHA_OPTION_RE)];
  if (matches.length < 2 || matches[0].index !== 0) return null;
  const items: Array<{ id: string; label: string }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const marker = matches[i][1];
    if (marker !== ALPHA_INDEX[i]) return null;
    const labelStart = (matches[i].index ?? 0) + matches[i][0].length;
    const labelEnd = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    const label = text.slice(labelStart, labelEnd).replace(/[／/|｜;；]\s*$/, '').trim();
    if (!label) return null;
    items.push({ id: `opt-${marker}`, label });
  }
  return items;
}

function parseInlineCircledOptions(text: string): Array<{ id: string; label: string }> | null {
  const matches = [...text.matchAll(CIRCLED_RE)];
  if (matches.length < 2 || matches[0].index !== 0) return null;
  // Trailing references ("推荐 ①③⑤") reuse circled digits but break the
  // ①→② sequence; they belong to the last option's label, not to new options.
  let count = 0;
  while (count < matches.length && CIRCLED_INDEX.indexOf(matches[count][0]) === count) {
    count += 1;
  }
  if (count < 2) return null;
  const items: Array<{ id: string; label: string }> = [];
  for (let i = 0; i < count; i += 1) {
    const labelStart = (matches[i].index ?? 0) + matches[i][0].length;
    const labelEnd = i + 1 < count ? (matches[i + 1].index ?? text.length) : text.length;
    const label = text.slice(labelStart, labelEnd).trim();
    if (!label) return null;
    items.push({ id: `opt-${matches[i][0]}`, label });
  }
  return items;
}

function matchOption(
  line: string,
  kind: 'digit' | 'alpha'
): OptionMatch | null {
  const text = stripInlineMarkdown(line);
  const re = kind === 'digit' ? DIGIT_OPTION_RE : ALPHA_OPTION_RE;
  const m = re.exec(text);
  if (!m) {
    if (kind !== 'alpha') return null;
    const space = ALPHA_SPACE_OPTION_RE.exec(text);
    if (!space) return null;
    return {
      id: `opt-${space[1]}`,
      label: space[2],
      seq: ALPHA_INDEX.indexOf(space[1]) + 1,
    };
  }
  const raw = m[1] ?? m[2];
  if (!raw) return null;
  if (kind === 'digit') {
    return { id: `opt-${raw}`, label: m[3], seq: Number(raw) };
  }
  const upper = raw.toUpperCase();
  return { id: `opt-${upper}`, label: m[3], seq: ALPHA_INDEX.indexOf(upper) + 1 };
}

/** List markers for `<ol start?/type?>`: digits, or A/a letters. */
function htmlListMarker(attrs: string, index: number): string {
  const start = Number(/start=["']?(\d+)/i.exec(attrs)?.[1] ?? '1');
  const type = /type=["']?([Aa])/.exec(attrs)?.[1];
  const value = start + index - 1;
  if (type) {
    const letter = ALPHA_INDEX[(value - 1) % 26] ?? String(value);
    return type === 'a' ? letter.toLowerCase() : letter;
  }
  return String(value);
}

/**
 * Matrix formatted_body is HTML; the heuristic matches plain-text lines, so tags are stripped first.
 * Ordered lists are first restored into `1.` lines: when only HTML is available, stripping `<li>` tags would lose
 * the numbering and cause the whole option group to be missed.
 */
function htmlToPlainText(html: string): string {
  const withOrderedLists = html.replace(
    /<ol([^>]*)>([\s\S]*?)<\/ol>/gi,
    (_match, attrs: string, inner: string) => {
      let index = 0;
      const lines = inner.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_li, item: string) => {
        index += 1;
        return `${htmlListMarker(attrs, index)}. ${htmlToPlainText(item)}\n`;
      });
      return `\n${lines}\n`;
    }
  );
  const withLists = withOrderedLists.replace(
    /<ul[^>]*>([\s\S]*?)<\/ul>/gi,
    (_match, inner: string) => {
      const lines = inner.replace(
        /<li[^>]*>([\s\S]*?)<\/li>/gi,
        (_li, item: string) => `- ${htmlToPlainText(item)}\n`
      );
      return `\n${lines}\n`;
    }
  );
  return withLists
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function looksLikeHtml(text: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(text);
}

/** Drop code-block lines and quote lines; return a copy of the set of parseable line numbers. */
function stripNonContent(body: string): string[] {
  const lines = body.split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      out.push('');
      continue;
    }
    out.push(inFence || trimmed.startsWith('>') ? '' : line);
  }
  return out;
}

interface OptionGroup {
  headingIndex: number;
  start: number;
  end: number;
  question: string;
  options: Array<{ id: string; label: string }>;
  multiSelect: boolean;
}

/** Whole-line "label：A 甲 ／ B 乙" form (common in live multi-question messages). */
function collectInlineGroups(lines: string[]): OptionGroup[] {
  const groups: OptionGroup[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const text = stripInlineMarkdown(lines[i] ?? '');
    if (!text) continue;
    const colon = text.search(/[：:]/);
    if (colon <= 0 || colon >= text.length - 1) continue;
    const prefix = text.slice(0, colon + 1).trim();
    const optionsText = text.slice(colon + 1).trim();
    if (!optionsText) continue;

    // Clarification lists may contain a real choice inside one question:
    // `任务边界：我们要 (a) 实现，(b) 验证，还是 (c) 其他？`.
    const wrappedStart = optionsText.search(/[（(]\s*a\s*[）)]/i);
    const wrapped = wrappedStart >= 0 && isQuestionish(text)
      ? parseInlineLine(optionsText.slice(wrappedStart), 'alpha') : null;
    if (wrapped) {
      const question = stripHeadingOrdinal(`${prefix}${optionsText.slice(0, wrappedStart)}`).trim();
      if (question.length > 120 || PROCEDURE_HINT_RE.test(question)) continue;
      groups.push({
        headingIndex: i, start: i, end: i + 1,
        question: normalizeQuestion(`${question}：`),
        options: wrapped.map(option => ({ ...option, label: option.label.replace(/[，,;；]\s*(?:还是|或是)?\s*$|[?？]\s*$/g, '').trim() })),
        multiSelect: false,
      });
      continue;
    }

    const heading = stripHeadingOrdinal(prefix);
    if (!heading || heading.length > 40 || PROCEDURE_HINT_RE.test(heading)) continue;

    const alphaOptions = parseInlineAlphaOptions(optionsText);
    const circledOptions = alphaOptions ? null : parseInlineCircledOptions(optionsText);
    const options = alphaOptions ?? circledOptions;
    if (!options) continue;

    const multiSelect = circledOptions
      ? !/[（(][^）)]*单选[^）)]*[）)]/.test(`${prefix}${optionsText}`)
      : /多选|可多选|多项选择/.test(prefix);
    groups.push({
      headingIndex: i,
      start: i,
      end: i + 1,
      question: normalizeQuestion(heading),
      options,
      multiSelect,
    });
  }
  return groups;
}

/** Scan all "title + consecutively numbered options" groups (one pass each for digits/letters, plus a separate scan for single-line circled numbers). */
function collectOptionGroups(lines: string[]): OptionGroup[] {
  const groups: OptionGroup[] = [];
  for (const kind of ['digit', 'alpha'] as const) {
    const maxItems = kind === 'digit' ? 9 : 6;
    let i = 0;
    while (i < lines.length) {
      const first = lines[i] ? matchOption(lines[i], kind) : null;
      if (!first || first.seq !== 1) {
        i += 1;
        continue;
      }
      const items: Array<{ id: string; label: string }> = [];
      let cursor = i;
      let expected = first.seq;
      let blankGap = false;
      while (cursor < lines.length) {
        const line = lines[cursor] ?? '';
        const trimmed = line.trim();
        if (!trimmed) {
          // One blank line is allowed inside an option block (it must be immediately followed by the next number).
          if (blankGap) break;
          blankGap = true;
          cursor += 1;
          continue;
        }
        const m = matchOption(line, kind);
        if (!m || m.seq !== expected) break;
        items.push({ id: m.id, label: m.label });
        expected += 1;
        blankGap = false;
        cursor += 1;
        if (items.length >= maxItems) break;
      }
      // Numbered questions are prompts to answer, not selectable answers.
      if (items.length >= 2 && !(kind === 'digit' && items.filter(item => isQuestionish(item.label)).length >= 2)) {
        const heading = headingAbove(lines, i);
        if (heading) {
          groups.push({
            headingIndex: heading.index,
            start: i,
            end: cursor,
            question: heading.question,
            options: items,
            multiSelect: heading.multiSelect,
          });
        }
      }
      i = Math.max(cursor, i + 1);
    }
  }

  // The whole option group squeezed into one line (`A. 甲 B. 乙 C. 丙`): split by inline markers.
  for (let i = 0; i < lines.length; i += 1) {
    for (const kind of ['digit', 'alpha'] as const) {
      const items = parseInlineLine(lines[i] ?? '', kind);
      if (!items) continue;
      const heading = headingAbove(lines, i);
      if (!heading) continue;
      groups.push({
        headingIndex: heading.index,
        start: i,
        end: i + 1,
        question: heading.question,
        options: items,
        multiSelect: heading.multiSelect,
      });
    }
  }

  // Circled-number multi-select is often written on one line (① A ② B …); the type label header must carry "多选" semantics.
  for (let i = 0; i < lines.length; i += 1) {
    const items = parseCircledLine(lines[i] ?? '');
    if (!items) continue;
    const heading = headingAbove(lines, i);
    if (!heading) continue;
    groups.push({
      headingIndex: heading.index,
      start: i,
      end: i + 1,
      question: heading.question,
      options: items,
      multiSelect: heading.multiSelect || !/[（(][^）)]*单选[^）)]*[）)]/.test(heading.question),
    });
  }

  // Options attached directly to the title line (`2. **风格**：A 深色 ／ B 浅色`).
  groups.push(...collectInlineGroups(lines));

  // Groups are ordered by appearance; overlapping ones (title falls within the previous group's option range) are dropped, to stay conservative.
  groups.sort((a, b) => a.start - b.start);
  const out: OptionGroup[] = [];
  for (const group of groups) {
    const prev = out[out.length - 1];
    if (prev && group.headingIndex < prev.end) continue;
    out.push(group);
  }
  if (out.length < 2) return out;

  // If there is body text between groups that belongs to no option group, fall back to the single-group form (the rest still goes through
  // Markdown rendering), so multi-group paging does not swallow body text.
  const covered = new Set<number>();
  for (const group of out) {
    covered.add(group.headingIndex);
    for (let i = group.start; i < group.end; i += 1) covered.add(i);
  }
  for (let i = out[0].headingIndex; i < out[out.length - 1].end; i += 1) {
    if (covered.has(i)) continue;
    if ((lines[i] ?? '').trim()) return [out[0]];
  }
  return out;
}

export function parseInterventionHeuristic(body: string): HeuristicIntervention | null {
  if (!body || body.length > 12000) return null;
  const plain = looksLikeHtml(body) ? htmlToPlainText(body) : body;
  if (!plain.trim() || plain.length > 4000) return null;
  const lines = stripNonContent(plain);

  const groups = collectOptionGroups(lines);
  if (groups.length === 0) return null;

  // Three-part split: other questions in the same message (before/after the option block) are rendered as they are; multi-group questions
  // are paged with the card (2026-10 install verification round 3: agents write 6 single/multi-select groups into one
  // message, with titles often being labels without a question mark like "页面类型（单选）"). The title line itself goes into the card,
  // not into before/after — no information is lost.
  const first = groups[0];
  const last = groups[groups.length - 1];
  const before = lines.slice(0, first.headingIndex).join('\n').trim();
  const after = lines.slice(last.end).join('\n').trim();

  const questions: HeuristicQuestion[] = groups.map((group) => ({
    question: group.question,
    options: group.options,
    ...(group.multiSelect ? { multi_select: true } : {}),
  }));

  return {
    question: first.question,
    options: first.options,
    ...(questions.length > 1 ? { questions } : {}),
    before,
    after,
  };
}

/** Heuristic result → v2 confirmation payload (consumed directly by InterventionCard). */
export function heuristicToInterventionPayload(
  heuristic: HeuristicIntervention,
  confirmationId: string
): {
  tool_name: string;
  confirmation_id: string;
  question: string;
  options: Array<{ id: string; label: string; description?: string; recommended?: boolean }>;
  questions?: HeuristicQuestion[];
} {
  return {
    tool_name: 'agent.question',
    confirmation_id: confirmationId,
    question: heuristic.question,
    options: heuristic.options,
    ...(heuristic.questions ? { questions: heuristic.questions } : {}),
  };
}
