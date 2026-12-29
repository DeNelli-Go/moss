import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv } from "node:crypto";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const count = (size, step) => Array.from({ length: size }, (unused, index) => (index * step) % 256);
const hex = (bytes) => Buffer.from(bytes).toString("hex");
const ecb = (key, block, decrypt = false) => {
  const cipher = decrypt ? createDecipheriv("aes-256-ecb", Buffer.from(key), null) : createCipheriv("aes-256-ecb", Buffer.from(key), null);
  cipher.setAutoPadding(false);
  return [...Buffer.concat([cipher.update(Buffer.from(block)), cipher.final()])];
};
const xor = (left, right) => left.map((byte, index) => byte ^ right[index]);
const ige = (key, iv, data, decrypt = false) => {
  let previousCipher = iv.slice(0, 16);
  let previousPlain = iv.slice(16, 32);
  const out = [];
  for (let at = 0; at < data.length; at += 16) {
    const block = data.slice(at, at + 16);
    if (decrypt) {
      const plain = xor(ecb(key, xor(block, previousPlain), true), previousCipher);
      out.push(...plain);
      previousCipher = block;
      previousPlain = plain;
    } else {
      const sealed = ecb(key, xor(block, previousCipher), false);
      const cipher = xor(sealed, previousPlain);
      out.push(...cipher);
      previousCipher = cipher;
      previousPlain = block;
    }
  }
  return out;
};

test("aes-256 in moss agrees with node and with the FIPS-197 vector", () => {
  const path = join(process.cwd(), "test", "fixtures", "aes_check.moss");
  const output = run(compileModules(loadModules(path)), { maxSteps: 500_000_000 }).output;
  const fipsKey = count(32, 1);
  const fipsBlock = [0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187, 204, 221, 238, 255];
  const otherKey = count(32, 7);
  const otherBlock = count(16, 13);
  const iv = count(32, 3);
  const message = count(64, 5);
  const expected = [
    "8ea2b7ca516745bfeafc49904b496089",
    hex(fipsBlock),
    hex(ecb(otherKey, otherBlock)),
    hex(otherBlock),
    hex(ige(fipsKey, iv, message)),
    hex(message),
  ];
  assert.deepEqual(output, expected);
});
