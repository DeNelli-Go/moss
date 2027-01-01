import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const BINARY = "rust/target/release/moss-rs";
const built = existsSync(BINARY);

const project = (files) => {
  const directory = mkdtempSync(join(tmpdir(), "moss-rust-modules-"));
  for (const [path, source] of Object.entries(files)) {
    const full = join(directory, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, source);
  }
  return join(directory, "main.moss");
};

const rust = (entry) => {
  const answer = spawnSync(BINARY, [entry], { encoding: "utf8" });
  return { out: (answer.stdout || "").trim(), err: (answer.stderr || "").replace(/^moss-rs: /, "").trim() };
};

const reference = (entry) => {
  try {
    return { out: run(compileModules(loadModules(entry)), { maxSteps: 500_000_000 }).output.join("\n").trim(), err: "" };
  } catch (error) {
    return { out: "", err: error.message.replace(/^moss: /, "").trim() };
  }
};

const both = (files) => {
  const entry = project(files);
  return { js: reference(entry), rs: rust(entry) };
};

test("the rust engine is built for the module comparison", { skip: built ? false : "run cargo build --release in rust/" }, () => {
  assert.ok(built);
});

test("both engines run the same multi-file project", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "lib/text.moss": 'module text;\nfn shout(s) { return upper(s) + "!"; }\nexport fn title(s) { return shout(s); }\nexport let version = 1;',
    "lib/other.moss": 'module other;\nfn shout(s) { return "<<" + s + ">>"; }\nexport fn wrap(s) { return shout(s); }',
    "main.moss": 'import "lib/text.moss" as text;\nimport "lib/other.moss";\nprint(text.title("hi"));\nprint(other.wrap("hi"));\nprint(text.version);',
  });
  assert.deepEqual(js, { out: "HI!\n<<hi>>\n1", err: "" });
  assert.deepEqual(rs, js);
});

test("both engines keep a module's private names out of reach", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "lib/text.moss": "module text;\nfn shout(s) { return s; }\nexport fn title(s) { return shout(s); }",
    "main.moss": 'import "lib/text.moss" as text;\nprint(text.shout("x"));',
  });
  assert.match(js.err, /^text has no export called shout at .*main\.moss:2:\d+$/);
  assert.match(rs.err, /^text has no export called shout at .*main\.moss:2:\d+$/);
  assert.equal(rs.err.replace(/:\d+$/, ""), js.err.replace(/:\d+$/, ""));
});

test("both engines name the file in a circular import", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "a.moss": 'import "b.moss" as b;\nprint(b.fb());',
    "b.moss": 'import "a.moss" as a;\nexport fn fb() { return 2; }',
    "main.moss": 'import "a.moss" as a;\nprint(a.fb());',
  });
  assert.match(js.err, /^circular import of .*a\.moss at .*b\.moss:1:\d+$/);
  assert.deepEqual(rs, js);
});

test("both engines refuse two modules with one name", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "one.moss": "module same;\nexport fn f1() { return 1; }",
    "two.moss": "module same;\nexport fn f2() { return 2; }",
    "main.moss": 'import "one.moss" as one;\nimport "two.moss" as two;\nprint(one.f1() + two.f2());',
  });
  assert.match(js.err, /^two modules are both called same at .*main\.moss:2:\d+$/);
  assert.deepEqual(rs, js);
});

test("both engines share one copy of an imported module", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "lib/counter.moss": "export let count = 0;\nexport fn bump() {\n  count = count + 1;\n  return count;\n}",
    "main.moss": 'import "lib/counter.moss" as a;\nimport "lib/counter.moss" as b;\nprint(a.bump());\nprint(b.bump());\nprint(a.count);',
  });
  assert.deepEqual(js, { out: "1\n2\n0", err: "" });
  assert.deepEqual(rs, js);
});

test("both engines take a module's name from its file when it declares none", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "lib/greet.moss": 'export fn hello(n) { return "hello " + n; }',
    "main.moss": 'import "lib/greet.moss";\nprint(greet.hello("moss"));',
  });
  assert.deepEqual(js, { out: "hello moss", err: "" });
  assert.deepEqual(rs, js);
});

test("both engines read a package import out of moss_modules", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({
    "moss.json": '{"name":"demo","version":"1.0.0","dependencies":{}}',
    "moss_modules/owner/repo/text.moss": 'module text;\nexport fn title(s) { return upper(s); }',
    "main.moss": 'import pkg:owner/repo/text as text;\nprint(text.title("hi"));',
  });
  assert.equal(js.out, "HI");
  assert.deepEqual(rs, js);
});

test("both engines say what a package import has to look like", { skip: built ? false : "no rust binary" }, () => {
  const { js, rs } = both({ "moss.json": '{"name":"demo","version":"1.0.0","dependencies":{}}', "main.moss": "import pkg:text as text;\nprint(1);" });
  assert.match(js.err, /pkg:owner\/repo\/path/);
  assert.match(rs.err, /pkg:owner\/repo\/path/);
});
