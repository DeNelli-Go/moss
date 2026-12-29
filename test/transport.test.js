import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash } from "node:crypto";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const count = (size, step) => Array.from({ length: size }, (unused, index) => (index * step) % 256);
const hex = (bytes) => Buffer.from(bytes).toString("hex");
const le = (value, size) => Array.from({ length: size }, (unused, index) => Math.floor(value / 256 ** index) % 256);
const ctr = (key, iv, data) => {
  const cipher = createCipheriv("aes-256-ctr", Buffer.from(key), Buffer.from(iv));
  return [...Buffer.concat([cipher.update(Buffer.from(data)), cipher.final()])];
};
const advance = (iv, blocks) => {
  const value = BigInt("0x" + hex(iv)) + BigInt(blocks);
  return [...Buffer.from(value.toString(16).padStart(32, "0"), "hex")];
};
const digest = (parts) => [...createHash("sha256").update(Buffer.concat(parts.map((part) => Buffer.from(part)))).digest()];
const pair = (init, secret) => ({
  key: digest([init.slice(8, 40), secret]),
  iv: init.slice(40, 56),
});

test("the transport framing, ctr mode and obfuscated header agree with the spec", () => {
  const path = join(process.cwd(), "test", "fixtures", "transport_check.moss");
  const output = run(compileModules(loadModules(path)), { maxSteps: 500_000_000 }).output;

  const key = count(32, 7);
  const iv = count(16, 3);
  const init = count(64, 11);
  for (let at = 0; at < 4; at += 1) init[56 + at] = 239;
  const zone = -2 + 65536;
  init[60] = zone % 256;
  init[61] = Math.floor(zone / 256) % 256;
  const outbound = pair(init, []);
  const inbound = pair([...init].reverse(), []);
  const sealed = ctr(outbound.key, outbound.iv, init);
  const header = [...init.slice(0, 56), ...sealed.slice(56, 64)];

  const expected = [
    hex([1, 1, 2, 3, 4]),
    hex([127, 150, 0, 0, ...count(600, 1)]),
    hex([129, 1, 2, 3, 4]),
    "4",
    "600",
    hex([4, 0, 0, 0, 1, 2, 3, 4]),
    "4",
    hex([6, 0, 0, 0, 1, 2, 3, 4, 0, 0]),
    hex(ctr(key, iv, count(40, 5))),
    hex(advance(iv, 3)),
    hex(header),
    hex(outbound.key),
    hex(advance(outbound.iv, 4)),
    hex(inbound.key),
  ];
  assert.deepEqual(output, expected);
});
