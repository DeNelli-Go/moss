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
    "bot: That came through as a photo, so it has no filename for me to rename. If you meant it as a thumbnail, open /settings and tap Thumbnail: send one, then send the photo. If you meant to rename it, send it as a file instead: paperclip, then File, then pick the picture.",
    "step file",
    "bot: Got Holiday Clip.MKV (5 GB). What should it be called? Send /skip to keep Holiday Clip.MKV.",
    "step name",
    "bot: Prefix in front of the name? Send /skip for none.\nSo far: holiday 2026.MP4",
    "step prefix",
    "bot: Suffix before the extension? Send /skip for none.\nSo far: Nelli - holiday 2026.MP4",
    "bot: Send a photo to use as the thumbnail, or /skip for none.\nSo far: Nelli - holiday 2026 1080p.MP4",
    "bot: Thumbnail kept. Send it as a document, a video or an audio file?",
    "step kind",
    "bot: Send it as a document, a video or an audio file?",
    "step kind",
    "bot: Ready to send:\nname: Nelli - holiday 2026 1080p.MP4\nprefix: Nelli - \nsuffix:  1080p\nthumbnail: thumb-1\nas: video\nsize: 5 GB in 3 part(s)",
    "step confirm",
    "bot: Queued Nelli - holiday 2026 1080p.MP4 in 3 parts. Sending it now.",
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
    "bot: Got notes.txt (120 bytes). What should it be called? Send /skip to keep notes.txt.",
    "bot: Dropped it. Send me another file when you are ready.",
    "cancelled step file",
    "cancelled sent 2",
    "bot: Got Gone!?.jpg (262.9 KB). What should it be called? Send /skip to keep Gone!?.jpg.",
    "step name",
    "step thumbnail_only",
    "bot: Thumbnail kept. Every file you send from now on carries it. /settings shows it.",
    "step file",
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

test("a conversation survives a restart between two messages", () => {
  rmSync("/tmp/moss-bot-restart", { recursive: true, force: true });
  const fixture = join(process.cwd(), "test", "fixtures", "bot_restart.moss");
  const runWith = (mode) => runProgram(compileModules(loadModules(fixture)), { maxSteps: 500_000_000, ...host, argv: [mode] }).output;
  assert.deepEqual(runWith("file"), [
    "step name",
    "reply Got raw.MKV (2 KB). What should it be called? Send /skip to keep raw.MKV.",
  ]);
  assert.deepEqual(runWith("name"), [
    "step prefix",
    "reply Prefix in front of the name? Send /skip for none.\nSo far: typed name.MP4",
  ]);
  assert.deepEqual(runWith("prefix"), [
    "step suffix",
    "reply Suffix before the extension? Send /skip for none.\nSo far: Nelli - typed name.MP4",
  ]);
  const record = JSON.parse(readFileSync("/tmp/moss-bot-restart/chat-chat5.conversation", "utf8"));
  assert.equal(record.step, "suffix");
  assert.equal(record.draft.typed_name, "typed name.MP4");
  assert.equal(record.draft.prefix, "Nelli - ");
});
