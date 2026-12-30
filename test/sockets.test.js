import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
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

const portFile = "/tmp/moss-socket-port.txt";
const BINARY = "rust/target/release/moss-rs";
const built = existsSync(BINARY);

const echoServer = () => new Promise((done, fail) => {
  const script = `const net = require("net");
const server = net.createServer((client) => {
  client.on("data", (data) => {
    if (data.toString() === "bye") client.end();
    else client.write(data);
  });
});
server.listen(0, "127.0.0.1", () => console.log("listening " + server.address().port));`;
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
  let seen = "";
  child.stdout.on("data", (chunk) => {
    seen += chunk.toString("utf8");
    const match = seen.match(/listening (\d+)/);
    if (match) done({ child, port: Number(match[1]) });
  });
  child.on("exit", (code) => fail(new Error(`the echo server exited with ${code}: ${seen}`)));
  setTimeout(() => fail(new Error("the echo server did not start")), 10000);
});

test("a moss program opens a connection, sends, reads, times out, sees the close and closes", async () => {
  const { child, port } = await echoServer();
  writeFileSync(portFile, String(port));
  try {
    const output = run(join(process.cwd(), "test", "fixtures", "sockets.moss")).output;
    assert.deepEqual(output, [
      "connected true",
      "sent 5",
      "got hello",
      "closed false",
      "timed out false",
      "quiet bytes 0",
      "quiet timed out true",
      "quiet closed false",
      "bad handle true",
      "ending closed true",
      "ending bytes 0",
      "closed ok true",
      "after close true",
      "close twice true",
      "refused true",
    ]);
    if (built) {
      const other = spawnSync(BINARY, [join(process.cwd(), "test", "fixtures", "sockets.moss")], { encoding: "utf8" });
      assert.equal(other.status, 0, other.stderr);
      assert.deepEqual(other.stdout.trimEnd().split("\n"), output, "both engines should read the socket the same way");
    }
  } finally {
    child.kill("SIGKILL");
    rmSync(portFile, { force: true });
  }
});

test("a connection that cannot be made is an error with the address in it", async () => {
  writeFileSync(portFile, "1");
  try {
    const output = run(join(process.cwd(), "test", "fixtures", "sockets_refused.moss")).output;
    assert.equal(output.length, 1);
    assert.match(output[0], /could not reach 127\.0\.0\.1:1/);
  } finally {
    rmSync(portFile, { force: true });
  }
});
