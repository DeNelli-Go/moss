import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run } from "../src/vm.js";

const hex = (value, width) => value.toString(16).padStart(width, "0");

const modpow = (base, exponent, modulus) => {
  let result = 1n;
  let power = BigInt(base) % BigInt(modulus);
  let rest = BigInt(exponent);
  const size = BigInt(modulus);
  while (rest > 0n) {
    if (rest & 1n) result = (result * power) % size;
    power = (power * power) % size;
    rest >>= 1n;
  }
  return result;
};

const product = (left, right) => BigInt("0x" + left) * BigInt("0x" + right);

const bytesOf = (size, seed) => {
  const out = [];
  for (let index = 0; index < size; index += 1) out.push(((index * 7) + (seed * 13) + 1) % 251);
  const last = out[size - 1];
  out[size - 1] = last - (last % 2) + 1;
  return out;
};

const number = (bytes) => bytes.reduce((total, byte) => (total << 8n) | BigInt(byte), 0n);

const smallModulus = "ff".repeat(31) + "fd";
const wideModulus = "ff".repeat(255) + "fb";
const group14 =
  "ffffffffffffffffc90fdaa22168c234c4c6628b80dc1cd129024e088a67cc74" +
  "020bbea63b139b22514a08798e3404ddef9519b3cd3a431b302b0a6df25f1437" +
  "4fe1356d6d51c245e485b576625e7ec6f44c42e9a637ed6b0bff5cb6f406b7ed" +
  "ee386bfb5a899fa5ae9f24117c4b1fe649286651ece45b3dc2007cb8a163bf05" +
  "98da48361c55d39a69163fa8fd24cf5f83655d23dca3ad961c62f356208552bb" +
  "9ed529077096966d670c354e4abc9804f1746c08ca18217c32905e462e36ce3b" +
  "e39e772c180e86039b2783a2ec07a28fb5c55df06f4c52c9de2bcbf695581718" +
  "3995497cea956ae515d2261898fa051015728e5a8aacaa68ffffffffffffffff";

test("bignum agrees with the reference arithmetic", () => {
  const path = join(process.cwd(), "test", "fixtures", "bignum_check.moss");
  const output = run(compileModules(loadModules(path)), { maxSteps: 2_000_000_000 }).output;
  const expected = [
    hex(modpow(2, 10, 1001), 4),
    hex(modpow(3, 5, 999), 4),
    hex(modpow(7, 0, 13), 2),
    hex(modpow(2, 127, 65537), 6),
    hex(modpow(123456789, 65537, 2147483647), 8),
    "00000000",
    "01000000",
    "ffffffff",
    "0102030405060708090a0b0c0d0e0f10",
    hex(product("0123456789abcdef", "fedcba9876543210"), 32),
    hex(modpow(5, BigInt("0x" + "7f" + "ff".repeat(30) + "ed"), BigInt("0x" + smallModulus)), 32),
    hex(modpow(5, BigInt("0x" + "7f" + "ff".repeat(31)), BigInt("0x" + wideModulus)), 256),
    hex(modpow(2, BigInt("0x" + "2b7e151628aed2a6abf7158809cf4f3c"), BigInt("0x" + group14)), 256),
    "modpow needs an odd modulus",
  ];
  for (const size of [5, 8, 13, 20, 26, 32, 40]) {
    const modulus = number(bytesOf(size, 2));
    const exponent = number(bytesOf(size, 5));
    const base = number(bytesOf(3, 7));
    expected.push(hex(modpow(base, exponent, modulus), size * 2));
  }
  assert.deepEqual(output, expected);
});
