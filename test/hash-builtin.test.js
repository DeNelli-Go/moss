import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const pattern = (size) => Array.from({ length: size }, (unused, index) => index % 256);
const hex = (algorithm, bytes) => createHash(algorithm).update(Uint8Array.from(bytes)).digest("hex");

test("the sha256 and sha1 builtins agree with the moss libraries and with node", () => {
  const path = join(process.cwd(), "test", "fixtures", "hash_builtin_check.moss");
  const output = run(compileModules(loadModules(path)), { maxSteps: 500_000_000 }).output;
  const inputs = [[], [97, 98, 99], pattern(55), pattern(56), pattern(64), pattern(1000)];
  const expected = [];
  for (const input of inputs) {
    expected.push(hex("sha256", input), hex("sha256", input), hex("sha1", input), hex("sha1", input));
  }
  expected.push("32", "20");
  assert.deepEqual(output, expected);
});
