import { createConnection } from "node:net";
import { openSync, writeSync, closeSync } from "node:fs";
import { createInterface } from "node:readline";

const [fifoPath, host, portText, connectTimeoutText] = process.argv.slice(2);
const port = Number(portText);
const connectTimeout = Number(connectTimeoutText) || 10000;

const writer = openSync(fifoPath, "w");
const answer = (value) => {
  writeSync(writer, JSON.stringify(value) + "\n");
};

let socket = null;
let buffered = [];
let closed = false;
let waiting = null;

const settle = () => {
  if (!waiting) return;
  if (buffered.length > 0) {
    const chunks = buffered;
    buffered = [];
    const data = Buffer.concat(chunks);
    const reply = waiting;
    waiting = null;
    clearTimeout(reply.timer);
    reply.done({ ok: true, data: data.toString("base64"), closed: false, timed_out: false });
    return;
  }
  if (closed) {
    const reply = waiting;
    waiting = null;
    clearTimeout(reply.timer);
    reply.done({ ok: true, data: "", closed: true, timed_out: false });
  }
};

const receive = (timeout) => new Promise((done) => {
  const timer = setTimeout(() => {
    if (waiting && waiting.timer === timer) waiting = null;
    done({ ok: true, data: "", closed: false, timed_out: true });
  }, timeout);
  waiting = { done, timer };
  settle();
});

const fail = (reason) => {
  answer({ ok: false, error: reason });
  process.exit(0);
};

const connect = () => new Promise((done) => {
  const attempt = createConnection({ host, port });
  const timer = setTimeout(() => {
    attempt.destroy();
    done(`could not reach ${host}:${port} within ${connectTimeout} ms`);
  }, connectTimeout);
  attempt.once("connect", () => {
    clearTimeout(timer);
    done(null);
  });
  attempt.once("error", (error) => {
    clearTimeout(timer);
    done(`could not reach ${host}:${port}: ${error.code || error.message}`);
  });
  attempt.on("data", (chunk) => {
    buffered.push(chunk);
    settle();
  });
  attempt.on("end", () => {
    closed = true;
    settle();
  });
  attempt.on("close", () => {
    closed = true;
    settle();
  });
  attempt.on("error", (error) => {
    closed = true;
    settle();
  });
  socket = attempt;
});

const main = async () => {
  const problem = await connect();
  if (problem) {
    answer({ ok: false, error: problem });
    return;
  }
  answer({ ok: true });
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    const request = JSON.parse(text);
    if (request.op === "send") {
      const data = Buffer.from(request.data || "", "base64");
      await new Promise((done) => socket.write(data, () => done()));
      answer({ ok: true, sent: data.length });
      continue;
    }
    if (request.op === "recv") {
      answer(await receive(request.timeout));
      continue;
    }
    if (request.op === "close") {
      socket.end();
      answer({ ok: true });
      closeSync(writer);
      process.exit(0);
    }
    answer({ ok: false, error: `unknown op ${String(request.op)}` });
  }
  socket.end();
  process.exit(0);
};

main().catch((error) => fail(error.message));
