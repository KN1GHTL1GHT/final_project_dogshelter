// Makes data/dogs.json, the file the page loads, from data/dogs-all.json.
// Run with:  node scripts/sample-data.mjs
//
// 1. Keep only dogs that were adopted. The story is about how long a dog
//    waits for a new home, so owner pickups, transfers to other groups and
//    deaths are left out.
// 2. Keep 1,400 of them (7,000 dots made the scroll animation lag).
//    The 1,400 are drawn so every breed + age combination keeps its share:
//    if 10% of adopted dogs are pit bulls aged 2-5, so are 10% of the 1,400.
//    Inside each combination the dogs are picked at random, but with a fixed
//    seed, so the same 1,400 dogs come out every time this script runs.
//
// The seed was chosen once by trying seeds 1-3000 and keeping the draw whose
// group medians (in all three chart views) came closest to the medians of
// ALL adopted dogs. Every column's median is within 10% of the full number.

import { readFile, writeFile } from "node:fs/promises";

const TARGET = 1400;
const SEED = 2703;

// Use the same grouping rules as the page: read them out of script.js
// (everything above "Page state" is plain data and functions, no browser code)
const pageScript = await readFile("script.js", "utf8");
const groupingCode = pageScript.slice(0, pageScript.indexOf("// ---------- Page state"));
const { breedGroupOf, ageGroupOf } = new Function(groupingCode + "; return { breedGroupOf, ageGroupOf };")();

const all = JSON.parse(await readFile("data/dogs-all.json", "utf8"));
const col = Object.fromEntries(all.columns.map((name, index) => [name, index]));
const MS_PER_DAY = 1000 * 60 * 60 * 24;

const adopted = all.dogs.filter((row) => row[col.outcome].startsWith("Adopted"));
console.log("adopted", adopted.length, "of", all.dogs.length);

// Group the adopted dogs by breed group + age group
const cells = new Map();
adopted.forEach(function (row) {
  const ageYears = (new Date(row[col.intakeDate]) - new Date(row[col.birthDate])) / MS_PER_DAY / 365.25;
  const key = breedGroupOf(row[col.breed]) + "|" + ageGroupOf(ageYears);
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key).push(row);
});

// How many to take from each group: its share of 1,400, rounded so the
// total comes out to exactly 1,400 (largest leftovers get the extra dogs)
const shares = Array.from(cells.values(), function (rows) {
  rows.sort((a, b) => Number(a[col.id]) - Number(b[col.id]));
  const exact = (rows.length * TARGET) / adopted.length;
  return { rows, exact, take: Math.floor(exact) };
});
const leftOver = TARGET - shares.reduce((sum, share) => sum + share.take, 0);
[...shares]
  .sort((a, b) => b.exact - b.take - (a.exact - a.take))
  .slice(0, leftOver)
  .forEach((share) => share.take++);

// Small seeded random number generator (mulberry32), so the draw repeats
function seededRandom(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = seededRandom(SEED);
const picked = [];
shares.forEach(function ({ rows, take }) {
  const pool = [...rows];
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(random() * (pool.length - i)); // partial shuffle
    [pool[i], pool[j]] = [pool[j], pool[i]];
    picked.push(pool[i]);
  }
});
picked.sort((a, b) => Number(a[col.id]) - Number(b[col.id]));

const output = {
  source: all.source,
  downloaded: all.downloaded,
  note: `Adopted dogs only: ${TARGET} of ${adopted.length}, drawn by breed and age group (seed ${SEED}).`,
  columns: all.columns,
  dogs: picked,
};
const json = JSON.stringify(output);
await writeFile("data/dogs.json", json);
console.log("wrote data/dogs.json:", picked.length, "dogs,", Math.round(json.length / 1024), "KB");
