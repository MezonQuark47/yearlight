import { type Day, longDate, partsOf, weekday, YEAR_DAYS } from "./days.ts";
import { arrival, type Gap, lightYears, NAKED_EYE, type Star } from "./stars.ts";

const absoluteMagnitude = (star: Star): number => star.mag - 5 * Math.log10(lightYears(star) / 32.61563777);

/** What sort of star it is, the way one would say it aloud. */
export function kindOf(star: Star): string {
  const giant = absoluteMagnitude(star) < 2.5;
  if (star.kelvin < 4000) return giant ? "a red giant" : "a red dwarf";
  if (star.kelvin < 5000) return giant ? "an orange giant" : "an orange dwarf";
  if (star.kelvin < 5300) return giant ? "a yellow giant" : "an orange dwarf";
  if (star.kelvin < 6000) return giant ? "a yellow giant" : "a star much like our Sun";
  if (star.kelvin < 7400) return "a yellow-white star";
  return "a white star";
}

export function howToSee(star: Star): string {
  if (star.mag < NAKED_EYE) return "On a dark night you can find it with your own eyes.";
  if (star.mag < 9) return "Binoculars will show it.";
  if (star.mag < 13) return "A small telescope will show it.";
  return "It takes a large telescope to see it.";
}

export const days = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;

/** "A, B and C" */
export const list = (items: readonly string[]): string =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** A line about a day for somebody who is about to choose it. */
export function aboutDay(day: Day, tonight: Day, gap: Gap | null): string {
  if (gap === "future") return "That day is still to come.";
  const light = {
    early: "Its light has not met a star yet.",
    late: "Its light has left the last star on our map behind.",
    near: `Its light is ${((tonight - day) / YEAR_DAYS).toFixed(1)} light-years away tonight.`,
  };
  return `A ${weekday(day)}. ${light[gap ?? "near"]}`;
}

/** Above this, "tonight" would claim more than is known. */
const SURE_DAYS = 30;

/** Where the light of a day is on a given night, measured by one star. */
export function passing(star: Star, day: Day, tonight: Day): { headline: string; dates: string } {
  const there = arrival(star, day);
  const late = tonight - there;
  const margin = `give or take ${days(star.errorDays)}`;
  if (Math.abs(late) <= star.errorDays) {
    const verb = late > 0 ? "reached" : "reaches";
    const when = star.errorDays > SURE_DAYS ? "About now" : "Tonight";
    return { headline: `${when} it is passing ${star.name}`, dates: `The light of ${longDate(day)} ${verb} it on ${longDate(there)}, ${margin}.` };
  }
  return { headline: `It passed ${star.name} ${ago(late)}`, dates: `The light of ${longDate(day)} got there on ${longDate(there)}, ${margin}.` };
}

function ago(count: number): string {
  if (count < 60) return `${spelled(count)} days ago`;
  if (count < 700) return `${spelled(Math.round(count / 30.44))} months ago`;
  return `${spelled(Math.round(count / YEAR_DAYS))} years ago`;
}

const SMALL = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** Next to a star like GJ 65 a small number in figures would read as part of the name. */
const spelled = (count: number): string => SMALL[count - 2] ?? String(count);

/** Well-known stars the light has gone by, at most four and spread along the way. */
export function wayPoints(landmarks: readonly Star[], day: Day): string {
  const step = Math.max(1, (landmarks.length - 1) / 3);
  const picked = new Set<Star>();
  for (let i = 0; i < landmarks.length && picked.size < 4; i += step) picked.add(landmarks[Math.round(i)]!);
  return list([...picked].map((star) => `${star.name} in ${partsOf(arrival(star, day)).year}`));
}
