import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const BINARY = "rust/target/release/moss-rs";
const built = existsSync(BINARY);

const runRust = (file) => {
  const answer = spawnSync(BINARY, [file], { encoding: "utf8" });
  return { output: (answer.stdout || "").trim(), error: (answer.stderr || "").trim(), status: answer.status };
};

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

const runJs = (file) => {
  const bytecode = compileModules(loadModules(file));
  return run(bytecode, { maxSteps: 500_000_000, ...host }).output.join("\n").trim();
};

const unsupported = (path) => {
  const source = readFileSync(path, "utf8");
  if (/heap_stats|gc\(/.test(source)) return "collector";
  if (/http_get|http_post|env\(|serve\(|serve_routes\(/.test(source)) return "host calls";
  return null;
};

const programs = () => [
  ...readdirSync("bench/moss").map((name) => `bench/moss/${name}`),
  ...readdirSync("examples")
    .filter((name) => name.endsWith(".moss"))
    .map((name) => `examples/${name}`)
    .filter((path) => unsupported(path) === null),
];

test("the rust engine is built", { skip: built ? false : "run cargo build --release in rust/" }, () => {
  assert.ok(built);
});

test("the rust engine prints what the reference engine prints", { skip: built ? false : "no rust binary" }, () => {
  const files = programs();
  assert.ok(files.length >= 5, "the comparison needs programs to compare");
  for (const file of files) {
    const reference = runJs(file);
    const rust = runRust(file);
    assert.equal(rust.error, "", `${file}: ${rust.error}`);
    assert.equal(rust.output, reference, `${file} disagrees`);
  }
});
