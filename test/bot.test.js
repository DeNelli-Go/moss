import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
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

const directory = "/tmp/moss-bot-check";

test("a file in, a typed name, a thumbnail, a prefix and suffix, and a queued job", () => {
  rmSync(directory, { recursive: true, force: true });
  const output = run(join(process.cwd(), "test", "fixtures", "bot_check.moss")).output;
  const expected = [
    "step file",
    "bot: that is a picture, not the file to send. send the document, video or audio.",
    "step file",
    "bot: got Holiday Clip.MKV, 5000000000 bytes. what should it be called? (send /skip to keep Holiday Clip.MKV)",
    "step name",
    "bot: prefix to put in front of the name? (send /skip for none)",
    "step prefix",
    "bot: suffix to put before the extension? (send /skip for none)",
    "bot: send a photo to use as the thumbnail, or /skip for none.",
    "bot: thumbnail kept. send it as a document, a video or an audio file?",
    "step kind",
    "bot: say document, video or audio.",
    "step kind",
    "bot: name: Nelli - holiday 2026 1080p.MP4\nprefix: Nelli - \nsuffix:  1080p\nthumbnail: thumb-1\nsent as: video\nsize: 5000000000 bytes in 3 part(s)\n/yes to queue it, /no to drop it.",
    "step confirm",
    "bot: queued jobchat7-1 as Nelli - holiday 2026 1080p.MP4 in 3 part(s).",
    "step queued",
    "sent 10",
    "job jobchat7-1 Nelli - holiday 2026 1080p.MP4",
    "resume true",
    "name Nelli - holiday 2026 1080p.MP4",
    "parts 3",
    "next 0",
    "sent 0",
    "finished false",
    "thumbnail thumb-1",
    "chat chat7",
    "bot: got notes.txt, 120 bytes. what should it be called? (send /skip to keep notes.txt)",
    "bot: dropped it. send me another file when you are ready.",
    "cancelled step file",
    "cancelled sent 2",
  ];

  assert.deepEqual(output, expected);
  const record = JSON.parse(readFileSync(join(directory, "jobchat7-1.json"), "utf8"));
  assert.equal(record.name, "Nelli - holiday 2026 1080p.MP4");
  assert.equal(record.typed_name, "holiday 2026.MP4");
  assert.equal(record.prefix, "Nelli - ");
  assert.equal(record.suffix, " 1080p");
  assert.equal(record.thumbnail, "thumb-1");
  assert.equal(record.source, "file-a");
  assert.equal(record.part_size, 2097152000);
  assert.equal(record.parts.length, 3);
  assert.equal(record.chat, "chat7");
  assert.equal(record.user, "u1");
  assert.equal(record.version, 1);
});

test("a job written by the conversation reads back and resumes in a fresh run", () => {
  rmSync(directory, { recursive: true, force: true });
  run(join(process.cwd(), "test", "fixtures", "bot_check.moss"));
  const again = run(join(process.cwd(), "test", "fixtures", "bot_resume.moss")).output;
  assert.deepEqual(again, ["jobs on disk 1", "resumed name Nelli - holiday 2026 1080p.MP4", "resumed next 0", "resumed finished false"]);
  assert.ok(existsSync(join(directory, "jobchat7-1.json")), "the queued job should be on disk");
});
