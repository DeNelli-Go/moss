import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash } from "node:crypto";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const count = (size, step) => Array.from({ length: size }, (unused, index) => (index * step) % 256);
const hex = (bytes) => Buffer.from(bytes).toString("hex");
const ctr = (key, iv, data) => {
  const cipher = createCipheriv("aes-256-ctr", Buffer.from(key), Buffer.from(iv));
  return [...Buffer.concat([cipher.update(Buffer.from(data)), cipher.final()])];
};
const advance = (iv, blocks) => {
  const value = BigInt("0x" + hex(iv)) + BigInt(blocks);
  return [...Buffer.from(value.toString(16).padStart(32, "0"), "hex")];
};

const output = () => {
  const path = join(process.cwd(), "test", "fixtures", "transport_check.moss");
  return run(compileModules(loadModules(path)), { maxSteps: 500_000_000 }).output;
};

test("the framing carries the length the spec asks for", () => {
  const lines = output();
  assert.equal(lines[0], hex([1, 1, 2, 3, 4]), "abridged: one byte of words, then the payload");
  assert.equal(lines[1], hex([127, 150, 0, 0, ...count(600, 1)]), "abridged: 0x7f and three length bytes above 126 words");
  assert.equal(lines[2], hex([129, 1, 2, 3, 4]), "abridged: the quick ack flag is the high bit of the length byte");
  assert.equal(lines[3], "4");
  assert.equal(lines[4], "600");
  assert.equal(lines[5], hex([4, 0, 0, 0, 1, 2, 3, 4]), "intermediate: a little-endian length, then the payload");
  assert.equal(lines[6], "4");
  assert.equal(lines[7], hex([6, 0, 0, 0, 1, 2, 3, 4, 0, 0]), "padded intermediate counts the padding in the length");
});

test("ctr mode agrees with node across two blocks and reports the counter it finished on", () => {
  const lines = output();
  const key = count(32, 7);
  const iv = count(16, 3);
  const data = count(40, 5);
  assert.equal(lines[8], hex(ctr(key, iv, data)), "the keystream should match node block for block");
  assert.equal(lines[9], hex(advance(iv, 3)), "the counter should have moved by three blocks for forty bytes");
});

test("the obfuscated header carries the tag and the dc id in its last eight bytes", () => {
  const lines = output();
  const header = Buffer.from(lines[10], "hex");
  const key = Buffer.from(lines[11], "hex");
  const random = count(64, 11);
  assert.equal(header.length, 64, "the header is 64 bytes");
  assert.equal(hex(header.subarray(0, 56)), hex(random.slice(0, 56)), "the first 56 bytes are sent as they were made");
  const iv = random.slice(40, 56);
  const plain = ctr(key, iv, [...header]);
  assert.equal(hex(plain.slice(56, 60)), "efefefef", "the abridged tag, repeated four times, is what the last bytes decrypt to");
  assert.equal(hex(plain.slice(60, 62)), hex([254, 255]), "dc -2 as signed little-endian");
  const reversed = [...random].reverse();
  const readKey = createHash("sha256").update(Buffer.from(reversed.slice(8, 40))).digest("hex");
  assert.equal(lines[13], readKey, "the read key comes from the reversed header");
});
