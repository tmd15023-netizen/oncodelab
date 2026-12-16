import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import { programPages } from "../server/program-pages.js";

const root = new URL("../", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");
const programs = JSON.parse(read("scripts/programs.json"));
const rotation = vm.runInNewContext(read("js/program-rotation.js") + "\nglobalThis.OncodeProgramRotation");
const ids = (items) => Array.from(items, (item) => item.id);

test("program order is stable within ten minutes and changes at the boundary", () => {
  const start = Date.UTC(2026, 11, 16, 9, 0);
  const first = ids(rotation.shuffleAt(programs, start));
  assert.deepEqual(first, ids(rotation.shuffleAt(programs, start + 599_999)));
  const next = ids(rotation.shuffleAt(programs, start + 600_000));
  assert.notDeepEqual(first, next);
  assert.notDeepEqual(first.slice(0, 4), next.slice(0, 4));
  assert.equal(rotation.bucketAt(start + 599_999) + 1, rotation.bucketAt(start + 600_000));
  assert.equal(rotation.delayUntilNext(start), 600_025);
  assert.equal(rotation.delayUntilNext(start + 599_999), 26);
});

test("rotation never drops, duplicates, or mutates programs and always selects four distinct items", () => {
  const original = ids(programs);
  for (let bucket = 0; bucket < 144; bucket += 1) {
    const ordered = ids(rotation.shuffleAt(programs, bucket * 600_000));
    assert.equal(ordered.length, 27);
    assert.equal(new Set(ordered).size, 27);
    assert.deepEqual([...ordered].sort(), [...original].sort());
    assert.equal(new Set(ordered.slice(0, 4)).size, 4);
  }
  assert.deepEqual(ids(programs), original);
});

test("every plan program has an image, specific curriculum, rendered detail page, and working route", () => {
  assert.equal(programs.length, 27);
  assert.deepEqual(["edtech", "genai", "camp"].map((group) => programs.filter((p) => p.group === group).length), [10, 13, 4]);
  const sources = JSON.parse(read("scripts/asset-sources.json"));
  assert.equal(sources.filter((item) => item.kind === "provided-banner").length, 18);
  const config = JSON.parse(read("vercel.json"));
  for (const program of programs) {
    assert.equal(program.goals.length, 3, program.id);
    assert.ok(program.contents.length >= 4, program.id);
    assert.ok(program.sessions.length >= 4, program.id);
    assert.ok(program.sessions.every((row) => row.length === 3 && row.every((text) => text.trim().length > 3)), program.id);
    assert.ok(fs.statSync(new URL(`images/programs/${program.id}.webp`, root)).size > 1000);
    const name = `program-${program.id}`;
    const html = read(`${name}.html`);
    for (const text of ["교육목표", "교육내용", "차시별 진행 예시", "진행 예시입니다"]) assert.ok(html.includes(text), `${program.id}: ${text}`);
    assert.equal((html.match(/<th scope="row">/g) || []).length, program.sessions.length);
    assert.ok(programPages.includes(name));
    assert.ok(config.rewrites.some((route) => route.source === `/${name}` && route.destination === `/${name}.html`));
    assert.ok(config.redirects.some((route) => route.source === `/${name}.html` && route.destination === `/${name}`));
    assert.ok(read("sitemap.xml").includes(`https://www.oncodelab.co.kr/${name}</loc>`));
  }
});

test("homepage has four fallback cards and templates for all programs; catalog links all details", () => {
  const home = read("index.html");
  const module = home.split("<!-- education-programs:start -->")[1].split("<!-- education-programs:end -->")[0];
  const visible = module.split("<template")[0];
  assert.equal((visible.match(/data-program-id=/g) || []).length, 4);
  assert.equal((module.match(/<template data-program-template=/g) || []).length, 27);
  assert.ok(module.includes('href="program"'));
  const catalog = read("program.html");
  assert.equal((catalog.match(/class="edu-card"/g) || []).length, 27);
  for (const program of programs) assert.ok(catalog.includes(`href="program-${program.id}"`));
});
