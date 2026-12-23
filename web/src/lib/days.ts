/** Whole days since 1 January 1970, UTC. Earlier days are negative, as in the contract. */
export type Day = number;

const MS_PER_DAY = 86_400_000;

/** Julian year in days, the one a light-year is defined by. */
export const YEAR_DAYS = 365.25;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const today = (): Day => Math.floor(Date.now() / MS_PER_DAY);

/** Returns null for dates that do not exist, such as 31 February. */
export function dayFrom(year: number, month: number, date: number): Day | null {
  const ms = Date.UTC(year, month - 1, date);
  const back = new Date(ms);
  const exists = back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === date;
  return exists ? ms / MS_PER_DAY : null;
}

export function partsOf(day: Day): { year: number; month: number; date: number } {
  const d = new Date(day * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, date: d.getUTCDate() };
}

/** "14 June 1987" */
export function longDate(day: Day): string {
  const { year, month, date } = partsOf(day);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** "June 1987" */
export function monthAndYear(day: Day): string {
  const { year, month } = partsOf(day);
  return `${MONTHS[month - 1]} ${year}`;
}

export const monthName = (month: number): string => MONTHS[month - 1] ?? "";

export const daysIn = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

export const weekday = (day: Day): string => WEEKDAYS[new Date(day * MS_PER_DAY).getUTCDay()]!;

/** The first time this day of the year comes round again after `from`. 29 February falls back to the 28th. */
export function nextAnniversary(day: Day, from: Day): Day {
  const { month, date } = partsOf(day);
  for (let year = partsOf(from).year; ; year++) {
    const candidate = dayFrom(year, month, date) ?? dayFrom(year, month, date - 1)!;
    if (candidate > from) return candidate;
  }
}
