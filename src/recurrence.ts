// Decides which repeat rules count as "daily or weekly" for auto-complete (English and French).
// Anything not recognised returns null, so it is reviewed as a normal card and never completed by mistake.

// Weekdays as Date.getDay(): 0 = Sunday … 6 = Saturday.
const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, dimanche: 0, dim: 0,
  monday: 1, mon: 1, lundi: 1, lun: 1,
  tuesday: 2, tue: 2, tues: 2, mardi: 2, mar: 2,
  wednesday: 3, wed: 3, mercredi: 3, mer: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, jeudi: 4, jeu: 4,
  friday: 5, fri: 5, vendredi: 5, ven: 5,
  saturday: 6, sat: 6, samedi: 6, sam: 6,
};
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const WORKDAYS = [1, 2, 3, 4, 5];

// days: the weekdays it repeats on. sameWeekday: "every week" (repeats on its own date's weekday).
export type Repeat = { days: number[] } | { sameWeekday: true };

export function dailyOrWeekly(rule: string): Repeat | null {
  let s = rule.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();
  // Rules with an end could finish the task for good when completed: never auto-complete them.
  if (/\b(ending|until|for \d+|jusqu|pendant)\b/.test(s)) return null;
  // A start date doesn't change the rhythm.
  s = s.replace(/\s+(starting|from|a partir d\S*|des le)(\s.*)?$/, "").trim();

  const m = s.match(/^(every!?|chaque|tous les|toutes les|tous|toutes)\s+(.+)$/);
  if (!m) return null;
  const rest = m[2];

  if (/^(day|jours?)$/.test(rest)) return { days: EVERY_DAY };
  if (/^(workday|weekday|work day|jours? ouvr(ables?|es?))$/.test(rest)) return { days: WORKDAYS };
  if (/^(week|semaines?)$/.test(rest)) return { sameWeekday: true };

  // A list of weekdays: "friday", "fri", "tuesday,thursday", "mon, thu", "lun et jeu", "vendredis".
  const words = rest.split(/\s*,\s*|\s+(?:and|et)\s+|\s+/).filter(Boolean);
  const days = words.map((w) => WEEKDAYS[w] ?? WEEKDAYS[w.replace(/s$/, "")]);
  if (days.length === 0 || days.some((d) => d === undefined)) return null;
  return { days: [...new Set(days)].sort() };
}

const weekday = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
};

// Does today fall on one of the rule's days? nextDay = the task's date after completion (for "every week").
export function fitsToday(repeat: Repeat, today: string, nextDay: string) {
  return "days" in repeat ? repeat.days.includes(weekday(today)) : weekday(today) === weekday(nextDay);
}
