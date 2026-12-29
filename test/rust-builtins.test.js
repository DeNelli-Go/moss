import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = process.cwd();
const binary = join(root, "rust", "target", "release", "moss-rs");
const built = existsSync(binary);
const table = readFileSync(join(root, "rust", "src", "builtins.rs"), "utf8").match(/pub const BUILTINS: \[&str; \d+\] = \[([\s\S]*?)\];/);
const source = readFileSync(join(root, "rust", "src", "engine.rs"), "utf8");
const names = [...table[1].matchAll(/"([a-z0-9_]+)"/g)].map((hit) => hit[1]);
const dispatch = source.slice(source.indexOf("fn call_builtin"), source.indexOf("fn url_of"));
const arms = new Set([...dispatch.matchAll(/"([a-z0-9_]+)"\s*(?:\||=>)/g)].map((hit) => hit[1]));

test("every name in the builtin table has an implementation", () => {
  assert.ok(names.length > 80, `the table should hold the whole surface, and it holds ${names.length}`);
  const missing = names.filter((name) => !arms.has(name));
  assert.deepEqual(missing, [], `names in the table with no arm in call_builtin: ${missing.join(", ")}`);
});

test("every name in the builtin table resolves on the rust engine", { skip: built ? false : "no rust binary" }, () => {
  const directory = mkdtempSync(join(tmpdir(), "moss-builtins-"));
  const unresolved = [];
  for (const name of names) {
    const path = join(directory, `${name}.moss`);
    writeFileSync(path, `print type(${name});\n`);
    const result = spawnSync(binary, [path], { encoding: "utf8" });
    if (result.status !== 0) unresolved.push(`${name}: ${(result.stderr || result.stdout).trim()}`);
  }
  assert.deepEqual(unresolved, [], `names the engine cannot resolve: ${unresolved.join("; ")}`);
});

test("the bytecode engine has no builtin subset of its own", () => {
  const runtime = readFileSync(join(root, "rust", "src", "vm.rs"), "utf8");
  const start = runtime.indexOf('#[cfg(not(target_arch = "wasm32"))]');
  const wasm = runtime.indexOf('#[cfg(target_arch = "wasm32")]');
  assert.ok(start > 0 && wasm > start, "the two dispatchers should be marked by their target");
  const native = runtime.slice(start, wasm);
  assert.match(native, /call_builtin/, "the native engine should hand every name to one implementation");
  assert.doesNotMatch(native, /does not know/, "the native engine should not answer that it does not know a name");
});
