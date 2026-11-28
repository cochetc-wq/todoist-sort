// Live highlighting for the New task box: dates, p1–p4 and #project, like Todoist's quick add.
// Dates are only highlighted here (common English and French phrases); Todoist itself reads them when the task is added.
import type { Project } from "./api";

export type Kind = "date" | "priority" | "project";
export type Range = { start: number; end: number; kind: Kind };

const MONTHS =
  "jan(?:uary|v(?:ier)?)?|feb(?:ruary)?|f[ée]v(?:rier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|may|mai|june?|juin|july?|juil(?:let)?|aug(?:ust)?|ao[uû]t|sept?(?:ember|embre)?|oct(?:ober|obre)?|nov(?:ember|embre)?|d[ée]c(?:ember|embre)?";
const DAYS =
  "mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche";
const TIME = "(?:\\s+(?:at|à)\\s+\\d{1,2}(?:[:h]\\d{2})?\\s*(?:am|pm|h)?)?";
const DATE = [
  `(?:every|chaque|tous les|toutes les|tous)!?\\s+(?:other\\s+|\\d+\\s+)?(?:day|week|month|year|weekday|workday|jour|semaine|mois|an|${DAYS})s?`,
  "today|tonight|tomorrow|next week|next month|this weekend|next weekend|in \\d+ (?:days?|weeks?|months?)",
  "aujourd'hui|ce soir|apr[eè]s-demain|demain|(?:la )?semaine prochaine|dans \\d+ (?:jours?|semaines?|mois)",
  `(?:next |this )?(?:${DAYS})(?: prochain)?`,
  `\\d{1,2}(?:st|nd|rd|th|er)?\\s+(?:${MONTHS})\\.?(?:\\s+\\d{4})?`,
  `(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`,
  "\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?",
].join("|");
// Whole words only ("monday" yes, "monument" no).
const DATE_RE = new RegExp(`(?<![\\p{L}\\d])(?:${DATE})${TIME}(?![\\p{L}\\d])`, "iu");
const PRIORITY_RE = /(?<![\p{L}\d])p([1-4])(?![\p{L}\d])/iu;

const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export type Parsed = { ranges: Range[]; date?: string; priority?: number; project?: Project };

// picked: the project chosen from the # list (its name may contain spaces).
export function detect(text: string, projects: Project[], picked: Project | null): Parsed {
  const ranges: Range[] = [];
  let project: Project | undefined;

  if (picked) {
    const at = text.indexOf(`#${picked.name}`);
    if (at >= 0) {
      project = picked;
      ranges.push({ start: at, end: at + picked.name.length + 1, kind: "project" });
    }
  }
  if (!project) {
    // A typed #word that is exactly a project's name (one word, any case or accents).
    for (const m of text.matchAll(/#([^\s#]+)/g)) {
      const found = projects.find((p) => normalize(p.name) === normalize(m[1]));
      if (found) {
        project = found;
        ranges.push({ start: m.index!, end: m.index! + m[0].length, kind: "project" });
        break;
      }
    }
  }

  // Look for dates and priorities outside the project name.
  const rest = ranges.reduce((t, r) => t.slice(0, r.start) + " ".repeat(r.end - r.start) + t.slice(r.end), text);
  const d = DATE_RE.exec(rest);
  if (d) ranges.push({ start: d.index, end: d.index + d[0].length, kind: "date" });
  const p = PRIORITY_RE.exec(rest);
  if (p) ranges.push({ start: p.index, end: p.index + p[0].length, kind: "priority" });

  return {
    ranges: ranges.sort((a, b) => a.start - b.start),
    date: d?.[0],
    priority: p ? Number(p[1]) : undefined,
    project,
  };
}

// The "#…" being typed just before the caret, for the project list.
export function projectQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = before.match(/#([^#\n]*)$/);
  return m ? { start: before.length - m[0].length, query: m[1] } : null;
}

// Projects matching what was typed after #: names starting with it first, then names containing it.
export function matchProjects(projects: Project[], query: string, max = 8): Project[] {
  const q = normalize(query.trim());
  const live = projects.filter((p) => !p.is_archived);
  const starts = live.filter((p) => normalize(p.name).startsWith(q));
  const contains = live.filter((p) => !starts.includes(p) && normalize(p.name).includes(q));
  return [...starts, ...contains].slice(0, max);
}

// The text sent to Todoist: the chosen project is removed (the app moves the task there itself,
// which also works for names with spaces).
export function withoutProject(text: string, project: Project) {
  return text.replace(`#${project.name}`, " ").replace(/\s{2,}/g, " ").trim();
}
