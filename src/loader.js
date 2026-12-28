import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parse } from "./parser.js";
import { stampFile } from "./checker.js";

export class LoadError extends Error {
  constructor(message, line) {
    super(`${message} at line ${line}`);
    this.name = "LoadError";
    this.line = line;
  }
}

export function loadProgram(entry, options = {}) {
  const read = options.readFile || ((path) => readFileSync(path, "utf8"));
  const seen = new Set();

  const inline = (path, line = 0) => {
    const absolute = resolve(path);
    if (seen.has(absolute)) return [];
    seen.add(absolute);
    let source;
    try {
      source = read(absolute);
    } catch (error) {
      throw new LoadError(`cannot read ${path}: ${error.message}`, line);
    }
    let program;
    try {
      program = parse(source);
    } catch (error) {
      throw stampFile(error, absolute);
    }
    const body = [];
    for (const statement of program.body) {
      if (statement.type === "Use") {
        body.push(...inline(resolve(dirname(absolute), statement.path), statement.line));
        continue;
      }
      body.push(statement);
    }
    return body;
  };

  const absolute = resolve(entry);
  let source;
  try {
    source = read(absolute);
  } catch (error) {
    throw new LoadError(`cannot read ${entry}: ${error.message}`, 0);
  }
  let program;
  try {
    program = parse(source);
  } catch (error) {
    throw stampFile(error, absolute);
  }
  const body = [];
  for (const statement of program.body) {
    if (statement.type === "Use") {
      body.push(...inline(resolve(dirname(absolute), statement.path), statement.line));
      continue;
    }
    body.push(statement);
  }
  return { type: "Program", body };
}
