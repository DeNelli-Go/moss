import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadModules } from "../src/modules.js";
import { compileModules } from "../src/compiler.js";
import { run as runProgram } from "../src/vm.js";

const host = {
  readFile: (path) => readFileSync(path, "utf8"),
  writeFile: (path, text) => writeFileSync(path, text),
  appendFile: (path, text) => appendFileSync(path, text),
  readBytes: (path) => new Uint8Array(readFileSync(path)),
  writeBytes: (path, data) => writeFileSync(path, data),
  appendBytes: (path, data) => appendFileSync(path, data),
  listDir: (path) => readdirSync(path).sort(),
  makeDir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  removeFile: (path) => {
    rmSync(path, { force: true });
  },
  renameFile: (from, to) => {
    renameSync(from, to);
  },
  fileSize: (path) => statSync(path).size,
};

const run = (path) => runProgram(compileModules(loadModules(path)), { maxSteps: 500_000_000, ...host });
const directory = "/tmp/moss-preset-check";

const screen = (prefixLine, suffixLine, sample) => `Settings\nprefix: ${prefixLine}\nsuffix: ${suffixLine}\nthumbnail: none\nas: document\nA file called clip.mp4 becomes: ${sample}\n\nTap a button to change it. /prefix NAME and /suffix NAME set the words, /done closes this.`;

test("settings hold a prefix and suffix once, and a file then needs only a name", () => {
  rmSync(directory, { recursive: true, force: true });
  const output = run(join(process.cwd(), "test", "fixtures", "bot_preset.moss")).output;
  assert.deepEqual(output, [
    "screen buttons 5",
    `screen says ${screen("none", "none", "clip.mp4")}`,
    `after prefix ${screen('"Nelli" then a space', "none", "Nelli clip.mp4")}`,
    `after dot ${screen('"Nelli" then a dot', "none", "Nelli.clip.mp4")}`,
    `after suffix ${screen('"Nelli" then a dot', '"1080p" after a space', "Nelli.clip 1080p.mp4")}`,
    `after space ${screen('"Nelli" then a dot', '"1080p" after a space', "Nelli.clip 1080p.mp4")}`,
    "file step name",
    "name step confirm",
    "confirm says Ready to send:\nname: Nelli.holiday 1080p.MP4\nprefix: Nelli.\nsuffix:  1080p\nthumbnail: none\nas: document\nsize: 2 KB in 1 part(s)\nSend /yes to queue it, /no to drop it.\nSend /change to set the prefix, suffix or thumbnail for this file only.",
    "queued step queued",
    "job name Nelli.holiday 1080p.MP4",
    "kept prefix Nelli dot",
    "kept suffix 1080p space",
  ]);
  const saved = JSON.parse(readFileSync(join(directory, "preset-chatp.preset"), "utf8"));
  assert.equal(saved.prefix, "Nelli");
  assert.equal(saved.prefix_sep, "dot");
  assert.equal(saved.suffix, "1080p");
  assert.equal(saved.suffix_sep, "space");
  const job = JSON.parse(readFileSync(join(directory, "jobchatp-1.json"), "utf8"));
  assert.equal(job.name, "Nelli.holiday 1080p.MP4");
  assert.equal(job.typed_name, "holiday.MP4");
});
