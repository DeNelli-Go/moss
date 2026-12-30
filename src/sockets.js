import { spawn, spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const helper = fileURLToPath(new URL("./socket-call.js", import.meta.url));
const connections = new Map();
let nextHandle = 1;

const readLine = (connection) => {
  const chunk = Buffer.alloc(65536);
  for (;;) {
    const end = connection.pending.indexOf("\n");
    if (end >= 0) {
      const line = connection.pending.slice(0, end).toString("utf8");
      connection.pending = connection.pending.slice(end + 1);
      return line;
    }
    const got = readSync(connection.replyFd, chunk, 0, chunk.length, null);
    if (got === 0) throw new Error("the socket helper closed its side of the connection");
    connection.pending = Buffer.concat([connection.pending, chunk.slice(0, got)]);
  }
};

const ask = (handle, request) => {
  const connection = connections.get(handle);
  if (!connection) throw new Error(`there is no open connection ${handle}`);
  connection.child.stdin.write(JSON.stringify(request) + "\n");
  const line = readLine(connection);
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error("the socket helper answered with something that is not json");
  }
  if (parsed.ok !== true) throw new Error(parsed.error || "the socket helper failed without a reason");
  return parsed;
};

const release = (handle) => {
  const connection = connections.get(handle);
  if (!connection) return;
  connections.delete(handle);
  try {
    connection.child.stdin.write(JSON.stringify({ op: "close" }) + "\n");
  } catch {
    connection.child.kill("SIGKILL");
  }
  try {
    closeSync(connection.replyFd);
  } catch {}
  try {
    rmSync(connection.directory, { recursive: true, force: true });
  } catch {}
};

const sweep = () => {
  for (const handle of [...connections.keys()]) release(handle);
};

process.on("exit", sweep);

export const closeAll = sweep;

export function connect(host, port, timeoutMs) {
  const directory = mkdtempSync(join(tmpdir(), "moss-socket-"));
  const fifo = join(directory, "reply");
  const made = spawnSync("mkfifo", [fifo], { encoding: "utf8" });
  if (made.status !== 0) {
    rmSync(directory, { recursive: true, force: true });
    throw new Error(`could not make a reply pipe: ${(made.stderr || "").trim() || "mkfifo failed"}`);
  }
  const child = spawn(process.execPath, [helper, fifo, String(host), String(port), String(timeoutMs)], {
    stdio: ["pipe", "ignore", "pipe"],
  });
  let complaint = "";
  child.stderr.on("data", (chunk) => {
    complaint += chunk.toString("utf8");
  });
  const replyFd = openSync(fifo, "r");
  const connection = { child, replyFd, pending: Buffer.alloc(0), directory, complaint: () => complaint };
  let hello;
  try {
    hello = readLine(connection);
  } catch (error) {
    closeSync(replyFd);
    rmSync(directory, { recursive: true, force: true });
    throw new Error(error.message);
  }
  let parsed;
  try {
    parsed = JSON.parse(hello);
  } catch {
    closeSync(replyFd);
    rmSync(directory, { recursive: true, force: true });
    child.kill("SIGKILL");
    throw new Error("the socket helper answered with something that is not json");
  }
  if (parsed.ok !== true) {
    closeSync(replyFd);
    rmSync(directory, { recursive: true, force: true });
    throw new Error(parsed.error || "the socket helper could not connect");
  }
  const handle = nextHandle;
  nextHandle += 1;
  connections.set(handle, connection);
  return handle;
}

export function send(handle, data) {
  return ask(handle, { op: "send", data: Buffer.from(data).toString("base64") }).sent;
}

export function recv(handle, timeoutMs) {
  const answer = ask(handle, { op: "recv", timeout: timeoutMs });
  return {
    data: new Uint8Array(Buffer.from(answer.data || "", "base64")),
    closed: answer.closed === true,
    timedOut: answer.timed_out === true,
  };
}

export function close(handle) {
  release(handle);
}

export function open() {
  return connections.size;
}
