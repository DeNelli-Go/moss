import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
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

const fixture = join(process.cwd(), "test", "fixtures", "shadow.moss");
const expected = [
  "param argument",
  "module helper",
  "touched x!",
  "10",
  "module value",
  "inner in outer out",
  "reads kept",
  "loop a",
  "loop b",
  "outside",
  "0",
];

test("a parameter is the parameter, even when a module-level name is the same", () => {
  const output = runProgram(compileModules(loadModules(fixture)), { maxSteps: 500_000_000, ...host }).output;
  assert.deepEqual(output, expected);
});

test("a parameter still shadows its own module name and leaves the module value alone", () => {
  const output = runProgram(compileModules(loadModules(fixture)), { maxSteps: 500_000_000, ...host }).output;
  assert.equal(output[3], "10", "the module counter should not change");
  assert.equal(output[4], "module value", "the module value should not change");
  assert.equal(output[9], "outside", "the loop variable should not escape the loop");
});

const BINARY = "rust/target/release/moss-rs";
const built = existsSync(BINARY);

test("both engines read a shadowed parameter the same way", { skip: built ? false : "run cargo build --release in rust/" }, () => {
  const answer = spawnSync(BINARY, [fixture], { encoding: "utf8" });
  assert.equal(answer.status, 0, answer.stderr);
  assert.deepEqual(answer.stdout.trimEnd().split("\n"), expected);
});
