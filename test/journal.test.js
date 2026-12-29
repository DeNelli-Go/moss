import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run as runProgram } from "../src/vm.js";

const host = {
  readFile: (path) => readFileSync(path, "utf8"),
  writeFile: (path, text) => writeFileSync(path, text),
  appendFile: (path, text) => appendFileSync(path, text),
  readBytes: (path) => new Uint8Array(readFileSync(path)),
  writeBytes: (path, data) => writeFileSync(path, data),
  appendBytes: (path, data) => appendFileSync(path, data),
  listDir: (path) => readdirSync(path).sort(),
  makeDir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  removeFile: (path) => {
    rmSync(path, { force: true });
  },
  renameFile: (from, to) => {
    renameSync(from, to);
  },
  fileSize: (path) => statSync(path).size,
};

const run = (path) => runProgram(compileModules(loadModules(path)), { maxSteps: 500_000_000, ...host });

const directory = "/tmp/moss-journal-check";
const path = join(process.cwd(), "test", "fixtures", "journal_check.moss");

test("the journal records a job, survives a reload and resumes where it stopped", () => {
  rmSync(directory, { recursive: true, force: true });
  const output = run(path).output;
  const expected = [
    "[Nelli] holiday clip 1080p.mkv",
    "0",
    "3",
    "2000",
    "500",
    "true",
    "[Nelli] holiday clip 1080p.mkv",
    "/tmp/thumb.jpg",
    "3",
    "0",
    "1",
    "1",
    "false",
    "[Nelli] holiday clip 1080p.mkv",
    "true",
    "1",
    "job1",
    "true",
    "0",
    "true",
    "no job job1 in /tmp/moss-journal-check",
    "true",
    "pre-no extension-post",
    "two.dots.txt",
  ];
  assert.deepEqual(output, expected);
  assert.ok(existsSync(directory), "the journal should have made its directory");
  assert.deepEqual(readdirSync(directory), ["job2.json.tmp"], "only the half-written file the fixture left should remain");
});

test("a job written by one run reads back with the same name in the next", () => {
  rmSync(directory, { recursive: true, force: true });
  const keep = join(process.cwd(), "test", "fixtures", "journal_keep.moss");
  const first = run(keep).output;
  const second = run(keep).output;
  assert.deepEqual(first, second, "the same job should read back the same way twice");
  const text = readFileSync(join(directory, "kept.json"), "utf8");
  const record = JSON.parse(text);
  assert.equal(record.name, "[Nelli] holiday clip 1080p.mkv");
  assert.equal(record.thumbnail, "/tmp/thumb.jpg");
  assert.equal(record.version, 1);
  assert.equal(record.parts.length, 3);
  assert.equal(record.parts[2].offset, 2000);
  assert.equal(record.parts[2].length, 500);
});
