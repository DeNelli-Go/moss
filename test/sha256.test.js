import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const pattern = (size) => Uint8Array.from({ length: size }, (unused, index) => index % 256);
const hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("sha256 agrees with the reference implementation", () => {
  const path = join(process.cwd(), "test", "fixtures", "sha256_check.moss");
  const output = run(compileModules(loadModules(path)), { maxSteps: 500_000_000 }).output;
  const expected = [
    hex(Buffer.alloc(0)),
    hex(Buffer.from("abc")),
    hex(Buffer.from("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")),
    hex(pattern(55)),
    hex(pattern(56)),
    hex(pattern(64)),
    hex(pattern(1000)),
    String((4294967295 ^ 305419896) >>> 0),
    String(4294967295 & 305419896),
    String(((1 >>> 1) | (1 << 31)) >>> 0),
    String(4294967295 >>> 24),
    hex(Buffer.from("abc")),
  ];
  assert.deepEqual(output, expected);
});
