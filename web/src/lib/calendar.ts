import { type Day, longDate, partsOf } from "./days.ts";
import { lightYears, type Star } from "./stars.ts";

const stamp = (day: Day): string => {
  const { year, month, date } = partsOf(day);
  return `${year}${String(month).padStart(2, "0")}${String(date).padStart(2, "0")}`;
};

const escape = (text: string): string => text.replace(/[\\;,]/g, (c) => `\\${c}`).replaceAll("\n", "\\n");

/** RFC 5545 lines hold 75 bytes; longer ones go on after a space. Everything written here is ASCII. */
const fold = (line: string): string => line.match(/^.{1,75}|.{1,74}/g)!.join("\r\n ");

/**
 * A calendar file with the star the light will have reached on each coming anniversary. The
 * private link is left out on purpose: calendars get synced and shared.
 */
export function calendarFile(visits: readonly { on: Day; star: Star }[], day: Day, made: Date): string {
  const now = made.toISOString().replace(/[-:]|\.\d+/g, "");
  const events = visits.flatMap(({ on, star }) => [
    "BEGIN:VEVENT",
    `UID:${stamp(on)}-${star.number}@yearlight`,
    `DTSTAMP:${now}`,
    `DTSTART;VALUE=DATE:${stamp(on)}`,
    `DTEND;VALUE=DATE:${stamp(on + 1)}`,
    `SUMMARY:${escape(`The light of ${longDate(day)} is at ${star.name}`)}`,
    `DESCRIPTION:${escape(
      `${star.name} is in ${star.constellation}, ${lightYears(star).toFixed(1)} light-years away. ` +
        "Open your private Yearlight link to add this year's plate.",
    )}`,
    "END:VEVENT",
  ]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Yearlight//EN", ...events, "END:VCALENDAR", ""].map((line) => (line ? fold(line) : line)).join("\r\n");
}
