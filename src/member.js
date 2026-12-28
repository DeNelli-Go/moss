import { place } from "./checker.js";

export class ModuleError extends Error {
  constructor(message, line = 0, column = 0, file = "") {
    super(place(message, line, column, file));
    this.name = "ModuleError";
    this.reason = message;
    this.line = line;
    this.column = column;
    this.file = file;
  }
}

const walk = (node, visit) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
    return;
  }
  if (node.type) visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === "type" || key === "line") continue;
    if (value && typeof value === "object") walk(value, visit);
  }
};

export function checkMemberAccess(graph) {
  for (const module of graph.order) {
    const aliases = new Map(module.imports.map((imported) => [imported.alias, imported.module]));
    if (aliases.size === 0) continue;
    for (const statement of module.body) {
      walk(statement, (node) => {
        if (node.type !== "Member" || node.object.type !== "Name") return;
        const target = aliases.get(node.object.name);
        if (!target) return;
        if (!target.exports.has(node.name)) {
          throw new ModuleError(`${target.name} has no export called ${node.name}`, node.line, node.column, module.path);
        }
      });
    }
  }
  return graph;
}
