import { parse } from "./parser.js";
import { check, CheckError, place, stampFile } from "./checker.js";
import { checkMemberAccess } from "./member.js";

export { CheckError };

export class CompileError extends Error {
  constructor(message, line, column = 0, file = "") {
    super(place(message, line, column, file));
    this.name = "CompileError";
    this.reason = message;
    this.line = line;
    this.column = column;
    this.file = file;
  }
}

class Compiler {
  constructor() {
    this.modulePrefix = "";
    this.moduleNames = new Map();
    this.warnings = [];
    this.code = [];
    this.constants = [];
    this.lines = [];
    this.columns = [];
    this.files = [];
    this.fileAt = [];
    this.fileIndex = 0;
    this.scopes = [{ parent: null, names: new Set() }];
    this.hidden = 0;
  }

  emit(op, operand = null, line = 0, column = 0) {
    this.code.push([op, operand]);
    this.lines.push(line);
    this.columns.push(column);
    this.fileAt.push(this.fileIndex);
    return this.code.length - 1;
  }

  patch(position, operand) {
    this.code[position][1] = operand;
  }

  constant(value) {
    this.constants.push(value);
    return this.constants.length - 1;
  }

  declare(name) {
    this.scopes[this.scopes.length - 1].names.add(name);
  }

  enterScope() {
    this.scopes.push({ parent: this.scopes[this.scopes.length - 1], names: new Set() });
    this.emit("ENTER_SCOPE");
  }

  exitScope(line) {
    this.scopes.pop();
    this.emit("EXIT_SCOPE", null, line);
  }

  unwind(line) {
    const loop = this.loops[this.loops.length - 1];
    const depth = this.scopes.length - loop.depth;
    for (let count = 0; count < depth; count += 1) this.emit("EXIT_SCOPE", null, line);
  }

  nameFor(name) {
    for (let index = this.scopes.length - 1; index >= 1; index -= 1) {
      if (this.scopes[index].names.has(name)) return name;
    }
    return this.moduleNames.get(name) || name;
  }

  hiddenName(base) {
    this.hidden += 1;
    return `$${base}${this.hidden}`;
  }

  compileProgram(program) {
    for (const statement of program.body) this.compileStatement(statement);
    this.emit("HALT", null, this.lines[this.lines.length - 1] || 0);
    return { code: this.code, constants: this.constants, lines: this.lines,
             columns: this.columns, files: this.files, fileAt: this.fileAt };
  }

  compileStatement(node) {
    switch (node.type) {
      case "Let": {
        if (node.value) this.compileExpression(node.value);
        else this.emit("NIL", null, node.line, node.column);
        this.emit("DEFINE", this.constant(this.nameFor(node.name)), node.line, node.column);
        this.declare(node.name);
        return;
      }
      case "Function": {
        const fn = this.compileFunction(node, node.name);
        this.emit("CLOSURE", this.constant(fn), node.line, node.column);
        this.emit("DEFINE", this.constant(this.nameFor(node.name)), node.line, node.column);
        this.declare(node.name);
        return;
      }
      case "Print": {
        this.compileExpression(node.value);
        this.emit("PRINT", null, node.line, node.column);
        return;
      }
      case "Block": {
        this.enterScope();
        for (const statement of node.body) this.compileStatement(statement);
        this.exitScope(node.line);
        return;
      }
      case "If": {
        this.compileExpression(node.test);
        const jumpElse = this.emit("JUMP_IF_FALSE", null, node.line, node.column);
        this.compileStatement(node.consequent);
        if (node.alternate) {
          const jumpEnd = this.emit("JUMP", null, node.line, node.column);
          this.patch(jumpElse, this.code.length);
          this.compileStatement(node.alternate);
          this.patch(jumpEnd, this.code.length);
        } else {
          this.patch(jumpElse, this.code.length);
        }
        return;
      }
      case "While": {
        const start = this.code.length;
        this.compileExpression(node.test);
        const exit = this.emit("JUMP_IF_FALSE", null, node.line, node.column);
        const loop = { start, exits: [], continues: [], depth: this.scopes.length };
        this.loops.push(loop);
        this.compileStatement(node.body);
        this.loops.pop();
        for (const jump of loop.continues) this.patch(jump, start);
        this.emit("JUMP", start, node.line, node.column);
        this.patch(exit, this.code.length);
        for (const jump of loop.exits) this.patch(jump, this.code.length);
        return;
      }
      case "For":
        this.compileFor(node);
        return;
      case "Return": {
        if (node.value) this.compileExpression(node.value);
        else this.emit("NIL", null, node.line, node.column);
        this.emit("RETURN", null, node.line, node.column);
        return;
      }
      case "Break": {
        const loop = this.loops[this.loops.length - 1];
        if (!loop) throw new CompileError("break outside a loop", node.line, node.column);
        this.unwind(node.line);
        loop.exits.push(this.emit("JUMP", null, node.line, node.column));
        return;
      }
      case "Continue": {
        const loop = this.loops[this.loops.length - 1];
        if (!loop) throw new CompileError("continue outside a loop", node.line, node.column);
        this.unwind(node.line);
        loop.continues.push(this.emit("JUMP", null, node.line, node.column));
        return;
      }
      case "Expression":
        this.compileExpression(node.expression);
        this.emit("POP", null, node.line, node.column);
        return;
      default:
        throw new CompileError(`cannot compile ${node.type}`, node.line || 0, node.column || 0);
    }
  }

  compileFor(node) {
    this.enterScope();
    const iteratorName = this.hiddenName("range");
    if (node.end) {
      this.compileExpression(node.iterable);
      this.emit("DEFINE", this.constant(iteratorName), node.line, node.column);
      const limitName = this.hiddenName("limit");
      this.compileExpression(node.end);
      this.emit("DEFINE", this.constant(limitName), node.line, node.column);
      const start = this.code.length;
      this.emit("GET", this.constant(iteratorName), node.line, node.column);
      this.emit("GET", this.constant(limitName), node.line, node.column);
      this.emit("LT", null, node.line, node.column);
      const exit = this.emit("JUMP_IF_FALSE", null, node.line, node.column);
      this.enterScope();
      this.emit("GET", this.constant(iteratorName), node.line, node.column);
      this.emit("DEFINE", this.constant(node.name), node.line, node.column);
      this.declare(node.name);
      const loop = { start, exits: [], continues: [], depth: this.scopes.length };
      this.loops.push(loop);
      this.compileStatement(node.body);
      this.loops.pop();
      this.exitScope(node.line);
      for (const jump of loop.continues) this.patch(jump, this.code.length);
      this.emit("GET", this.constant(iteratorName), node.line, node.column);
      this.emit("CONST", this.constant(1), node.line, node.column);
      this.emit("ADD", null, node.line, node.column);
      this.emit("SET", this.constant(iteratorName), node.line, node.column);
      this.emit("POP", null, node.line, node.column);
      this.emit("JUMP", start, node.line, node.column);
      this.patch(exit, this.code.length);
      for (const jump of loop.exits) this.patch(jump, this.code.length);
    } else {
      const itemsName = this.hiddenName("items");
      this.compileExpression(node.iterable);
      this.emit("DEFINE", this.constant(itemsName), node.line, node.column);
      const indexName = this.hiddenName("index");
      this.emit("CONST", this.constant(0), node.line, node.column);
      this.emit("DEFINE", this.constant(indexName), node.line, node.column);
      const start = this.code.length;
      this.emit("GET", this.constant(indexName), node.line, node.column);
      this.emit("GET", this.constant(itemsName), node.line, node.column);
      this.emit("LEN", null, node.line, node.column);
      this.emit("LT", null, node.line, node.column);
      const exit = this.emit("JUMP_IF_FALSE", null, node.line, node.column);
      this.enterScope();
      this.emit("GET", this.constant(itemsName), node.line, node.column);
      this.emit("GET", this.constant(indexName), node.line, node.column);
      this.emit("INDEX_GET", null, node.line, node.column);
      this.emit("DEFINE", this.constant(node.name), node.line, node.column);
      this.declare(node.name);
      const listLoop = { start, exits: [], continues: [], depth: this.scopes.length };
      this.loops.push(listLoop);
      this.compileStatement(node.body);
      this.loops.pop();
      this.exitScope(node.line);
      for (const jump of listLoop.continues) this.patch(jump, this.code.length);
      this.emit("GET", this.constant(indexName), node.line, node.column);
      this.emit("CONST", this.constant(1), node.line, node.column);
      this.emit("ADD", null, node.line, node.column);
      this.emit("SET", this.constant(indexName), node.line, node.column);
      this.emit("POP", null, node.line, node.column);
      this.emit("JUMP", start, node.line, node.column);
      this.patch(exit, this.code.length);
      for (const jump of listLoop.exits) this.patch(jump, this.code.length);
    }
    this.exitScope(node.line);
  }

  compileFunction(node, name) {
    const savedCode = this.code;
    const savedLines = this.lines;
    const savedScopes = this.scopes;
    const savedLoops = this.loops;
    this.code = [];
    this.lines = [];
    this.scopes = [...savedScopes, { parent: savedScopes[savedScopes.length - 1], names: new Set(node.params) }];
    this.loops = [];
    for (const param of node.params) this.declare(param);
    for (const statement of node.body.body) this.compileStatement(statement);
    this.emit("NIL", null, node.line, node.column);
    this.emit("RETURN", null, node.line, node.column);
    const fn = { name: name || "<lambda>", arity: node.params.length, params: node.params,
                 code: this.code, lines: this.lines, constants: this.constants };
    this.code = savedCode;
    this.lines = savedLines;
    this.scopes = savedScopes;
    this.loops = savedLoops;
    return fn;
  }

  compileExpression(node) {
    switch (node.type) {
      case "Literal":
        if (node.value === null) this.emit("NIL", null, node.line, node.column);
        else if (node.value === true) this.emit("TRUE", null, node.line, node.column);
        else if (node.value === false) this.emit("FALSE", null, node.line, node.column);
        else this.emit("CONST", this.constant(node.value), node.line, node.column);
        return;
      case "Name":
        this.emit("GET", this.constant(this.nameFor(node.name)), node.line, node.column);
        return;
      case "Assign":
        this.compileExpression(node.value);
        this.emit("SET", this.constant(this.nameFor(node.name)), node.line, node.column);
        return;
      case "Binary": {
        if (["and", "&&", "or", "||"].includes(node.operator)) {
          const shortcut = node.operator === "and" || node.operator === "&&" ? "JUMP_IF_FALSE_KEEP" : "JUMP_IF_TRUE_KEEP";
          this.compileExpression(node.left);
          const jump = this.emit(shortcut, null, node.line, node.column);
          this.emit("POP", null, node.line, node.column);
          this.compileExpression(node.right);
          this.patch(jump, this.code.length);
          return;
        }
        this.compileExpression(node.left);
        this.compileExpression(node.right);
        const table = { "+": "ADD", "-": "SUB", "*": "MUL", "/": "DIV", "%": "MOD",
                        "==": "EQ", "!=": "NE", "<": "LT", "<=": "LE", ">": "GT", ">=": "GE",
                        "and": "AND", "&&": "AND", "or": "OR", "||": "OR" };
        this.emit(table[node.operator], null, node.line, node.column);
        return;
      }
      case "Unary": {
        this.compileExpression(node.operand);
        this.emit(node.operator === "-" ? "NEG" : "NOT", null, node.line, node.column);
        return;
      }
      case "List": {
        for (const item of node.items) this.compileExpression(item);
        this.emit("BUILD_LIST", node.items.length, node.line, node.column);
        return;
      }
      case "Map": {
        for (const entry of node.entries) {
          this.emit("CONST", this.constant(entry.key), node.line, node.column);
          this.compileExpression(entry.value);
        }
        this.emit("BUILD_MAP", node.entries.length, node.line, node.column);
        return;
      }
      case "Index": {
        this.compileExpression(node.object);
        this.compileExpression(node.index);
        this.emit("INDEX_GET", null, node.line, node.column);
        return;
      }
      case "IndexAssign": {
        this.compileExpression(node.object);
        this.compileExpression(node.index);
        this.compileExpression(node.value);
        this.emit("INDEX_SET", null, node.line, node.column);
        return;
      }
      case "Member": {
        this.compileExpression(node.object);
        this.emit("GET_FIELD", this.constant(node.name), node.line, node.column);
        return;
      }
      case "MemberAssign": {
        this.compileExpression(node.object);
        this.compileExpression(node.value);
        this.emit("SET_FIELD", this.constant(node.name), node.line, node.column);
        return;
      }
      case "Try": {
        this.compileExpression(node.value);
        this.emit("TRY", null, node.line, node.column);
        return;
      }
      case "Call": {
        this.compileExpression(node.callee);
        for (const arg of node.args) this.compileExpression(arg);
        this.emit("CALL", node.args.length, node.line, node.column);
        return;
      }
      case "Lambda": {
        const fn = this.compileFunction(node, null);
        this.emit("CLOSURE", this.constant(fn), node.line, node.column);
        return;
      }
      default:
        throw new CompileError(`cannot compile expression ${node.type}`, node.line || 0, node.column || 0);
    }
  }
}

export function compileModules(graph) {
  checkMemberAccess(graph);
  const moduleWarnings = [];
  for (const module of graph.order) {
    const body = module.imports.map((imported) => ({
      type: "Let",
      name: imported.alias,
      annotation: { type: "Type", name: "map", args: [{ type: "Type", name: "any", args: [], line: 0 }], line: 0 },
      value: { type: "Map", entries: [], line: 0 },
      line: 0,
    }));
    const { warnings } = check({ type: "Program", body: [...body, ...module.body] }, { file: module.path });
    moduleWarnings.push(...warnings);
  }
  const compiler = new Compiler();
  compiler.loops = [];
  const warnings = [];
  for (const module of graph.order) {
    compiler.fileIndex = compiler.files.length;
    compiler.files.push(module.path);
    compiler.modulePrefix = module.name;
    compiler.moduleNames = new Map();
    for (const statement of module.body) {
      if (statement.type === "Let" || statement.type === "Function") {
        compiler.moduleNames.set(statement.name, `${module.name}$${statement.name}`);
      }
    }
    for (const imported of module.imports) {
      const names = [...imported.module.exports.keys()];
      for (const name of names) {
        compiler.emit("CONST", compiler.constant(name), 0);
        compiler.emit("GET", compiler.constant(`${imported.module.name}$${name}`), 0);
      }
      compiler.emit("BUILD_MAP", names.length, 0);
      compiler.emit("DEFINE", compiler.constant(imported.alias), 0);
    }
    for (const statement of module.body) compiler.compileStatement(statement);
  }
  compiler.emit("HALT", null, 0);
  const bytecode = { code: compiler.code, constants: compiler.constants, lines: compiler.lines,
                     columns: compiler.columns, files: compiler.files, fileAt: compiler.fileAt };
  return { ...bytecode, warnings: moduleWarnings };
}

export function compile(input) {
  const program = typeof input === "string" ? parse(input) : input;
  const { warnings } = check(program);
  const compiler = new Compiler();
  compiler.loops = [];
  const bytecode = compiler.compileProgram(program);
  return { ...bytecode, warnings };
}
