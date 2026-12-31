import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";

const directory = "/tmp/moss-fake-telegram";
const journal = "/tmp/moss-bot-telegram";
const driver = join(process.cwd(), "test", "fixtures", "bot", "drive_bot.moss");
const server = join(process.cwd(), "test", "fixtures", "bot", "fake_telegram.moss");

const document = (id, name, size) => ({
  update_id: 1,
  message: { message_id: 1, date: 100, chat: { id: "chat9", type: "private" }, from: { id: "u9" }, document: { file_id: id, file_name: name, file_size: size } },
});
const text = (id, body) => ({
  update_id: id,
  message: { message_id: id, date: 100, chat: { id: "chat9", type: "private" }, from: { id: "u9" }, text: body },
});
const photo = (id, fileId, size) => ({
  update_id: id,
  message: { message_id: id, date: 100, chat: { id: "chat9" }, from: { id: "u9" }, photo: [{ file_id: "small", file_size: 10 }, { file_id: fileId, file_size: size }] },
});

const freePort = () => 9000 + Math.floor(Math.random() * 900);

const startFake = (port) => new Promise((done, fail) => {
  const child = spawn(process.execPath, ["bin/moss.js", "--serve", server], {
    cwd: process.cwd(),
    env: { ...process.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let seen = "";
  const look = (chunk) => {
    seen += chunk.toString("utf8");
    if (seen.includes("listening")) done(child);
  };
  child.stdout.on("data", look);
  child.stderr.on("data", look);
  child.on("exit", (code) => fail(new Error(`the fake telegram exited with ${code}: ${seen}`)));
  const giveUp = setTimeout(() => fail(new Error(`the fake telegram did not start: ${seen}`)), 20000);
  giveUp.unref();
  child.on("exit", () => clearTimeout(giveUp));
  child.on("spawn", () => {});
});

const waitForPort = (port) => new Promise((done, fail) => {
  let tries = 0;
  const attempt = () => {
    const probe = connect(port, "127.0.0.1");
    probe.once("connect", () => {
      probe.destroy();
      done();
    });
    probe.once("error", () => {
      probe.destroy();
      tries += 1;
      if (tries > 100) {
        fail(new Error(`the fake telegram never accepted a connection on ${port}`));
        return;
      }
      setTimeout(attempt, 100);
    });
  };
  attempt();
});

const drive = (port) => new Promise((done, fail) => {
  const child = spawn(process.execPath, ["bin/moss.js", driver], {
    cwd: process.cwd(),
    env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => {
    out += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk) => {
    err += chunk.toString("utf8");
  });
  child.on("exit", (code) => (code === 0 ? done(out) : fail(new Error(`the bot exited with ${code}: ${err || out}`))));
});

test("the bot runs on getUpdates and answers on sendMessage, and the job it queues is on disk", async () => {
  rmSync(directory, { recursive: true, force: true });
  rmSync(journal, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    document("file-a", "Holiday Clip.MKV", 3000000000),
    text(2, "holiday 2026.MP4"),
    text(3, "Nelli - "),
    text(4, " 1080p"),
    photo(5, "thumb-9", 32000),
    text(6, "video"),
    text(7, "/yes"),
  ]));
  const fake = await startFake(port);
  await waitForPort(port);
  try {
    const output = (await drive(port)).trimEnd().split("\n");
    assert.equal(output[0], "step queued");
    assert.equal(output[1], "sent 8");
    assert.equal(output[2], "failures 0");
    assert.equal(output[3], "last Nelli - holiday 2026 1080p.MP4");
    assert.equal(output[4], "job jobchat9-1");

    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    assert.equal(calls.length, 7, "every text reply should have gone out over sendMessage");
    assert.ok(calls.every((call) => call.chat === "chat9"));
    assert.match(calls[calls.length - 1].text, /^Queued Nelli - holiday 2026 1080p\.MP4 in 2 parts\. Sending it now\.$/);
    assert.match(calls[0].text, /^Got Holiday Clip\.MKV \(3 GB\)/);

    const record = JSON.parse(readFileSync(join(journal, "jobchat9-1.json"), "utf8"));
    assert.equal(record.name, "Nelli - holiday 2026 1080p.MP4");
    assert.equal(record.thumbnail, "thumb-9");
    assert.equal(record.source, "file-a");
    assert.equal(record.chat, "chat9");
    assert.ok(existsSync(join(journal, "jobchat9-1.json")));
  } finally {
    fake.kill("SIGKILL");
  }
});

test("the bot can fetch the file a queued job points at", async () => {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "updates.json"), "[]");
  rmSync("/tmp/moss-downloaded.bin", { force: true });
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "test", "fixtures", "bot", "download.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}` },
      encoding: "utf8",
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.deepEqual(answer.stdout.trimEnd().split("\n"), ["written true", "bytes 10", "content 0123456789"]);
    assert.equal(readFileSync("/tmp/moss-downloaded.bin", "utf8"), "0123456789");
  } finally {
    fake.kill("SIGKILL");
  }
});

test("the bot can send a file as a multipart document and keep the message id", async () => {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "updates.json"), "[]");
  writeFileSync("/tmp/moss-downloaded.bin", "0123456789");
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "test", "fixtures", "bot", "upload.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}` },
      encoding: "utf8",
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.deepEqual(answer.stdout.trimEnd().split("\n"), ["sent true", "message 100"]);
    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].kind, "document");
    assert.equal(calls[0].has_payload, true);
    assert.equal(calls[0].has_name, true);
    assert.equal(calls[0].has_chat, true);
    assert.ok(calls[0].bytes > 10);
  } finally {
    fake.kill("SIGKILL");
  }
});

test("one pass takes a file id to a sent document, part by part", async () => {
  rmSync(directory, { recursive: true, force: true });
  rmSync("/tmp/moss-loop-journal", { recursive: true, force: true });
  rmSync("/tmp/moss-loop-scratch", { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "updates.json"), "[]");
  writeFileSync(join(directory, "next_id.txt"), "100");
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "test", "fixtures", "bot", "loop.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}` },
      encoding: "utf8",
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.deepEqual(answer.stdout.trimEnd().split("\n"), [
      "sent 3",
      "failed 0",
      "finished true",
      "problem nil",
      "parts 3",
      "part 0 sent 100 clip part 1 of 3.mp4",
      "part 1 sent 101 clip part 2 of 3.mp4",
      "part 2 sent 102 clip part 3 of 3.mp4",
      "second sent 0",
      "second finished true",
    ]);
    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    const documents = calls.filter((call) => call.kind === "document");
    assert.equal(documents.length, 3, "three parts should be three documents");
    const payloads = documents.map((call) => {
      const marker = call.body.indexOf('name="document"');
      const start = call.body.indexOf("\r\n\r\n", marker) + 4;
      const end = call.body.indexOf("\r\n--", start);
      return call.body.slice(start, end);
    });
    assert.deepEqual(payloads, ["0123", "4567", "89"]);
    assert.match(documents[0].body, /name="document"; filename="clip part 1 of 3\.mp4"/);
    assert.match(documents[0].body, /clip\.mp4 part 1 of 3/);
    assert.match(documents[2].body, /clip\.mp4 part 3 of 3/);
  } finally {
    fake.kill("SIGKILL");
  }
});

test("a message that queues a job ends with the document sent, in one pass", async () => {
  rmSync(directory, { recursive: true, force: true });
  rmSync(journal, { recursive: true, force: true });
  rmSync("/tmp/moss-bot-scratch", { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "next_id.txt"), "500");
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    document("file-a", "Holiday Clip.MKV", 10),
    text(2, "holiday 2026.MP4"),
    text(3, "/skip"),
    text(4, "/skip"),
    text(5, "/skip"),
    text(6, "document"),
    text(7, "/yes"),
  ]));
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const bot = spawnSync(process.execPath, ["bin/moss.js", driver], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}` },
      encoding: "utf8",
    });
    assert.equal(bot.status, 0, bot.stderr);
    assert.equal(bot.stdout.trimEnd().split("\n")[0], "step queued");

    const sending = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "test", "fixtures", "bot", "send_queued.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}` },
      encoding: "utf8",
    });
    assert.equal(sending.status, 0, sending.stderr);
    assert.deepEqual(sending.stdout.trimEnd().split("\n"), [
      "queued 1",
      "sent 1",
      "failed 0",
      "finished true",
      "problem nil",
      "name holiday 2026.MP4",
      "part state sent",
    ]);

    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    const documents = calls.filter((call) => call.kind === "document");
    assert.equal(documents.length, 1);
    assert.match(documents[0].body, /filename="holiday 2026\.MP4"/);
    assert.match(documents[0].body, /0123456789/);
    assert.equal(documents[0].has_chat, true);
  } finally {
    fake.kill("SIGKILL");
  }
});

test("the bot runs as a bot: it listens, answers the conversation and sends the file", async () => {
  rmSync(directory, { recursive: true, force: true });
  rmSync(journal, { recursive: true, force: true });
  rmSync("/tmp/rename-bot-jobs", { recursive: true, force: true });
  rmSync("/tmp/rename-bot-scratch", { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "next_id.txt"), "900");
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    text(1, "/start"),
    document("file-a", "Holiday Clip.MKV", 10),
    text(3, "holiday 2026.MP4"),
    text(4, "Nelli - "),
    text(5, " 1080p"),
    text(6, "/skip"),
    text(7, "video"),
    text(8, "/yes"),
  ]));
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "examples", "rename_bot.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}`, TELEGRAM_BOT_TOKEN: "test-token", RENAME_BOT_ROUNDS: "3" },
      encoding: "utf8",
      timeout: 60000,
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.match(answer.stdout, /rename bot listening/);

    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    const texts = calls.filter((call) => call.kind === undefined).map((call) => call.text);
    assert.equal(texts.length, 8, "the greeting and every step should be answered");
    assert.match(texts[0], /^Send me a file and I send it back renamed/);
    assert.match(texts[texts.length - 1], /^Queued Nelli - holiday 2026 1080p\.MP4\. Sending it now\.$/);

    const documents = calls.filter((call) => call.kind === "document");
    assert.equal(documents.length, 1, "the queued job should have been sent in the same run");
    assert.match(documents[0].body, /filename="Nelli - holiday 2026 1080p\.MP4"/);
    assert.match(documents[0].body, /0123456789/);
  } finally {
    fake.kill("SIGKILL");
  }
});

test("the journals go where the environment points, so a mounted volume can hold them", async () => {
  const volume = "/tmp/moss-bot-volume";
  rmSync(volume, { recursive: true, force: true });
  rmSync("/tmp/rename-bot-jobs", { recursive: true, force: true });
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "next_id.txt"), "700");
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    text(1, "/start"),
    document("file-b", "Beach Clip.MKV", 10),
    text(3, "beach 2026.MP4"),
    text(4, "Nelli - "),
    text(5, " 720p"),
    text(6, "/skip"),
    text(7, "video"),
    text(8, "/yes"),
  ]));
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "examples", "rename_bot.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}`, TELEGRAM_BOT_TOKEN: "test-token", RENAME_BOT_ROUNDS: "3", RENAME_BOT_JOBS: volume },
      encoding: "utf8",
      timeout: 60000,
    });
    assert.equal(answer.status, 0, answer.stderr);
    const journals = readdirSync(volume).filter((name) => name.endsWith(".json"));
    assert.equal(journals.length, 1, "the queued job should be written under the directory the environment names");
    assert.equal(existsSync("/tmp/rename-bot-jobs"), false, "nothing should be written to the default place when the environment overrides it");
  } finally {
    fake.kill("SIGKILL");
  }
});

test("a tap changes the message he is looking at, and the tap is answered first", async () => {
  rmSync("/tmp/rename-bot-jobs", { recursive: true, force: true });
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "next_id.txt"), "500");
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    text(1, "/start"),
    text(2, "/settings"),
    { update_id: 9, callback_query: { id: "cb1", from: { id: "u9" }, message: { message_id: 42, chat: { id: "chat9" } }, data: "kind:video" } },
  ]));
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "examples", "rename_bot.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}`, TELEGRAM_BOT_TOKEN: "test-token", RENAME_BOT_ROUNDS: "2" },
      encoding: "utf8",
      timeout: 60000,
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.match(answer.stdout, /tap kind:video from chat9/);
    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    const acks = calls.filter((call) => call.kind === "ack");
    assert.equal(acks.length, 1, "the tap should be answered, or his client spins");
    assert.equal(acks[0].id, "cb1");
    const edits = calls.filter((call) => call.kind === "edit");
    assert.equal(edits.length, 1, "the tapped message should be edited, not answered with a new one");
    assert.match(edits[0].text, /as: video/);
    assert.equal(edits[0].has_buttons, true, "the buttons should come back so he can keep tapping");
    const texts = calls.filter((call) => call.kind === undefined).map((call) => call.text);
    assert.equal(texts.some((body) => /as: video/.test(body)), false, "the screen should not be sent again as a new message");
  } finally {
    fake.kill("SIGKILL");
  }
});

test("a thumbnail tapped from the settings screen waits for a photo and keeps it", async () => {
  const jobs = "/tmp/moss-bot-thumb";
  rmSync(jobs, { recursive: true, force: true });
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "next_id.txt"), "600");
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    text(1, "/settings"),
    { update_id: 9, callback_query: { id: "cb2", from: { id: "u9" }, message: { message_id: 42, chat: { id: "chat9" } }, data: "thumb:pick" } },
    photo(10, "thumb-7", 42000),
  ]));
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "examples", "rename_bot.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}`, TELEGRAM_BOT_TOKEN: "test-token", RENAME_BOT_ROUNDS: "2", RENAME_BOT_JOBS: jobs },
      encoding: "utf8",
      timeout: 60000,
    });
    assert.equal(answer.status, 0, answer.stderr);
    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    const edits = calls.filter((call) => call.kind === "edit");
    assert.equal(edits.length, 1);
    assert.match(edits[0].text, /Send the photo now and I will keep it as the thumbnail for every file/);
    const texts = calls.filter((call) => call.kind === undefined).map((call) => call.text);
    assert.match(texts[texts.length - 1], /^Thumbnail kept\. Every file you send from now on carries it\./);
    const saved = readFileSync(join(jobs, "preset-chat9.preset"), "utf8");
    assert.match(saved, /thumb-7/, "the photo he sent after the button should be the preset thumbnail");
  } finally {
    fake.kill("SIGKILL");
  }
});

test("an edit that the network drops is tried again instead of leaving the tap dead", async () => {
  rmSync("/tmp/rename-bot-jobs", { recursive: true, force: true });
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const port = freePort();
  writeFileSync(join(directory, "port.txt"), String(port));
  writeFileSync(join(directory, "next_id.txt"), "300");
  writeFileSync(join(directory, "refuse_edits.txt"), "1");
  writeFileSync(join(directory, "updates.json"), JSON.stringify([
    text(1, "/settings"),
    { update_id: 9, callback_query: { id: "cb3", from: { id: "u9" }, message: { message_id: 42, chat: { id: "chat9" } }, data: "kind:audio" } },
  ]));
  const fake = await startFake(port);
  try {
    await waitForPort(port);
    const answer = spawnSync(process.execPath, ["bin/moss.js", join(process.cwd(), "examples", "rename_bot.moss")], {
      cwd: process.cwd(),
      env: { ...process.env, TELEGRAM_API_BASE: `http://127.0.0.1:${port}`, TELEGRAM_BOT_TOKEN: "test-token", RENAME_BOT_ROUNDS: "2" },
      encoding: "utf8",
      timeout: 60000,
    });
    assert.equal(answer.status, 0, answer.stderr);
    const calls = readFileSync(join(directory, "calls.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    const edits = calls.filter((call) => call.kind === "edit");
    assert.equal(edits.length, 1, "the second attempt should be the one that lands");
    assert.match(edits[0].text, /as: audio/);
    assert.doesNotMatch(answer.stdout, /could not change the message/);
  } finally {
    fake.kill("SIGKILL");
  }
});
