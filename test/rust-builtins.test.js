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
const syntax = new Set(["print"]);
const arms = new Set([...dispatch.matchAll(/"([a-z0-9_]+)"\s*(?:\||=>)/g)].map((hit) => hit[1]));

test("every name in the builtin table has an implementation", () => {
  assert.ok(names.length > 80, `the table should hold the whole surface, and it holds ${names.length}`);
  const missing = names.filter((name) => !arms.has(name));
  assert.deepEqual(missing, [], `names in the table with no arm in call_builtin: ${missing.join(", ")}`);
});

test("every name in the builtin table resolves on the rust engine", { skip: built ? false : "no rust binary" }, () => {
  const directory = mkdtempSync(join(tmpdir(), "moss-builtins-"));
  const unresolved = [];
  for (const name of names.filter((candidate) => !syntax.has(candidate))) {
    const path = join(directory, `${name}.moss`);
    writeFileSync(path, `print type(${name});\n`);
    const result = spawnSync(binary, [path], { encoding: "utf8" });
    if (result.status !== 0) unresolved.push(`${name}: ${(result.stderr || result.stdout).trim()}`);
  }
  assert.deepEqual(unresolved, [], `names the engine cannot resolve: ${unresolved.join("; ")}`);
});

test("the bytecode engine hands every builtin to the one implementation", () => {
  const runtime = readFileSync(join(root, "rust", "src", "vm.rs"), "utf8");
  const entry = readFileSync(join(root, "rust", "src", "main.rs"), "utf8");
  assert.match(runtime, /BUILTIN_HOOK/, "the runtime should consult a hook before its own arms");
  assert.match(entry, /install_builtin_hook/, "the binary should install the hook that reaches call_builtin");
  const at = runtime.indexOf("fn builtin(&mut self");
  const hook = runtime.slice(at, runtime.indexOf("match name {", at));
  assert.match(hook, /BUILTIN_HOOK/, "the hook should be checked before any arm runs");
});

test("a builtin error names the line it happened on", { skip: built ? false : "no rust binary" }, () => {
  const directory = mkdtempSync(join(tmpdir(), "moss-lines-"));
  const path = join(directory, "line.moss");
  writeFileSync(path, 'let first = 1;\nprint bytes_len("not bytes");\n');
  const rust = spawnSync(binary, [path], { encoding: "utf8" });
  const reference = spawnSync(process.execPath, [join(root, "bin", "moss.js"), path], { encoding: "utf8" });
  const rustError = (rust.stderr || "").trim();
  const referenceError = (reference.stderr || "").trim();
  assert.doesNotMatch(rustError, /line 0/, "the engine should not report a builtin error at line 0");
  assert.match(rustError, /:2:/, `the engine should name line 2, and said: ${rustError}`);
  assert.match(referenceError, /:2:/, `the reference should name line 2, and said: ${referenceError}`);
});

test("a builtin called again in the same program sees the same world", { skip: built ? false : "no rust binary" }, () => {
  const directory = mkdtempSync(join(tmpdir(), "moss-repeat-"));
  const path = join(directory, "repeat.moss");
  writeFileSync(
    path,
    'print bytes_len(sha256(bytes_from_codes([1])));\n' +
      'print base64_encode(bytes_from_codes([1, 2, 3]));\n' +
      'print str(json_parse(json_stringify({ a: 1 }))["a"]);\n' +
      'print bytes_len(sha256(bytes_from_codes([1])));\n',
  );
  const rust = spawnSync(binary, [path], { encoding: "utf8" });
  const reference = spawnSync(process.execPath, [join(root, "bin", "moss.js"), path], { encoding: "utf8" });
  assert.equal((rust.stderr || "").trim(), "", "the engine should not complain");
  assert.equal((rust.stdout || "").trim(), (reference.stdout || "").trim(), "both engines should print the same thing");
});
