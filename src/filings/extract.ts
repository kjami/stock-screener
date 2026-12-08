/**
 * 10-K HTML → plain text → Item 1A (Risk Factors) and Item 7 (MD&A).
 *
 * Section finding: every line that starts a heading like "Item 1A" is a
 * candidate start; the section runs to the next heading that can follow it
 * (1A → 1B/1C/2, 7 → 7A/8). The table of contents also contains these
 * headings, so the longest candidate span wins.
 *
 * Some companies (mostly banks and conglomerates) don't use the standard
 * layout, or incorporate MD&A by reference to the annual report (Exhibit 13).
 * Those come back with a `problem` instead of text, and ingestion records it
 * rather than guessing.
 */
import { parse } from "node-html-parser";
import type { FilingSection } from "../schemas/index.ts";

/** 10-K HTML → plain text, without the inline-XBRL header. */
export function htmlToText(html: string): string {
  const root = parse(html, { blockTextElements: { script: false, style: false } });
  // Inline-XBRL header holds machine-readable facts, not prose.
  for (const n of root.querySelectorAll("ix\\:header")) n.remove();
  return normalise(root.structuredText);
}

/** Cleans whitespace and invisible characters, one paragraph per line. */
export function normalise(text: string): string {
  return text
    .replace(/ /g, " ")
    .replace(/[\u200b\u200c\u200d\ufeff]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const HEADINGS: Record<FilingSection, { start: RegExp; end: RegExp }> = {
  "1A": {
    start: /^item\s*1a\b[^\n]*/gim,
    end: /^item\s*(1b|1c|2|3)\b/im,
  },
  "7": {
    start: /^item\s*7\b(?!\s*a\b)[^\n]*/gim,
    end: /^item\s*(7a|8)\b/im,
  },
};

/** Title-based fallback, for filings that don't follow the "Item 1A / Item 7" layout. */
const TITLE: Record<FilingSection, RegExp> = {
  "1A": /^(?:item\s*1a\b[.:\s]*)?risk\s+factors\b/i,
  "7": /^(?:item\s*7\b[.:\s]*)?(?:combined\s+)?management['’]s\s+discussion\s+and\s+analysis\b/i,
};

/** Extra MD&A titles used in annual report exhibits: IBM "Management Discussion", Wells Fargo "Financial Review". */
const EX13_TITLE: Record<FilingSection, RegExp> = {
  "1A": TITLE["1A"],
  "7": /^(?:(?:combined\s+)?management['’]s\s+discussion\s+and\s+analysis\b|management\s+discussion\s*$|financial\s+review\s*$)/i,
};

/**
 * Lines that start a DIFFERENT top-level 10-K section. Exact titles only
 * (optionally "Item N." in front, a trailing period, or upper-case run-in
 * text as in "LEGAL PROCEEDINGS. The ..."), so sub-headings inside a section
 * such as "Cybersecurity risks" don't end it.
 */
const SECTION_TITLES = [
  String.raw`unresolved\s+staff\s+comments`,
  String.raw`legal\s+proceedings`,
  String.raw`mine\s+safety\s+disclosures`,
  String.raw`properties`,
  String.raw`cybersecurity`,
  String.raw`market\s+for\s+(?:the\s+)?(?:registrant['’]s|our)\s+common\s+(?:equity|stock)[^\n]*`,
  String.raw`quantitative\s+and\s+qualitative\s+disclosures?\s+about\s+market\s+risk`,
  String.raw`financial\s+statements\s+and\s+supplementary\s+data`,
  String.raw`controls\s+and\s+procedures`,
  String.raw`(?:information\s+about\s+our\s+)?executive\s+officers[^\n]*`,
  String.raw`report\s+of\s+independent\s+registered\s+public\s+accounting\s+firm`,
  String.raw`management\s+and\s+auditor['’]s\s+reports`,
  String.raw`audited\s+financial\s+statements[^\n]*`,
  String.raw`other\s+key\s+information`,
  String.raw`management['’]s\s+(?:annual\s+)?report\s+on\s+internal\s+control[^\n]*`,
  String.raw`(?:consolidated\s+statements?\s+of\s+(?:income|operations|earnings|financial\s+position)|consolidated\s+balance\s+sheets?|statements?\s+of\s+consolidated\s+(?:income|operations|earnings))(?:\s+\(continued\))?`,
  String.raw`report\s+of\s+management`,
  // Annual-report back matter (EX-13).
  String.raw`(?:managing\s+committee|board\s+of\s+directors|directors|corporate\s+information|(?:share|stock)holder\s+information)`,
  String.raw`(?:index\s+to\s+)?(?:consolidated\s+)?financial\s+statements(?:\s+and\s+notes)?`,
  String.raw`signatures`,
  String.raw`sustainability`,
  String.raw`human\s+capital[^\n]*`,
];
/** A regex for a heading line made of a section title, with or without its "Item N." prefix and a page number. */
const titleLine = (body: string) =>
  new RegExp(String.raw`^(?:item\s*\d+[a-c]?\b[.:\s]*)?(?:${body})\s*\.?\s*(?:\d+(?:[-–]\d+)?)?$`, "im");
const OTHER_SECTION = titleLine(SECTION_TITLES.join("|"));
/** Upper-case run-in heading ("LEGAL PROCEEDINGS. The …"), GE style. */
const OTHER_SECTION_RUNIN = new RegExp(String.raw`^(?:${SECTION_TITLES.map((t) => t.toUpperCase().replace(/\\S/g, "\\s").replace(/\\D/g, "\\d")).join("|")})\.\s`, "m");
/** The other ingested section's title also ends this one. */
const CROSS_END: Record<FilingSection, RegExp> = {
  "1A": /^(?:item\s*7\b[.:\s]*)?management['’]s\s+discussion\s+and\s+analysis(?:\s+of\s+financial\s+condition[^\n]*)?\s*$|^(?:item\s*7\b[.:\s]*)?management['’]s\s+discussion\s+and\s+analysis\s+of\s+financial\s+condition/im,
  "7": /^(?:item\s*1a\b[.:\s]*)?risk\s+factors\s*\.?\s*(?:\d+(?:[-–]\d+)?)?$|^RISK FACTORS\.\s/im,
};

/** Below this, a "section" is a cross-reference or a stub, not the section itself. */
export const MIN_SECTION_CHARS = 3000;
/** Above this, a title-based span has almost certainly run past its section (JPMorgan's MD&A, pages 46–160, is ~390k). */
export const MAX_TITLE_SPAN_CHARS = 450_000;

export interface SectionResult {
  section: FilingSection;
  text: string | null;
  /** Why no text was taken (stub, incorporated by reference, heading not found). */
  problem: string | null;
  /** How the span was found. */
  method: "item-heading" | "title-heading" | "exhibit-13" | null;
}

/** The longest text between a matching start heading and the next end heading (skips the table of contents' short spans). */
function longestItemSpan(text: string, starts: RegExp, end: RegExp): { start: number; text: string } | null {
  let best: { start: number; text: string } | null = null;
  for (const m of text.matchAll(starts)) {
    const from = m.index + m[0].length;
    const rest = text.slice(from);
    const e = rest.search(end);
    const body = (e < 0 ? rest.slice(0, 400_000) : rest.slice(0, e)).trim();
    if (!best || body.length > best.text.length) best = { start: m.index, text: body };
  }
  return best;
}

/** First match of any end pattern in `rest`, or -1. */
function firstEnd(rest: string, ends: RegExp[]): number {
  let best = -1;
  for (const re of ends) {
    const i = rest.search(re);
    if (i >= 0 && (best < 0 || i < best)) best = i;
  }
  return best;
}

/**
 * Title-based span: the FIRST heading whose section runs at least
 * MIN_SECTION_CHARS. Table-of-contents entries and cross-references end
 * almost at once and are skipped; picking the first long one (not the
 * longest) avoids starting mid-section at a running page header.
 * Falls back to the longest span when none is long enough, for the error message.
 */
function titleSpan(text: string, section: FilingSection, title: RegExp = TITLE[section]): { start: number; text: string } | null {
  const ends = [OTHER_SECTION, OTHER_SECTION_RUNIN, CROSS_END[section], HEADINGS[section].end];
  let longest: { start: number; text: string } | null = null;
  let pos = 0;
  for (const line of text.split("\n")) {
    const at = pos;
    pos += line.length + 1;
    if (!title.test(line)) continue;
    // Skip the heading line itself (and a wrapped second line, e.g. "OF FINANCIAL CONDITION …").
    let from = at + line.length + 1;
    const nl = text.indexOf("\n", from);
    const next = text.slice(from, nl < 0 ? undefined : nl);
    if (/^(of\s+financial|and\s+results)/i.test(next)) from += next.length + 1;
    const rest = text.slice(from);
    const e = firstEnd(rest, ends);
    const body = (e < 0 ? rest : rest.slice(0, e)).trim();
    const span = { start: at, text: body };
    if (body.length >= MIN_SECTION_CHARS) return span;
    if (!longest || body.length > longest.text.length) longest = span;
  }
  return longest;
}

/** Item 1A or 7 text from a 10-K: by Item heading, else by section title; else a reason it could not be found. */
export function extractSection(text: string, section: FilingSection): SectionResult {
  const h = HEADINGS[section];
  const byItem = longestItemSpan(text, h.start, h.end);
  if (byItem && byItem.text.length >= MIN_SECTION_CHARS) {
    return { section, text: byItem.text, problem: null, method: "item-heading" };
  }
  const byTitle = titleSpan(text, section);
  if (byTitle && byTitle.text.length >= MIN_SECTION_CHARS && byTitle.text.length <= MAX_TITLE_SPAN_CHARS) {
    return { section, text: byTitle.text, problem: null, method: "title-heading" };
  }
  const stub = byItem?.text ?? "";
  const reason = /incorporated\s+(herein\s+)?by\s+reference|annual\s+report\s+to\s+(share|stock)holders|exhibit\s+13|can\s+be\s+found|refer\s+to\s+pages?/i.test(stub)
    ? `incorporated by reference (${stub.length} chars): ${stub.slice(0, 160).replace(/\n/g, " ")}`
    : byTitle && byTitle.text.length > MAX_TITLE_SPAN_CHARS
      ? `title-based span too long (${byTitle.text.length} chars); layout not recognised`
      : byItem
        ? `section too short (${stub.length} chars): ${stub.slice(0, 120).replace(/\n/g, " ")}`
        : "heading not found";
  return { section, text: null, problem: reason, method: null };
}

/**
 * Extracts a section from an annual report exhibit (EX-13). These have no
 * "Item" headings, so only the title-based method applies.
 */
export function extractFromExhibit13(text: string, section: FilingSection): SectionResult {
  const byTitle = titleSpan(text, section, EX13_TITLE[section]);
  if (byTitle && byTitle.text.length >= MIN_SECTION_CHARS && byTitle.text.length <= MAX_TITLE_SPAN_CHARS) {
    return { section, text: byTitle.text, problem: null, method: "exhibit-13" };
  }
  return {
    section,
    text: null,
    problem: byTitle ? `exhibit 13: title-based span ${byTitle.text.length} chars, outside ${MIN_SECTION_CHARS}–${MAX_TITLE_SPAN_CHARS}` : "exhibit 13: heading not found",
    method: null,
  };
}
