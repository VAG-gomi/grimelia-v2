// Jerusalem browser engine: programming core, no eval, no host access.
// Supports SET PRINT WHEN/ELSE LOOP (counted + while) FN/RETURN (recursion,
// lexical scope) LIST/PUSH/SETAT + get/len/sum (bounds checked),
// MODULE namespaces, RECORD/SETF/getf, VERIFY. Agent lines (ASL/GOAL/HOLD/
// REPORT) are declarations here; ACT and other host lines fail closed.
//
// B-01..B-07 (INV-BROWSER): SET is local to the current scope frame (never
// mutates an enclosing/global variable, matching the interpreter); record
// field access is own-property only (no prototype/host leak); counted LOOP
// variable ends one-past-end; RETURN outside FN throws; execution runs on
// an explicit stack machine so deep recursion does not overflow the JS
// call stack; sum coerces with Number() like the interpreter (NaN for
// non-numeric, never string concatenation); string literals are verbatim
// (no escape processing), matching the interpreter tokenizer.
const STEP_CAP = 1000000;
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const setOwn = (o, k, v) => Object.defineProperty(o, k,
  { value: v, enumerable: true, writable: true, configurable: true });

function splitTop(s) {
  const parts = []; let depth = 0, quote = null, cur = "";
  for (const ch of s) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth--;
    if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

// --- expression parser (no eval) ---
function tokenize(s) {
  const toks = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(s[i + 1] || ""))) {
      const m = s.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
      const text = m[0], after = s[i + text.length] || "";
      if (/[0-9A-Za-z_.]/.test(after))
        throw new Error("malformed number in expression: " + s.slice(i, i + text.length + 1));
      toks.push({ t: "num", v: Number(text) }); i += text.length; continue;
    }
    if (c === '"' || c === "'") {
      // B-07: verbatim literal, no escape processing (interpreter parity).
      const j = s.indexOf(c, i + 1);
      if (j < 0) throw new Error("unterminated string");
      toks.push({ t: "str", v: s.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      toks.push({ t: "id", v: s.slice(i, j) }); i = j; continue;
    }
    const two = s.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) { toks.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/%<>!(),.".includes(c)) { toks.push({ t: "op", v: c }); i++; continue; }
    throw new Error("bad character in expression: " + c);
  }
  return toks;
}
const PREC = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
const NAME_RE = /^[a-z][a-z0-9_]*$/;
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const isValidName = n => NAME_RE.test(n) && !["true","false","while","from","to"].includes(n);
function parseExpr(s) {
  const toks = tokenize(s); let pos = 0, depth = 0;
  if (toks.length > 2048) throw new Error("expression too large (" + toks.length + " tokens, max 2048)");
  if (!toks.length) throw new Error("empty expression");
  const peek = () => toks[pos];
  function primary() {
    const tk = toks[pos++];
    if (!tk) throw new Error("empty expression");
    if (tk.t === "num" || tk.t === "str") return { k: "lit", v: tk.v };
    if (tk.t === "op" && tk.v === "(") {
      if (++depth > 128) throw new Error("expression nested too deeply");
      const e = binary(0); expect(")"); depth--;
      // A4: parenthesisation is semantic for the chained-comparison
      // check: (1 < 2) == true is legal, 1 < 2 < 3 is not.
      if (e && typeof e === "object") e.paren = true;
      return e;
    }
    if (tk.t === "op" && (tk.v === "!" || tk.v === "-")) {
      if (++depth > 128) throw new Error("expression nested too deeply");
      const a = primary(); depth--; return { k: "un", op: tk.v, a };
    }
    if (tk.t === "id") {
      if (tk.v === "true") return { k: "lit", v: true };
      if (tk.v === "false") return { k: "lit", v: false };
      if (!isValidName(tk.v))
        throw new Error("unknown variable (invalid or reserved name): " + tk.v);
      let node = { k: "var", name: tk.v }, display = tk.v;
      for (;;) {
        if (peek()?.v === ".") { pos++; const f = toks[pos++]; if (!f || f.t !== "id" || !FIELD_RE.test(f.v)) throw new Error("field name expected after ."); node = { k: "field", a: node, name: f.v }; display += "." + f.v; }
        else if (peek()?.v === "(") {
          pos++; const args = [];
          if (++depth > 128) throw new Error("expression nested too deeply");
          if (peek()?.v !== ")") { args.push(binary(0)); while (peek()?.v === ",") { pos++; args.push(binary(0)); } }
          expect(")"); depth--;
          return { k: "call", fn: node, args, name: display };
        } else break;
      }
      return node;
    }
    throw new Error("unexpected token: " + tk.v);
  }
  function expect(v) { const tk = toks[pos++]; if (!tk || tk.v !== v) throw new Error("expected " + v); }
  function binary(min) {
    let left = primary();
    for (;;) {
      const tk = peek();
      if (!tk || tk.t !== "op" || !(tk.v in PREC) || PREC[tk.v] < min) break;
      pos++; const right = binary(PREC[tk.v] + 1);
      left = { k: "bin", op: tk.v, a: left, b: right };
    }
    return left;
  }
  const e = binary(0);
  if (pos < toks.length) throw new Error("trailing tokens in expression: " + s);
  const CMP = ["==", "!=", "<", ">", "<=", ">="];
  (function walk(n) {
    if (!n || typeof n !== "object") return;
    if (n.k === "bin" && CMP.includes(n.op) &&
        ((n.a.k === "bin" && CMP.includes(n.a.op) && !n.a.paren) ||
         (n.b.k === "bin" && CMP.includes(n.b.op) && !n.b.paren)))
      throw new Error("chained comparisons are not allowed; use &&");
    walk(n.a); walk(n.b); walk(n.fn);
    if (n.args) n.args.forEach(walk);
  })(e);
  return e;
}

// --- environments ---
class Env {
  constructor(parent = null) { this.vars = new Map(); this.parent = parent; }
  get(name) {
    for (let e = this; e; e = e.parent) if (e.vars.has(name)) return e.vars.get(name);
    throw new Error("unknown variable: " + name);
  }
  // B-01: SET writes the current scope frame only (interpreter Env.set).
  set(name, value) { this.vars.set(name, value); }
  define(name, value) { this.vars.set(name, value); }
}


// --- gate: duplicate of src/validator.mjs canonical semantics ---
// The browser engine is standalone (no Node imports), so the gate is
// duplicated here; parity tests pin the two to the same verdicts.
// Raw PRINT without ASL/GOAL/HOLD/REPORT, duplicate GOAL, lines after
// REPORT, malformed LOOP/FN/names, empty/extra parts and malformed
// expressions all fail closed before execution. ACT/host heads still
// fail closed at execution (detention is the Node runtime's job).
const HEADS = ["ASL","JSD","LSN","ATH","BSM","MRK","TNQ","SHK","HRB","ILT","BRZ","HDD","BAD","NZR",
  "GOAL","PLAN","ACT","ASK","HOLD","LINK","VERIFY","REPORT","REMEMBER","DELEGATE","STOP",
  "CONTEXT","TARGET","PREDICT","ENERGY","ROLLOUT","COST",
  "SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF","IMPORT","INTERFACE"];
const BUILTIN_ARITY = {get:2,len:1,sum:1,getf:2,abs:1,min:2,max:2,sqrt:1,floor:1,ceil:1,round:1,pow:2,
  upper:1,lower:1,trim:1,tlen:1,contains:2,starts:2,ends:2,split:2,join:2,reverse:1,sort:1,avg:1,
  maxlist:1,minlist:1,tojson:1,fromjson:1,substr:3,indexof:2,charat:2,chr:1,codeat:2};
function gate(source) {
  const lines = [];
  String(source).split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith("#")) return;
    const m = t.match(/^([A-Z]+)(?:\s+([!?>~&]))?(?:\s+@([NKSJ]))?(?:\s*\[(.*)\])?$/);
    if (!m) throw new Error(`gate blocked: line ${i + 1}: bad form: ${t}`);
    const [, head, operator, depth, frame] = m;
    if (!HEADS.includes(head)) throw new Error(`gate blocked: line ${i + 1}: unknown head ${head}`);
    if (frame === undefined && !["END", "ELSE"].includes(head))
      throw new Error(`gate blocked: line ${i + 1}: missing frame`);
    if (frame !== undefined && ["END", "ELSE"].includes(head))
      throw new Error(`gate blocked: line ${i + 1}: ${head} takes no frame`);
    const frameText = frame ?? "";
    if (frame !== undefined && !frame.trim())
      throw new Error(`gate blocked: line ${i + 1}: empty frame`);
    if (frameText.includes("[") || frameText.includes("]"))
      throw new Error(`gate blocked: line ${i + 1}: nested frame not allowed in v0.1`);
    lines.push({ head, operator: operator || null, depth: depth || null, frame: frameText.trim() });
  });
  if (!lines.length) throw new Error("gate blocked: empty program");
  const heads = lines.map(l => l.head);
  const fail = r => { throw new Error("gate blocked: " + r); };
  if (heads[0] !== "ASL") fail("ASL gate must be first");
  for (const once of ["ASL", "GOAL", "REPORT"])
    if (heads.filter(h => h === once).length > 1) fail(`duplicate ${once}`);
  if (!heads.includes("GOAL")) fail("GOAL required");
  if (!heads.includes("REPORT") && heads[heads.length-1] !== "STOP") fail("REPORT required");
  if (heads[heads.length - 1] !== "REPORT" && heads[heads.length - 1] !== "STOP")
    fail("REPORT or STOP must be last");
  const src = (lines[0].frame.split(":")[0] || "").trim().toLowerCase();
  if (!["creator", "system", "agent", "external"].includes(src))
    fail("ASL source must be one of creator/system/agent/external");
  let seenStop = false;
  for (const l of lines) {
    if (seenStop) fail("nothing may follow STOP");
    if ((l.head === "SHK" || l.head === "TNQ") && !l.depth)
      fail(`${l.head} requires depth @N/@K/@S/@J`);
    if (l.head === "STOP") seenStop = true;
  }
  const userNames = new Set();
  for (const l of lines) {
    let m;
    if (l.head === "FN") l.frame.trim().split(/\s+/).forEach(n => userNames.add(n));
    if (["SET", "LIST", "RECORD"].includes(l.head) && (m = l.frame.match(/^([a-z][a-z0-9_]*)/))) userNames.add(m[1]);
    if (l.head === "MODULE" || l.head === "IMPORT") userNames.add(l.frame.trim());
    if (l.head === "LOOP" && (m = l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/))) userNames.add(m[1]);
  }
  const checkExpr = (srcText, what) => {
    let ast;
    try { ast = parseExpr(srcText); } catch (e) { fail(`${what}: ${e.message}`); }
    (function walk(n) {
      if (!n || typeof n !== "object") return;
      if (n.k === "call" && n.fn.k === "var" && hasOwn(BUILTIN_ARITY, n.fn.name) &&
          !userNames.has(n.fn.name) && n.args.length !== BUILTIN_ARITY[n.fn.name])
        fail(`${what}: ${n.fn.name} expects ${BUILTIN_ARITY[n.fn.name]} args, got ${n.args.length}`);
      walk(n.a); walk(n.b); walk(n.fn);
      if (n.args) n.args.forEach(walk);
    })(ast);
  };
  const stack = [];
  const inModuleBody = () => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].head === "FN") return false;
      if (stack[i].head === "MODULE") return true;
    }
    return false;
  };
  for (const l of lines) {
    if (inModuleBody() && !["FN", "WHEN", "ELSE", "LOOP", "END"].includes(l.head))
      fail(`MODULE body may only define FN, got ${l.head}`);
    if (l.head === "WHEN") { checkExpr(l.frame, "WHEN"); stack.push({ head: "WHEN", elseSeen: false }); }
    else if (l.head === "LOOP") {
      const wh = l.frame.match(/^while\s+(.+)$/s);
      const counted = l.frame.match(/^(\S+)\s+from\s+(.+)\s+to\s+(.+)$/s);
      if (wh) checkExpr(wh[1], "LOOP while");
      else if (counted) {
        if (!isValidName(counted[1])) fail(`LOOP variable name invalid: ${counted[1]}`);
        checkExpr(counted[2], "LOOP from"); checkExpr(counted[3], "LOOP to");
      } else fail("LOOP needs [i from a to b] or [while expr]");
      stack.push({ head: "LOOP" });
    } else if (l.head === "FN") {
      const parts = l.frame.trim().split(/\s+/);
      if (!isValidName(parts[0])) fail(`FN name invalid: ${parts[0]}`);
      const seen = new Set();
      for (const param of parts.slice(1)) {
        if (!isValidName(param)) fail(`FN parameter name invalid: ${param}`);
        if (seen.has(param)) fail(`duplicate FN parameter ${param}`);
        seen.add(param);
      }
      stack.push({ head: "FN" });
    } else if (l.head === "MODULE") {
      if (stack.length) fail("MODULE must be top-level (no nested MODULE, none inside FN/WHEN/LOOP)");
      if (!isValidName(l.frame.trim())) fail("MODULE needs [name]");
      stack.push({ head: "MODULE" });
    } else if (l.head === "ELSE") {
      const top = stack[stack.length - 1];
      if (!top || top.head !== "WHEN") fail("ELSE without WHEN");
      if (top.elseSeen) fail("duplicate ELSE in WHEN block");
      top.elseSeen = true;
    } else if (l.head === "END") {
      if (!stack.length) fail("END without block");
      stack.pop();
    } else if (l.head === "RETURN") {
      if (!stack.some(x => x.head === "FN")) fail("RETURN outside FN");
      checkExpr(l.frame, "RETURN");
    } else if (l.head === "SET") {
      const m = l.frame.match(/^(\S+)\s*=\s*(.+)$/s);
      if (!m || !isValidName(m[1])) fail("SET needs [name = expression]");
      checkExpr(m[2], "SET");
    } else if (l.head === "PRINT") checkExpr(l.frame, "PRINT");
    else if (l.head === "LIST") {
      const m = l.frame.match(/^(\S+)\s*=\s*(.*)$/s);
      if (!m || !isValidName(m[1])) fail("LIST needs [name = values]");
      if (m[2].trim()) for (const item of splitTop(m[2])) {
        if (!item) fail("LIST has an empty item");
        checkExpr(item, "LIST");
      }
    } else if (l.head === "PUSH") {
      const parts = splitTop(l.frame);
      if (parts.length !== 2 || !isValidName(parts[0]) || !parts[1]) fail("PUSH needs [name, value]");
      checkExpr(parts[1], "PUSH");
    } else if (l.head === "SETAT") {
      const parts = splitTop(l.frame);
      if (parts.length !== 3 || !isValidName(parts[0]) || !parts[1] || !parts[2]) fail("SETAT needs [name, index, value]");
      checkExpr(parts[1], "SETAT index"); checkExpr(parts[2], "SETAT value");
    } else if (l.head === "INTERFACE") {
      if (!/^[A-Z][A-Za-z0-9_]*(\s+extends\s+[A-Z][A-Za-z0-9_]*)?\s*=\s*[A-Za-z_][A-Za-z0-9_]*\s*:\s*\w+(\s*,\s*[A-Za-z_][A-Za-z0-9_]*\s*:\s*\w+)*$/.test(l.frame))
        fail("INTERFACE needs [Name = field: type, ...]");
    } else if (l.head === "RECORD") {
      const m = l.frame.match(/^(\S+?)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s);
      if (!m || !isValidName(m[1])) fail("RECORD needs [name = field: value, ...]");
      if (m[2].trim()) for (const part of splitTop(m[2])) {
        const fm = part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/s);
        if (!fm) fail(`RECORD field needs name: value, got ${part}`);
        checkExpr(fm[2], "RECORD");
      }
    } else if (l.head === "SETF") {
      const parts = splitTop(l.frame);
      if (parts.length !== 3 || !isValidName(parts[0]) || !FIELD_RE.test(parts[1]) || !parts[2])
        fail("SETF needs [name, field, value]");
      checkExpr(parts[2], "SETF");
    } else if (l.head === "IMPORT") {
      if (!/^[a-z][a-z0-9_-]*$/.test(l.frame.trim())) fail("IMPORT needs [module-name]");
    } else if (l.head === "VERIFY") {
      // VERIFY ? [words]: agent natural-language assertion; gate-valid,
      // execution fails closed (never mechanically claimed as passed).
      if (l.operator !== "?" && !/^last\s*==\s*\S/.test(l.frame) && !/^contains:\s*\S/.test(l.frame))
        checkExpr(l.frame, "VERIFY");
    }
  }
  if (stack.length) fail(`unclosed block ${stack[stack.length - 1].head}`);
  const report = lines.find(l => l.head === "REPORT");
  if (report) {
    const ws = report.frame.toLowerCase().match(/[a-z]+/g) || [];
    if (!(ws.includes("proof") && ws.includes("ledger") && !ws.includes("no")))
      fail("REPORT must carry [ledger, proof]");
  }
  return lines;
}

export function runJerusalem(source) {
  const lines = gate(source);
  const out = []; let steps = 0, last = null;
  const step = () => { if (++steps > STEP_CAP) throw new Error("step cap exceeded (possible infinite loop)"); };

  const global = new Env();
  const bounds = (a, i) => { if (!Array.isArray(a)) throw new Error("not a list"); if (!Number.isInteger(i) || i < 0 || i >= a.length) throw new Error("index out of bounds: " + i); };
  const fieldOf = (o, name) => {
    // B-02: own properties only; prototype/host values never leak.
    if (!o || typeof o !== "object" || Array.isArray(o) || !hasOwn(o, name))
      throw new Error("missing field: " + name);
    return o[name];
  };
  global.define("get", (a, i) => { bounds(a, i); return a[i]; });
  global.define("len", a => { if (!Array.isArray(a)) throw new Error("len of non-list"); return a.length; });
  // B-06: Number() coercion like the interpreter; strings sum to NaN.
  global.define("sum", a => { if (!Array.isArray(a)) throw new Error("sum of non-list"); return a.reduce((x, y) => x + Number(y), 0); });
  global.define("getf", (r, f) => fieldOf(r, f));
  // A1: string builtins coerce scalars only; FN/list/record reject
  // canonically instead of leaking host function source.
  const tn = v => v === null ? "null" : Array.isArray(v) ? "list" : typeof v;
  const needStr = (v, name) => {
    if (["string", "number", "boolean"].includes(typeof v)) return String(v);
    throw new Error(name + " needs a string, got " + tn(v));
  };
  const toJson = x => {
    let out;
    try {
      out = JSON.stringify(x, (k, v) => {
        if (typeof v === "function")
          throw new Error("tojson needs a JSON value, got function");
        return v;
      });
    } catch (e) {
      if (e.message.startsWith("tojson")) throw e;
      throw new Error("tojson needs a JSON-serializable value");
    }
    if (out === undefined) throw new Error("tojson needs a JSON value, got undefined");
    return out;
  };
  // Canonical display for VERIFY last/contains: never host source.
  const display = v => {
    if (typeof v === "function") return "<function>";
    if (v !== null && typeof v === "object") {
      const seen = new Set();
      try {
        return JSON.stringify(v, (k, x) => {
          if (typeof x === "function") return "<function>";
          if (x !== null && typeof x === "object") {
            if (seen.has(x)) return "<circular>";
            seen.add(x);
          }
          return x;
        });
      } catch { return "<unserializable>"; }
    }
    return String(v);
  };
  // Standard builtins, mirroring src/builtins.mjs exactly (browser has
  // no Node imports, so the table is duplicated; parity tests pin it).
  const builtins = {
    abs: x => Math.abs(Number(x)),
    min: (a, b) => Math.min(Number(a), Number(b)),
    max: (a, b) => Math.max(Number(a), Number(b)),
    sqrt: x => { if (Number(x) < 0) throw new Error("sqrt of negative"); return Math.sqrt(Number(x)); },
    floor: x => Math.floor(Number(x)),
    ceil: x => Math.ceil(Number(x)),
    round: x => Math.round(Number(x)),
    pow: (a, b) => Math.pow(Number(a), Number(b)),
    upper: s => needStr(s, "upper").toUpperCase(),
    lower: s => needStr(s, "lower").toLowerCase(),
    trim: s => needStr(s, "trim").trim(),
    tlen: s => needStr(s, "tlen").length,
    contains: (s, part) => needStr(s, "contains").includes(needStr(part, "contains")),
    starts: (s, part) => needStr(s, "starts").startsWith(needStr(part, "starts")),
    ends: (s, part) => needStr(s, "ends").endsWith(needStr(part, "ends")),
    split: (s, sep) => needStr(s, "split").split(needStr(sep, "split")),
    join: (list, sep) => { if (!Array.isArray(list)) throw new Error("join needs a list"); return list.map(x => needStr(x, "join")).join(needStr(sep, "join")); },
    reverse: list => { if (!Array.isArray(list)) throw new Error("reverse needs a list"); return [...list].reverse(); },
    sort: list => { if (!Array.isArray(list)) throw new Error("sort needs a list"); return [...list].sort((a, b) => Number(a) - Number(b)); },
    avg: list => { if (!Array.isArray(list)) throw new Error("avg needs a list"); return list.reduce((a, x) => a + Number(x), 0) / list.length; },
    maxlist: list => { if (!Array.isArray(list)) throw new Error("maxlist needs a list"); return Math.max(...list.map(Number)); },
    minlist: list => { if (!Array.isArray(list)) throw new Error("minlist needs a list"); return Math.min(...list.map(Number)); },
    tojson: x => toJson(x),
    fromjson: s => JSON.parse(needStr(s, "fromjson")),
    substr: (s, a, b) => needStr(s, "substr").slice(a, b),
    indexof: (s, part) => needStr(s, "indexof").indexOf(needStr(part, "indexof")),
    charat: (s, i) => needStr(s, "charat").charAt(i),
    chr: n => String.fromCharCode(n),
    codeat: (s, i) => needStr(s, "codeat").charCodeAt(i),
  };
  for (const [name, fn] of Object.entries(builtins)) global.define(name, fn);

  // matching END / ELSE for block starting at index i
  function block(i) {
    let depth = 0, elseAt = -1;
    for (let j = i; j < lines.length; j++) {
      const h = lines[j].head;
      if (["LOOP", "WHEN", "FN", "MODULE"].includes(h)) depth++;
      else if (h === "ELSE" && depth === 1) elseAt = j;
      else if (h === "END") { depth--; if (depth === 0) return { elseAt, end: j }; }
    }
    throw new Error("missing END for " + lines[i].head);
  }

  // B-05: explicit stack machine. Frames: exec / eval / cont / loop /
  // callReturn. Continuations are closures invoked from the main loop,
  // never nested, so Jerusalem call depth does not grow the JS stack.
  const stack = [];
  const values = [];
  const pushEval = (src, env) => stack.push({ k: "eval", node: parseExpr(src), env, stage: 0 });
  const pushCont = fn => stack.push({ k: "cont", fn });
  // Evaluate src, then run fn(value) as a continuation frame.
  const evalThen = (src, env, fn) => { pushCont(fn); pushEval(src, env); };
  // Evaluate srcs left-to-right, then fn(arrayOfValues).
  const evalAllThen = (srcs, env, fn) => {
    const vals = [];
    const next = i => {
      if (i >= srcs.length) { fn(vals); return; }
      evalThen(srcs[i], env, v => { vals.push(v); next(i + 1); });
    };
    next(0);
  };

  function stepEval(fr) {
    step();
    const { node, env } = fr;
    switch (node.k) {
      case "lit": stack.pop(); values.push(node.v); return;
      case "var": stack.pop(); values.push(env.get(node.name)); return;
      case "field":
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.a, env, stage: 0 }); }
        else { stack.pop(); values.push(fieldOf(values.pop(), node.name)); }
        return;
      case "un":
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.a, env, stage: 0 }); }
        else { stack.pop(); const v = values.pop();
          if (node.op === "!") values.push(!v);
          else { if (typeof v !== "number") throw new Error("unary - needs a number, got " + (v === null ? "null" : Array.isArray(v) ? "list" : typeof v)); values.push(-v); } }
        return;
      case "bin": {
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.a, env, stage: 0 }); return; }
        if (fr.stage === 1) {
          const a = values.pop();
          if (node.op === "&&") {
            if (!a) { stack.pop(); values.push(false); return; }
            fr.stage = 2; stack.push({ k: "eval", node: node.b, env, stage: 0 }); return;
          }
          if (node.op === "||") {
            if (a) { stack.pop(); values.push(true); return; }
            fr.stage = 2; stack.push({ k: "eval", node: node.b, env, stage: 0 }); return;
          }
          fr.left = a; fr.stage = 2;
          stack.push({ k: "eval", node: node.b, env, stage: 0 }); return;
        }
        stack.pop();
        const b = values.pop();
        if (node.op === "&&" || node.op === "||") { values.push(Boolean(b)); return; }
        const a = fr.left;
        const tn = v => v === null ? "null" : Array.isArray(v) ? "list" : typeof v;
        switch (node.op) {
          case "+":
            if (typeof a === "number" && typeof b === "number") { values.push(a + b); return; }
            if ((typeof a === "string" || typeof b === "string") &&
                ["string", "number", "boolean"].includes(typeof a) &&
                ["string", "number", "boolean"].includes(typeof b)) { values.push(String(a) + String(b)); return; }
            throw new Error("+ needs numbers or string concatenation, got " + tn(a) + " + " + tn(b));
          case "-": case "*": case "/": case "%":
            if (typeof a !== "number" || typeof b !== "number")
              throw new Error(node.op + " needs numbers, got " + tn(a) + " " + node.op + " " + tn(b));
            if ((node.op === "/" || node.op === "%") && b === 0)
              throw new Error(node.op === "/" ? "division by zero" : "modulo by zero");
            values.push(node.op === "-" ? a - b : node.op === "*" ? a * b : node.op === "/" ? a / b : a % b);
            return;
          case "==": values.push(a === b); return;
          case "!=": values.push(a !== b); return;
          case "<": case ">": case "<=": case ">=":
            if (!((typeof a === "number" && typeof b === "number") ||
                  (typeof a === "string" && typeof b === "string")))
              throw new Error(node.op + " needs two numbers or two strings, got " + tn(a) + " " + node.op + " " + tn(b));
            values.push(node.op === "<" ? a < b : node.op === ">" ? a > b : node.op === "<=" ? a <= b : a >= b);
            return;
        }
        throw new Error("bad operator " + node.op);
      }
      case "call": {
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.fn, env, stage: 0 }); return; }
        if (fr.stage === 1) {
          fr.fnVal = values.pop(); fr.args = []; fr.argIdx = 0; fr.stage = 2;
        }
        if (fr.stage === 2) {
          if (fr.argIdx > 0) fr.args.push(values.pop());
          if (fr.argIdx < node.args.length) {
            const argNode = node.args[fr.argIdx++];
            stack.push({ k: "eval", node: argNode, env, stage: 0 }); return;
          }
          fr.stage = 3;
        }
        // invoke
        stack.pop();
        const fn = fr.fnVal;
        if (typeof fn !== "function") throw new Error("not callable: " + (node.name || ""));
        if (fn.__jerusalem) {
          const { name, params, bodyStart, bodyEnd, defEnv } = fn.__jerusalem;
          if (fr.args.length !== params.length)
            throw new Error(name + " expects " + params.length + " args, got " + fr.args.length);
          const local = new Env(defEnv);
          params.forEach((p, i) => local.define(p, fr.args[i]));
          stack.push({ k: "callReturn" });
          stack.push({ k: "exec", pc: bodyStart, end: bodyEnd, env: local, moduleObj: null });
        } else {
          if (fr.args.length !== fn.length)
            throw new Error((node.name || "function") + " expects " + fn.length + " args, got " + fr.args.length);
          values.push(fn(...fr.args));
        }
        return;
      }
    }
    throw new Error("bad expression node");
  }

  function stepExec(fr) {
    if (fr.pc >= fr.end) { stack.pop(); return; }
    step();
    const { head, frame, operator } = lines[fr.pc];
    const env = fr.env, moduleObj = fr.moduleObj;
    if (["ASL", "GOAL", "HOLD", "REPORT", "INTERFACE"].includes(head)) { fr.pc++; return; }
    if (head === "SET") {
      const m = frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/s); if (!m) throw new Error("bad SET: " + frame);
      fr.pc++; evalThen(m[2], env, v => { env.set(m[1], v); last = v; });
    } else if (head === "PRINT") {
      fr.pc++; evalThen(frame, env, v => { last = v; out.push(v); });
    } else if (head === "VERIFY") {
      if (operator === "?") throw new Error("VERIFY ? natural-language assertion cannot be mechanically verified");
      fr.pc++;
      const eq = frame.match(/^last\s*==\s*(.*)$/s);
      const has = frame.match(/^contains:\s*(.*)$/s);
      if (eq) { if (display(last) !== eq[1].trim()) throw new Error("VERIFY failed: " + frame); }
      else if (has) { if (!display(last).includes(has[1].trim())) throw new Error("VERIFY failed: " + frame); }
      else evalThen(frame, env, v => { if (!v) throw new Error("VERIFY failed: " + frame); });
    } else if (head === "LIST") {
      const m = frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/s); if (!m) throw new Error("bad LIST: " + frame);
      fr.pc++;
      evalAllThen(m[2].trim() ? splitTop(m[2]) : [], env, vals => { env.define(m[1], vals); last = vals; });
    } else if (head === "PUSH") {
      const [name, e] = splitTop(frame); const a = env.get(name.trim());
      if (!Array.isArray(a)) throw new Error("PUSH on non-list");
      fr.pc++; evalThen(e, env, v => { a.push(v); last = a; });
    } else if (head === "SETAT") {
      const [name, ie, e] = splitTop(frame); const a = env.get(name.trim());
      fr.pc++;
      evalThen(ie, env, i => { bounds(a, i); evalThen(e, env, v => { a[i] = v; last = a; }); });
    } else if (head === "RECORD") {
      const m = frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s); if (!m) throw new Error("bad RECORD: " + frame);
      const fields = (m[2].trim() ? splitTop(m[2]) : []).map(part => {
        const fm = part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/s); if (!fm) throw new Error("bad RECORD field: " + part);
        return fm;
      });
      fr.pc++;
      evalAllThen(fields.map(fm => fm[2]), env, vals => {
        const rec = {};
        fields.forEach((fm, i) => setOwn(rec, fm[1], vals[i]));
        env.define(m[1], rec); last = rec;
      });
    } else if (head === "SETF") {
      const [name, field, e] = splitTop(frame); const r = env.get(name.trim());
      if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("SETF on non-record");
      fr.pc++; evalThen(e, env, v => { setOwn(r, field.trim(), v); last = r; });
    } else if (head === "WHEN") {
      const { elseAt, end: e2 } = block(fr.pc);
      const bodyStart = fr.pc + 1;
      fr.pc = e2 + 1;
      evalThen(frame, env, v => {
        if (v) stack.push({ k: "exec", pc: bodyStart, end: elseAt >= 0 ? elseAt : e2, env, moduleObj });
        else if (elseAt >= 0) stack.push({ k: "exec", pc: elseAt + 1, end: e2, env, moduleObj });
      });
    } else if (head === "LOOP") {
      const { end: e2 } = block(fr.pc);
      const bodyStart = fr.pc + 1;
      const counted = frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/s);
      const wh = frame.match(/^while\s+(.+)$/s);
      fr.pc = e2 + 1;
      if (counted) {
        evalAllThen([counted[2], counted[3]], env, ([from, to]) => {
          if (typeof from !== "number" || typeof to !== "number")
            throw new Error("LOOP bounds must be numbers");
          stack.push({ k: "loopCounted", varName: counted[1], cur: from, to,
            bodyStart, bodyEnd: e2, env, moduleObj });
        });
      } else if (wh) {
        stack.push({ k: "loopWhile", expr: wh[1], bodyStart, bodyEnd: e2, env, moduleObj, phase: "cond" });
      } else throw new Error("bad LOOP: " + frame);
    } else if (head === "FN") {
      const { end: e2 } = block(fr.pc);
      const parts = frame.split(/\s+/); const name = parts[0], params = parts.slice(1);
      const fn = function () { throw new Error("Jerusalem FN " + name + " is not a host function"); };
      fn.__jerusalem = { name, params, bodyStart: fr.pc + 1, bodyEnd: e2, defEnv: env };
      if (moduleObj) setOwn(moduleObj, name, fn); else env.define(name, fn);
      fr.pc = e2 + 1;
    } else if (head === "MODULE") {
      const { end: e2 } = block(fr.pc);
      const obj = {}; env.define(frame, obj);
      const bodyStart = fr.pc + 1;
      fr.pc = e2 + 1;
      stack.push({ k: "exec", pc: bodyStart, end: e2, env, moduleObj: obj });
    } else if (head === "RETURN") {
      fr.pc++;
      const unwind = value => {
        // Pop frames until the nearest FN call boundary.
        while (stack.length && stack[stack.length - 1].k !== "callReturn") stack.pop();
        if (!stack.length) throw new Error("RETURN outside FN");
        stack.pop();
        values.push(value);
      };
      if (frame) evalThen(frame, env, unwind);
      else unwind(null);
    } else {
      throw new Error("browser engine fails closed on: " + head);
    }
  }

  stack.push({ k: "exec", pc: 0, end: lines.length, env: global, moduleObj: null });
  while (stack.length) {
    const fr = stack[stack.length - 1];
    if (fr.k === "exec") stepExec(fr);
    else if (fr.k === "eval") stepEval(fr);
    else if (fr.k === "cont") { stack.pop(); fr.fn(values.pop()); }
    else if (fr.k === "callReturn") { stack.pop(); values.push(null); }
    else if (fr.k === "loopCounted") {
      step();
      // B-03: mirror the interpreter: var = cur before the check, cur
      // increments after each body, so after the loop var is one-past-end
      // (or the from-value when the body never runs).
      fr.env.define(fr.varName, fr.cur);
      if (!(fr.cur <= fr.to)) { stack.pop(); continue; }
      fr.cur++;
      stack.push({ k: "exec", pc: fr.bodyStart, end: fr.bodyEnd, env: fr.env, moduleObj: fr.moduleObj });
    } else if (fr.k === "loopWhile") {
      step();
      if (fr.phase === "cond") {
        fr.phase = "body";
        evalThen(fr.expr, fr.env, v => { fr.cond = v; });
      } else {
        if (!fr.cond) { stack.pop(); continue; }
        fr.phase = "cond";
        stack.push({ k: "exec", pc: fr.bodyStart, end: fr.bodyEnd, env: fr.env, moduleObj: fr.moduleObj });
      }
    } else throw new Error("bad machine frame: " + fr.k);
  }
  return out;
}
