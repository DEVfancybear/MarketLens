import assert from "node:assert/strict";
import test from "node:test";
import { usTradingDay } from "../../src/services/market-data/usMarketCalendar";

const parse = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const closedDays = (year: number) => {
  const out: string[] = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && usTradingDay(...parse(iso)) === null) out.push(iso);
  }
  return out;
};
const earlyCloses = (year: number) => {
  const out: string[] = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (usTradingDay(...parse(iso))?.closeMinutes === 13 * 60) out.push(iso);
  }
  return out;
};

// NYSE Group 2026, 2027 and 2028 holiday and early closings calendar.
test("weekday holidays match the NYSE calendar 2026-2028", () => {
  assert.deepEqual(closedDays(2026), [
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  ]);
  assert.deepEqual(closedDays(2027), [
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
  ]);
  // New Year's Day 2028 is a Saturday: not observed on Friday 2027-12-31.
  assert.deepEqual(closedDays(2028), [
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
    "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
  ]);
});

test("early closes match the NYSE calendar 2026-2028", () => {
  assert.deepEqual(earlyCloses(2026), ["2026-11-27", "2026-12-24"]);
  assert.deepEqual(earlyCloses(2027), ["2027-11-26"]);
  assert.deepEqual(earlyCloses(2028), ["2028-07-03", "2028-11-24"]);
});

test("a regular day opens 09:30 and closes 16:00; weekends are closed", () => {
  assert.deepEqual(usTradingDay(2026, 12, 11), { openMinutes: 570, closeMinutes: 960 });
  assert.equal(usTradingDay(2026, 12, 12), null);
  assert.equal(usTradingDay(2026, 12, 13), null);
});
