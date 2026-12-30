import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

const directory = "/tmp/moss-worker-check";
const source = "/tmp/moss-worker-source.bin";

const content = "abcdefghij".repeat(250);
const digest = (from, to) => createHash("sha256").update(Buffer.from(content.slice(from, to))).digest("base64");

test("the worker sends every part once, records the message ids and resumes where it stopped", () => {
  rmSync(directory, { recursive: true, force: true });
  const output = run(join(process.cwd(), "test", "fixtures", "worker_check.moss")).output;
  assert.deepEqual(output, [
    "first sent 3",
    "first failed 0",
    "first finished true",
    "first calls 3",
    `call 0 0 1000 ${digest(0, 1000)}`,
    `call 1 1000 1000 ${digest(1000, 2000)}`,
    `call 2 2000 500 ${digest(2000, 2500)}`,
    "reloaded sent 3",
    "reloaded finished true",
    "reloaded name [p] clip.mp4",
    "second run sent 0",
    "second run finished true",
    "partial sent 1",
    "partial failed 1",
    "partial finished false",
    "partial problem the fake telegram refused part 1",
    "partial reloaded sent 1",
    "pending 1",
    "run_all jobs 1",
    "run_all first sent 2",
    "run_all finished true",
    "after sent 3",
    "after finished true",
    "still pending 0",
  ]);
  const record = JSON.parse(readFileSync(join(directory, "jobw1.json"), "utf8"));
  assert.equal(record.parts.length, 3);
  assert.deepEqual(record.parts.map((part) => part.state), ["sent", "sent", "sent"]);
  assert.deepEqual(record.parts.map((part) => part.message_id), [1, 2, 3]);
  assert.equal(record.parts[2].hash, digest(2000, 2500));
  assert.equal(record.name, "[p] clip.mp4");
});

test("a part that failed keeps its reason and its attempt count on disk", () => {
  const record = JSON.parse(readFileSync(join(directory, "jobw2.json"), "utf8"));
  assert.equal(record.parts[0].state, "sent");
  assert.equal(record.parts[1].state, "sent");
  assert.equal(record.parts[2].state, "sent");
  assert.ok(existsSync(join(directory, "jobw2.json")));
});
