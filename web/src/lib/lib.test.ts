import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { calendarFile } from "./calendar.ts";
import { starAddress, toStroops } from "./chain.ts";
import { dayFrom, daysIn, longDate, nextAnniversary, weekday } from "./days.ts";
import { giftsTo, toCsv } from "./gifts.ts";
import { fromFragment, keyOf, newLink, seal, toFragment } from "./keepsake.ts";
import { hashLeaf, MerkleTree } from "./merkle.ts";
import { arrival, Catalogue, isReached, seenFromNorth, sunMagnitudeFrom } from "./stars.ts";
import { aboutDay, kindOf, list, passing, wayPoints } from "./words.ts";

const catalogue = new Catalogue(JSON.parse(readFileSync(new URL("../../public/sky/neighbours.json", import.meta.url), "utf8")));
const TONIGHT = dayFrom(2026, 12, 23)!;
const JUNE_1987 = dayFrom(1987, 6, 14)!;

describe("days", () => {
  it("counts from 1970 in both directions", () => {
    expect(dayFrom(1970, 1, 1)).toBe(0);
    expect(dayFrom(1969, 12, 31)).toBe(-1);
    expect(longDate(dayFrom(1950, 5, 1)!)).toBe("1 May 1950");
  });

  it("knows which dates exist", () => {
    expect(dayFrom(2023, 2, 29)).toBeNull();
    expect(dayFrom(2024, 2, 29)).not.toBeNull();
    expect(dayFrom(2024, 13, 1)).toBeNull();
  });

  it("knows months and weekdays, also before 1970", () => {
    expect([daysIn(1987, 6), daysIn(1987, 2), daysIn(1988, 2)]).toEqual([30, 28, 29]);
    expect(weekday(JUNE_1987)).toBe("Sunday");
    expect(weekday(dayFrom(1961, 4, 12)!)).toBe("Wednesday");
  });

  it("finds the next anniversary, also for 29 February", () => {
    expect(longDate(nextAnniversary(JUNE_1987, TONIGHT))).toBe("14 June 2027");
    expect(longDate(nextAnniversary(JUNE_1987, dayFrom(2027, 6, 14)!))).toBe("14 June 2028");
    expect(longDate(nextAnniversary(dayFrom(2000, 2, 29)!, TONIGHT))).toBe("28 February 2027");
  });
});

describe("the catalogue", () => {
  it("matches its Merkle root", () => {
    expect(bytesToHex(new MerkleTree(catalogue.stars).root)).toBe(catalogue.root);
  });

  it("proves every star it lists", () => {
    const tree = new MerkleTree(catalogue.stars);
    const contractFile = readFileSync(new URL("../../../contract/testdata/catalogue.txt", import.meta.url), "utf8");
    expect(contractFile).toContain(`root ${catalogue.root}`);
    for (const line of contractFile.split("\n").filter((l) => l.startsWith("star "))) {
      const [, number, , , ...proof] = line.split(" ");
      const star = catalogue.get(Number(number))!;
      expect(catalogue.proof(star).map(bytesToHex)).toEqual(proof);
    }
    expect(tree.proof(0).length).toBe(Math.ceil(Math.log2(catalogue.stars.length)));
  });

  it("hashes a leaf as 17 bytes", () => {
    expect(bytesToHex(hashLeaf({ number: 1, lightDays: 2, errorDays: 3 }))).toHaveLength(64);
    expect(() => new MerkleTree([])).toThrow();
  });

  it("says which days it has no star for", () => {
    const gap = (year: number) => catalogue.gap(dayFrom(year, 6, 14)!, TONIGHT);
    expect([1931, 1942, 1945, 1987, 2022, 2024, 2027].map(gap)).toEqual(["late", "late", null, null, null, "early", "future"]);
    expect(aboutDay(JUNE_1987, TONIGHT, gap(1987))).toBe("A Sunday. Its light is 39.5 light-years away tonight.");
    expect(aboutDay(dayFrom(2024, 6, 14)!, TONIGHT, gap(2024))).toBe("A Friday. Its light has not met a star yet.");
  });

  it("has no star brighter than Sirius", () => {
    const [brightest] = [...catalogue.stars].sort((a, b) => a.mag - b.mag);
    expect(brightest!.name).toBe("Sirius");
  });

  it("knows the neighbours", () => {
    const [first] = catalogue.stars;
    expect(first).toMatchObject({ number: 3591, name: "Proxima Centauri", constellation: "Centaurus" });
    const sirius = catalogue.stars.find((s) => s.name === "Sirius")!;
    expect(sirius.lightDays / 365.25).toBeCloseTo(8.6, 1);
    // From Alpha Centauri the Sun is a bright star in Cassiopeia.
    const alpha = catalogue.stars.find((s) => s.name === "Rigil Kentaurus")!;
    expect(alpha.sunIn).toBe("Cassiopeia");
    expect(sunMagnitudeFrom(alpha)).toBeCloseTo(0.4, 1);
  });
});

describe("where the light is", () => {
  // Stars are crowded far out and sparse close by, so older days find a closer match.
  it.each([
    [1947, 1984, 45],
    [1985, 1994, 90],
    [1995, 2014, 365],
  ])("finds a star for any day from %i to %i, at most %i days off", (from, to, most) => {
    for (let day = dayFrom(from, 1, 1)!; day <= dayFrom(to, 12, 31)!; day += 41) {
      const star = catalogue.at(day, TONIGHT)!;
      expect(isReached(star, day, TONIGHT)).toBe(true);
      expect(Math.abs(arrival(star, day) - TONIGHT)).toBeLessThanOrEqual(most);
    }
  });

  it("does not claim a star for a day too recent to have reached one", () => {
    const day = dayFrom(2025, 3, 3)!;
    expect(catalogue.at(day, TONIGHT)).toBeNull();
    expect(catalogue.next(day, TONIGHT)!.name).toBe("Proxima Centauri");
  });

  it("offers a star the eye can see", () => {
    const star = catalogue.lastVisible(JUNE_1987, TONIGHT, seenFromNorth)!;
    expect(star.name).toBe("Porrima");
    expect(star.mag).toBeLessThan(6);
  });

  it("goes further out every year", () => {
    const now = catalogue.at(JUNE_1987, TONIGHT)!;
    const visits = catalogue.comingYears(JUNE_1987, TONIGHT, now.lightDays, 5);
    expect(visits).toHaveLength(5);
    const distances = [now, ...visits.map((v) => v.star)].map((s) => s.lightDays);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });
});

describe("what the site says", () => {
  const named = (name: string) => catalogue.stars.find((star) => star.name === name)!;

  it("calls the stars what they are", () => {
    expect(["Proxima Centauri", "Vega", "Arcturus", "Pollux", "18 Scorpii"].map((name) => kindOf(named(name)))).toEqual([
      "a red dwarf", "a white star", "an orange giant", "an orange giant", "a star much like our Sun",
    ]);
  });

  it("only says tonight when tonight is within the error", () => {
    const near = catalogue.at(JUNE_1987, TONIGHT)!;
    expect(passing(near, JUNE_1987, TONIGHT)).toEqual({
      headline: "Tonight it is passing GJ 11346",
      dates: "The light of 14 June 1987 reaches it on 24 December 2026, give or take 5 days.",
    });
    expect(passing(named("Vega"), JUNE_1987, TONIGHT).headline).toBe("It passed Vega 14 years ago");
    expect(passing(named("Hamal"), dayFrom(1961, 4, 12)!, TONIGHT).headline).toBe("About now it is passing Hamal");
    expect(passing(named("Kruger 60"), dayFrom(2013, 7, 20)!, TONIGHT).headline).toBe("It passed Kruger 60 five months ago");
  });

  it("names a few stars along the way", () => {
    expect(wayPoints(catalogue.landmarks(JUNE_1987, TONIGHT), JUNE_1987)).toBe(
      "Proxima Centauri in 1991, Procyon in 1998, Vega in 2012 and Arcturus in 2024",
    );
    expect(list(["one"])).toBe("one");
    expect(wayPoints([], JUNE_1987)).toBe("");
  });

  it("moves on only to stars the light has really passed", () => {
    const next = catalogue.latest(JUNE_1987, TONIGHT, named("Arcturus").lightDays)!;
    expect(arrival(next, JUNE_1987)).toBeLessThanOrEqual(TONIGHT);
    expect(catalogue.latest(JUNE_1987, TONIGHT, next.lightDays)).toBeNull();
  });
});

describe("the calendar", () => {
  const visits = catalogue.comingYears(JUNE_1987, TONIGHT, 0, 5);
  const file = calendarFile(visits, JUNE_1987, new Date(Date.UTC(2026, 11, 23, 9)));

  it("has one event on every coming anniversary", () => {
    expect(file.match(/^DTSTART;VALUE=DATE:.*$/gm)!.map((line) => line.trim().slice(-8))).toEqual([
      "20270614", "20280614", "20290614", "20300614", "20310614",
    ]);
    expect(file).toContain("SUMMARY:The light of 14 June 1987 is at GJ 211 A");
  });

  it("keeps to the format's line length and line ends", () => {
    expect(file.split("\r\n").every((line) => line.length <= 75 && !line.includes("\n"))).toBe(true);
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("a cause's gift book", () => {
  const CAUSE = "GCAUSE";
  const at = { created_at: "2026-12-23T20:15:00Z", transaction_hash: "ab12" };
  const records = [
    { ...at, type: "invoke_host_function", asset_balance_changes: [
      { type: "transfer", asset_type: "native", from: "GA", to: CAUSE, destination_muxed_id: "4607", amount: "25.0000000" },
      { type: "transfer", asset_type: "native", from: "GA", to: "GSOMEONE", amount: "3.0000000" },
    ] },
    { ...at, type: "payment", asset_type: "native", from: "GB", to: CAUSE, to_muxed_id: "4607", amount: "3.5000000" },
    { ...at, type: "payment", asset_type: "native", from: "GC", to: CAUSE, amount: "7.0000000" },
    { ...at, type: "payment", asset_type: "credit_alphanum4", from: "GD", to: CAUSE, amount: "9.0000000" },
    { ...at, type: "payment", asset_type: "native", from: CAUSE, to: "GE", amount: "1.0000000" },
    { ...at, type: "create_account" },
  ];

  it("lists the lumens that came in, each with its star", () => {
    expect(giftsTo(CAUSE, records).map(({ from, lumens, star, direct }) => [from, lumens, star, direct])).toEqual([
      ["GA", 25, 4607, false],
      ["GB", 3.5, 4607, true],
      ["GC", 7, null, true],
    ]);
  });

  it("can be kept as a spreadsheet", () => {
    const [head, first, , last] = toCsv(giftsTo(CAUSE, records), (n) => catalogue.get(n)).split("\r\n");
    expect(head).toBe("time (UTC),lumens,star number,star,constellation,from,sent by,transaction");
    expect(first).toBe("2026-12-23T20:15:00.000Z,25,4607,Vega,Lyra,GA,plate,ab12");
    expect(last).toBe("2026-12-23T20:15:00.000Z,7,,,,GC,wallet,ab12");
  });
});

describe("the private link", () => {
  const link = newLink({ name: "Ayşe Nur", message: "Kedileri çok severdi.\nHâlâ seviyoruz." });

  it("survives being copied", () => {
    expect(fromFragment(`#${toFragment(link)}`)).toEqual(link);
  });

  it("is refused when it is damaged", () => {
    expect(fromFragment("")).toBeNull();
    expect(fromFragment("#about")).toBeNull();
    expect(fromFragment(`#${toFragment(link).slice(4)}`)).toBeNull();
  });

  it("seals the words with its own secret", () => {
    const same = newLink(link.words);
    expect(bytesToHex(seal(same))).not.toBe(bytesToHex(seal(link)));
    expect(bytesToHex(seal({ ...link, words: { ...link.words, name: "Ayse Nur" } }))).not.toBe(bytesToHex(seal(link)));
    expect(keyOf(link)).toHaveLength(32);
  });
});

describe("star addresses", () => {
  it("carry the star's number for accounts and contracts", () => {
    expect(starAddress("GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7", 2292)).toMatch(/^M[A-Z2-7]{68}$/);
    expect(starAddress("CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526", 2292)).toMatch(/^W[A-Z2-7]{68}$/);
  });

  it("turn lumens into stroops without rounding away a gift", () => {
    expect(toStroops(25)).toBe(250_000_000n);
    expect(toStroops(1.1)).toBe(11_000_000n);
    expect(hexToBytes("00")).toHaveLength(1);
  });
});
