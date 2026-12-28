import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { spawnSync } from "node:child_process";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const BINARY = "rust/target/release/moss-rs";
const built = existsSync(BINARY);

const project = (files) => {
  const directory = mkdtempSync(join(tmpdir(), "moss-positions-"));
  for (const [path, source] of Object.entries(files)) {
    const full = join(directory, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, source);
  }
  return join(directory, "main.moss");
};

const jsError = (entry) => {
  try {
    run(compileModules(loadModules(entry)), { maxSteps: 500_000_000 });
    return "";
  } catch (error) {
    return error.message;
  }
};

const rustError = (entry) => {
  const answer = spawnSync(BINARY, [entry], { encoding: "utf8" });
  return (answer.stderr || "").trim();
};

const position = (message) => {
  const found = message.match(/([^\s:]+\.moss):(\d+):(\d+)/);
  return found ? { file: basename(found[1]), line: Number(found[2]), column: Number(found[3]) } : null;
};

test("the rust engine is built for the position comparison", { skip: built ? false : "run cargo build --release in rust/" }, () => {
  assert.ok(built);
});

test("both engines say where a runtime error happened, with a file, a line and a column", { skip: built ? false : "no rust binary" }, () => {
  const entry = project({ "main.moss": "let xs = [1, 2, 3];\nprint(xs[10]);" });
  const js = jsError(entry);
  const rs = rustError(entry);
  assert.match(js, /index 10 is outside a list of 3 at .*main\.moss:2:\d+$/);
  assert.match(rs, /^moss-rs: index 10 is outside a list of 3 at .*main\.moss:2:\d+$/);
  assert.deepEqual(position(js), position(rs));
  assert.equal(position(js).line, 2);
});

test("a runtime error inside a module names the module's own file", { skip: built ? false : "no rust binary" }, () => {
  const entry = project({
    "lib/bad.moss": "export fn pick(xs) {\n  return xs[7];\n}",
    "main.moss": 'import "lib/bad.moss" as bad;\nlet xs = [1, 2];\nprint(bad.pick(xs));',
  });
  const js = jsError(entry);
  const rs = rustError(entry);
  assert.match(js, /at .*lib\/bad\.moss:2:\d+$/);
  assert.match(rs, /^moss-rs: .* at .*lib\/bad\.moss:2:\d+$/);
  assert.deepEqual(position(js), position(rs));
  assert.equal(position(js).file, "bad.moss");
  assert.equal(position(js).line, 2);
});

test("a runtime error keeps its position through a function call", { skip: built ? false : "no rust binary" }, () => {
  const entry = project({ "main.moss": "fn inner(n) {\n  return n + nil;\n}\n\nfn outer(n) {\n  return inner(n);\n}\n\nprint(outer(1));" });
  const js = jsError(entry);
  const rs = rustError(entry);
  assert.match(js, /main\.moss:2:\d+$/);
  assert.match(rs, /main\.moss:2:\d+$/);
  assert.deepEqual(position(js), position(rs));
});
