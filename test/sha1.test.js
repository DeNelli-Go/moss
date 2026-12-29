import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const pattern = (size) => Uint8Array.from({ length: size }, (unused, index) => index % 256);
const hex = (bytes) => createHash("sha1").update(bytes).digest("hex");
const rotl = (value, bits) => ((value << bits) | (value >>> (32 - bits))) >>> 0;

test("sha1 agrees with the reference implementation", () => {
  const path = join(process.cwd(), "test", "fixtures", "sha1_check.moss");
  const output = run(compileModules(loadModules(path)), { maxSteps: 500_000_000 }).output;
  const expected = [
    hex(Buffer.alloc(0)),
    hex(Buffer.from("abc")),
    hex(Buffer.from("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")),
    hex(pattern(55)),
    hex(pattern(56)),
    hex(pattern(64)),
    hex(pattern(1000)),
    hex(Buffer.from("abc")),
    String(rotl(1, 1)),
    String(rotl(305419896, 4)),
  ];
  assert.deepEqual(output, expected);
});
