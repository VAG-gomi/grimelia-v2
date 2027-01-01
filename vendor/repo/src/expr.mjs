// Safe expression evaluator: numbers, strings, variables, arithmetic,
// comparison, logic, field access (own-property only), named calls.
// No eval, no host access: identifiers are Jerusalem names only
// ([a-z][a-z0-9_]*, plus true/false literals); anything else —
// Infinity, globalThis, Math, CamelCase — is rejected at parse time,
// and an undefined lowercase name is an unknown variable at runtime,
// never a host global.
//
// Canonical operator semantics (all backends):
//   +   numbers add; if either side is a string and the other is a
//       string/number/bool, concatenate; otherwise throw.
//   - * / % and unary - : numbers only (bool/string/list/record/null
//       throw); division/modulo by zero throw.
//   < > <= >= : both numbers or both strings, otherwise throw.
//   == != : strict identity. Chained comparisons are rejected.
//   && || ! : Boolean coercion, &&/|| short-circuit and yield bool.
// Numbers: 12, 12.5, 12., .5, 1e3, 1.5e-2. Malformed (1.2.3, 1e,
// 123abc) is rejected. Expression size/depth are bounded so no
// backend dies with a stack overflow where another succeeds.
export const NAME_RE = /^[a-z][a-z0-9_]*$/;
export const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const RESERVED_NAMES = new Set(["true", "false", "while", "from", "to"]);
export const isValidName = n => NAME_RE.test(n) && !RESERVED_NAMES.has(n);
export const MAX_EXPR_TOKENS = 2048;
export const MAX_EXPR_DEPTH = 128;

const cache = new Map();
export function parseExpr(src) {
  if (cache.has(src)) return cache.get(src);
  const toks = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) {
      const m = src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
      const text = m[0], after = src[i + text.length] || "";
      if (/[0-9A-Za-z_.]/.test(after))
        throw new Error(`malformed number in expression: ${src.slice(i, i + text.length + 1)}`);
      toks.push({ t: "num", v: Number(text) }); i += text.length; continue;
    }
    if (c === '"' || c === "'") {
      const j = src.indexOf(c, i + 1);
      if (j < 0) throw new Error("unterminated string");
      toks.push({ t: "str", v: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      toks.push({ t: "id", v: src.slice(i, j) }); i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) { toks.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/%<>()!,.".includes(c)) { toks.push({ t: "op", v: c }); i++; continue; }
    throw new Error(`bad character in expression: ${c}`);
  }
  if (toks.length > MAX_EXPR_TOKENS)
    throw new Error(`expression too large (${toks.length} tokens, max ${MAX_EXPR_TOKENS})`);
  if (!toks.length) throw new Error("empty expression");
  let p = 0, depth = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const peekOp = v => peek()?.t === "op" && peek()?.v === v;
  const expect = v => { const t = next(); if (!t || t.v !== v) throw new Error(`expected ${v}`); };
  const enter = () => { if (++depth > MAX_EXPR_DEPTH) throw new Error("expression nested too deeply"); };
  const leave = () => { depth--; };
  function or() { let l = and(); while (peekOp("||")) { next(); l = { op: "||", l, r: and() }; } return l; }
  function and() { let l = cmp(); while (peekOp("&&")) { next(); l = { op: "&&", l, r: cmp() }; } return l; }
  function cmp() {
    let l = add();
    if (peek()?.t === "op" && ["==", "!=", "<", ">", "<=", ">="].includes(peek()?.v)) {
      const op = next().v; const r = add();
      if (peek()?.t === "op" && ["==", "!=", "<", ">", "<=", ">="].includes(peek()?.v))
        throw new Error("chained comparisons are not allowed; use &&");
      l = { op, l, r };
    }
    return l;
  }
  function add() { let l = mul(); while (peek()?.t === "op" && ["+", "-"].includes(peek()?.v)) { const op = next().v; l = { op, l, r: mul() }; } return l; }
  function mul() { let l = unary(); while (peek()?.t === "op" && ["*", "/", "%"].includes(peek()?.v)) { const op = next().v; l = { op, l, r: unary() }; } return l; }
  function unary() {
    if (peekOp("-")) { next(); enter(); const l = unary(); leave(); return { op: "neg", l }; }
    if (peekOp("!")) { next(); enter(); const l = unary(); leave(); return { op: "not", l }; }
    return atom();
  }
  function atom() {
    const t = next(); if (!t) throw new Error("unexpected end of expression");
    if (t.t === "num" || t.t === "str") return { lit: t.v };
    if (t.t === "op" && t.v === "(") { enter(); const e = or(); expect(")"); leave(); return e; }
    if (t.t === "id") {
      if (t.v === "true") return { lit: true };
      if (t.v === "false") return { lit: false };
      if (!isValidName(t.v))
        throw new Error(`unknown variable (invalid or reserved name): ${t.v}`);
      let node = { var: t.v }, display = t.v;
      for (;;) {
        if (peekOp(".")) {
          next(); const f = next();
          if (!f || f.t !== "id" || !FIELD_RE.test(f.v))
            throw new Error("field name expected after .");
          node = { field: node, name: f.v }; display += "." + f.v;
        } else if (peekOp("(")) {
          next(); enter(); const args = [];
          if (!peekOp(")")) { args.push(or()); while (peekOp(",")) { next(); args.push(or()); } }
          expect(")"); leave();
          return { call: node, args, name: display };
        } else break;
      }
      return node;
    }
    throw new Error(`unexpected token ${t.v}`);
  }
  const ast = or();
  if (p < toks.length) throw new Error(`trailing tokens in expression: ${src}`);
  cache.set(src, ast); return ast;
}

export const typeName = v => v === null ? "null" : Array.isArray(v) ? "list" : typeof v;
export function fieldOf(obj, name) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj))
    throw new Error(`field access .${name} needs a record`);
  if (!Object.prototype.hasOwnProperty.call(obj, name))
    throw new Error(`no field ${name}`);
  return obj[name];
}
export function applyBinary(op, l, r) {
  switch (op) {
    case "+":
      if (typeof l === "number" && typeof r === "number") return l + r;
      if ((typeof l === "string" || typeof r === "string") &&
          ["string", "number", "boolean"].includes(typeof l) &&
          ["string", "number", "boolean"].includes(typeof r))
        return String(l) + String(r);
      throw new Error(`+ needs numbers or string concatenation, got ${typeName(l)} + ${typeName(r)}`);
    case "-": case "*": case "/": case "%": {
      if (typeof l !== "number" || typeof r !== "number")
        throw new Error(`${op} needs numbers, got ${typeName(l)} ${op} ${typeName(r)}`);
      if ((op === "/" || op === "%") && r === 0)
        throw new Error(op === "/" ? "division by zero" : "modulo by zero");
      return op === "-" ? l - r : op === "*" ? l * r : op === "/" ? l / r : l % r;
    }
    case "==": return l === r;
    case "!=": return l !== r;
    case "<": case ">": case "<=": case ">=": {
      const ok = (typeof l === "number" && typeof r === "number") ||
                 (typeof l === "string" && typeof r === "string");
      if (!ok) throw new Error(`${op} needs two numbers or two strings, got ${typeName(l)} ${op} ${typeName(r)}`);
      return op === "<" ? l < r : op === ">" ? l > r : op === "<=" ? l <= r : l >= r;
    }
  }
  throw new Error(`bad operator ${op}`);
}
export function applyNeg(v) {
  if (typeof v !== "number") throw new Error(`unary - needs a number, got ${typeName(v)}`);
  return -v;
}

// resolve(calleeNode) runs before argument evaluation (same order
// on every backend); invoke(callee, args, displayName) then calls it.
export async function evalExpr(src, env, invoke, resolve) {
  const ev = async n => {
    if ("lit" in n) return n.lit;
    if (n.var) {
      if (!env.has(n.var)) throw new Error(`unknown variable ${n.var}`);
      return env.get(n.var);
    }
    if (n.field) return fieldOf(await ev(n.field), n.name);
    if (n.call) {
      const callee = resolve ? resolve(n.call) : n.call;
      const args = []; for (const a of n.args) args.push(await ev(a));
      return invoke(callee, args, n.name);
    }
    if (n.op === "neg") return applyNeg(await ev(n.l));
    if (n.op === "not") return !(await ev(n.l));
    if (n.op === "&&") return Boolean(await ev(n.l)) && Boolean(await ev(n.r));
    if (n.op === "||") return Boolean(await ev(n.l)) || Boolean(await ev(n.r));
    return applyBinary(n.op, await ev(n.l), await ev(n.r));
  };
  return ev(parseExpr(src));
}
// Synchronous fast path for call-free / builtin-only expressions
// (benchmark hardening). A user-FN call throws __needs_async__
// before it executes, so the async re-evaluation cannot duplicate
// side effects (builtins evaluated on the way are pure).
export function evalExprSync(src, env, invoke, resolve) {
  const ev = n => {
    if ("lit" in n) return n.lit;
    if (n.var) {
      if (!env.has(n.var)) throw new Error(`unknown variable ${n.var}`);
      return env.get(n.var);
    }
    if (n.field) return fieldOf(ev(n.field), n.name);
    if (n.call) {
      if (!invoke) throw new Error("__needs_async__");
      const callee = resolve(n.call);
      if (callee?.__jerusalem) throw new Error("__needs_async__");
      const args = n.args.map(ev);
      return invoke(callee, args, n.name);
    }
    if (n.op === "neg") return applyNeg(ev(n.l));
    if (n.op === "not") return !ev(n.l);
    if (n.op === "&&") return Boolean(ev(n.l)) && Boolean(ev(n.r));
    if (n.op === "||") return Boolean(ev(n.l)) || Boolean(ev(n.r));
    return applyBinary(n.op, ev(n.l), ev(n.r));
  };
  return ev(parseExpr(src));
}
// Resolve a callee node (var / field chain) against env synchronously.
export function resolveCallee(node, env) {
  if (node.var) {
    if (!env.has(node.var)) throw new Error(`unknown variable ${node.var}`);
    return env.get(node.var);
  }
  if (node.field) return fieldOf(resolveCallee(node.field, env), node.name);
  throw new Error("not callable");
}
