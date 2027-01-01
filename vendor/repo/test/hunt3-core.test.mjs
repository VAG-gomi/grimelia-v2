// Hunt3 CORE A1-A15 regression tests (Council hunt round 3, e3983cb).
// A14 is bound: coverageMap/selectInvariant live in
// src/investigator.mjs, which this fix round must not edit
// (parent integrates); its test is skipped, not silently dropped.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {createRuntime, runFast, runWithSelfhost, compileToJs,
  compileToC, checkTypes, classifyTool} from "../src/index.mjs";
import {runJerusalem} from "../browser/index.mjs";

const wrap = b =>
  `ASL [creator: hunt3]\nGOAL [regression]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const interp = async (body, opts = {}) => createRuntime(opts).run(wrap(body));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "jer-hunt3-"));
function runC(body) {
  const dir = tmp();
  const c = path.join(dir, "p.c"), bin = path.join(dir, "p");
  fs.writeFileSync(c, compileToC(wrap(body)));
  execFileSync("cc", ["-std=c11", "-Wall", "-Werror", c, "-o", bin]);
  return execFileSync(bin, {encoding: "utf8"}).trim().split("\n").filter(Boolean);
}

test("A1 FN string coercion rejects canonically on every backend", async () => {
  const body = `FN [f]\nRETURN [1]\nEND\nPRINT [upper(f)]`;
  const r = await interp(body);
  assert.equal(r.status, "FAIL");
  assert.match(r.reason, /upper needs a string, got function/);
  assert.throws(() => runFast(wrap(body)), /upper needs a string, got function/);
  assert.throws(() => runJerusalem(wrap(body)), /upper needs a string, got function/);
  await assert.rejects(() => runWithSelfhost(wrap(body)),
    /upper needs a string, got function/);
  // join element, tlen, list/record coercion: same class.
  for (const b of [
    `FN [f]\nRETURN [1]\nEND\nLIST [xs = f]\nPRINT [join(xs, ",")]`,
    `FN [f]\nRETURN [1]\nEND\nPRINT [tlen(f)]`,
    `LIST [xs = 1]\nPRINT [upper(xs)]`,
    `RECORD [r = a: 1]\nPRINT [tlen(r)]`,
    `PRINT [tojson(upper)]`,
  ]) {
    const rr = await interp(b);
    assert.equal(rr.status, "FAIL", b);
    assert.throws(() => runFast(wrap(b)), /needs a string|tojson/, b);
    assert.throws(() => runJerusalem(wrap(b)), /needs a string|tojson/, b);
  }
  // Scalar coercion still works; trace never carries host source.
  assert.deepEqual((await interp(`PRINT [upper(123)]`)).output, ["123"]);
  const traced = await interp(`FN [f]\nRETURN [1]\nEND\nPRINT [f]`);
  assert.equal(traced.status, "DONE");
  assert.ok(!JSON.stringify(traced.trace).includes("function()"),
    "trace must not leak host function source");
});

test("A2 1e999 is Infinity on fast too", async () => {
  const body = `PRINT [1e999]\nPRINT [-1e999]`;
  assert.deepEqual((await interp(body)).output, [Infinity, -Infinity]);
  assert.deepEqual(runFast(wrap(body)).output, [Infinity, -Infinity]);
  assert.deepEqual(runJerusalem(wrap(body)), [Infinity, -Infinity]);
});

test("A3 circular list/record does not kill interpreter trace", async () => {
  for (const traceMode of ["full", "summary", "none"]) {
    const r = await interp(`LIST [xs = 1]\nPUSH [xs, xs]\nPRINT [len(xs)]`,
      {traceMode});
    assert.equal(r.status, "DONE", traceMode);
    assert.deepEqual(r.output, [2]);
    const r2 = await interp(
      `RECORD [r = a: 1]\nSETF [r, self, r]\nPRINT [r.a]`, {traceMode});
    assert.equal(r2.status, "DONE", traceMode);
    assert.deepEqual(r2.output, [1]);
  }
  assert.deepEqual(runFast(wrap(
    `LIST [xs = 1]\nPUSH [xs, xs]\nPRINT [len(xs)]`)).output, [2]);
});

test("A4 browser accepts parenthesized comparisons, rejects chains", async () => {
  for (const [body, expected] of [
    [`PRINT [(1 < 2) == true]`, [true]],
    [`PRINT [1 == (2 < 3)]`, [false]],
    [`PRINT [(1 < 2) != false]`, [true]],
  ]) {
    assert.deepEqual(runJerusalem(wrap(body)), expected, body);
    assert.deepEqual((await interp(body)).output, expected, body);
    assert.deepEqual(runFast(wrap(body)).output, expected, body);
  }
  assert.throws(() => runJerusalem(wrap(`PRINT [1 < 2 < 3]`)),
    /chained comparisons/);
});

test("A5 fast/selfhost deep recursion hits explicit depth cap, not host stack", async () => {
  const body = `FN [f n]\nWHEN [n == 0]\nRETURN [0]\nEND\nRETURN [f(n - 1)]\nEND\nPRINT [f(20000)]`;
  assert.throws(() => runFast(wrap(body)), /call depth cap 1000 exceeded/);
  await assert.rejects(() => runWithSelfhost(wrap(body)),
    /call depth cap 1000 exceeded/);
  // Interpreter/browser keep their deeper recursion; moderate
  // depth still works on fast.
  assert.deepEqual((await interp(body)).output, [0]);
  assert.deepEqual(runJerusalem(wrap(body)), [0]);
  assert.deepEqual(runFast(wrap(body.replace("20000", "500"))).output, [0]);
});

test("A6 C FN fallthrough (null return) rejected at compile time", () => {
  assert.throws(() => compileToC(wrap(
    `FN [f]\nWHEN [false]\nRETURN [1]\nEND\nEND\nPRINT [f()]`)),
    /may fall through and return null/);
  // Guaranteed return via WHEN/ELSE still compiles and matches.
  assert.deepEqual(runC(
    `FN [f n]\nWHEN [n > 0]\nRETURN [1]\nELSE\nRETURN [2]\nEND\nEND\nPRINT [f(0)]`),
    ["2"]);
});

test("A7 C min/max and mixed-type equality evaluate operands once", () => {
  assert.deepEqual(runC(
    `FN [f x]\nPRINT [x]\nRETURN [x]\nEND\nPRINT [min(f(1), 2)]`),
    ["1", "1"]);
  assert.deepEqual(runC(
    `FN [f x]\nPRINT [x]\nRETURN [x]\nEND\nPRINT [max(2, f(5))]`),
    ["5", "5"]);
  assert.deepEqual(runC(
    `FN [f]\nPRINT [9]\nRETURN [1]\nEND\nPRINT [f() == true]`),
    ["9", "false"]);
  assert.deepEqual(runC(
    `FN [f]\nPRINT [9]\nRETURN [1]\nEND\nPRINT [f() != true]`),
    ["9", "true"]);
});

test("A8 C record redeclare with new fields valid; list shadow param rejected", () => {
  assert.deepEqual(runC(
    `RECORD [r = a: 1]\nRECORD [r = a: 2, b: 3]\nPRINT [r.b]\nPRINT [r.a]`),
    ["3", "2"]);
  assert.throws(() => compileToC(wrap(
    `FN [f xs]\nLIST [xs = 7, 8]\nRETURN [len(xs)]\nEND\nLIST [ys = 1]\nPRINT [f(ys)]`)),
    /LIST xs shadows a parameter|does not cover/);
});

test("A9 IMPORT symlink cannot escape importDir (interp + fast)", async () => {
  const dir = tmp(), outside = tmp();
  fs.writeFileSync(path.join(outside, "secret.jerusalem"),
    `MODULE [secret]\nFN [f]\nRETURN [42]\nEND\nEND\n`);
  fs.symlinkSync(path.join(outside, "secret.jerusalem"),
    path.join(dir, "linked.jerusalem"));
  const prog = wrap(`IMPORT [linked]\nPRINT [secret.f()]`);
  const r = await createRuntime({importDir: dir}).run(prog);
  assert.equal(r.status, "FAIL");
  assert.match(r.reason, /import escapes importDir/);
  assert.throws(() => compileToJs(prog, {importDir: dir}),
    /import escapes importDir/);
  // Symlink to a file inside importDir still works.
  fs.writeFileSync(path.join(dir, "real.jerusalem"),
    `MODULE [real]\nFN [f]\nRETURN [7]\nEND\nEND\n`);
  fs.symlinkSync(path.join(dir, "real.jerusalem"),
    path.join(dir, "alias.jerusalem"));
  const ok = wrap(`IMPORT [alias]\nPRINT [real.f()]`);
  assert.deepEqual((await createRuntime({importDir: dir}).run(ok)).output, [7]);
  assert.deepEqual(compileToJs(ok, {importDir: dir}).run().output, [7]);
});

test("A10 codegen import reads fresh after file change", async () => {
  const dir = tmp();
  const file = path.join(dir, "mod.jerusalem");
  fs.writeFileSync(file, `FN [f]\nPRINT [99]\nRETURN [1]\nEND\n`);
  const prog = wrap(`IMPORT [mod]\nPRINT [f()]`);
  assert.deepEqual(compileToJs(prog, {importDir: dir}).run().output, [99, 1]);
  fs.writeFileSync(file, `FN [f]\nRETURN [2]\nEND\n`);
  assert.deepEqual(compileToJs(prog, {importDir: dir}).run().output, [2]);
  assert.deepEqual(
    (await createRuntime({importDir: dir}).run(prog)).output, [2]);
});

test("A11 checkTypes: concat, exponent, empty annotated list, FN scope", () => {
  const concat = checkTypes(wrap(`SET [s = "a" + 1]`));
  assert.equal(concat.ok, true, JSON.stringify(concat));
  assert.equal(concat.types.s, "string");
  assert.equal(checkTypes(wrap(`SET [x = 1e3]\nSET [x = "s"]`)).ok, false);
  assert.equal(checkTypes(wrap(`SET [x = .5]\nSET [x = "s"]`)).ok, false);
  const empty = checkTypes(wrap(`LIST [xs: number = ]\nPUSH [xs, "s"]`));
  assert.equal(empty.ok, false, JSON.stringify(empty));
  assert.equal(empty.elem.xs, "number");
  assert.equal(checkTypes(wrap(
    `FN [f]\nSET [x = 1]\nRETURN [x]\nEND\nSET [x = "s"]`)).ok, true);
  // Real arithmetic on a string is still flagged.
  assert.equal(checkTypes(wrap(`SET [s = "hi"]\nSET [y = s - 1]`)).ok, false);
});

test("A12 traceMode validated; none carries proof null", async () => {
  const r = await interp(`PRINT [42]`, {traceMode: "none"});
  assert.equal(r.status, "DONE");
  assert.equal(r.trace.length, 0);
  assert.equal(r.proof, null);
  assert.equal(r.traceValid, false);
  for (const bad of ["bogus", null, 42])
    assert.throws(() => createRuntime({traceMode: bad}), /traceMode must be/);
  const full = await interp(`PRINT [42]`);
  assert.equal(full.traceValid, true);
  assert.match(full.proof, /^[0-9a-f]{64}$/);
});

test("A13 cap options validated; no injection into generated JS", async () => {
  const loop = wrap(
    `SET [x = 0]\nLOOP [while x < 2000]\nSET [x = x + 1]\nEND\nPRINT [x]`);
  assert.throws(
    () => compileToJs(loop, {maxSteps: "(globalThis.__pwned = 123, 1e9)"}),
    /maxSteps must be a finite non-negative number/);
  assert.equal(globalThis.__pwned, undefined);
  for (const bad of [NaN, Infinity, -1, "10", null])
    assert.throws(() => compileToJs(loop, {maxSteps: bad}), /maxSteps/);
  for (const bad of [NaN, Infinity, -1, "10"])
    assert.throws(() => createRuntime({maxSteps: bad}), /maxSteps/);
  for (const bad of [NaN, Infinity, -1, "10"])
    assert.throws(() => createRuntime({timeoutMs: bad}), /timeoutMs/);
  // A real cap still fires.
  assert.throws(() => compileToJs(loop, {maxSteps: 10}).run(),
    /step cap exceeded/);
  const capped = await createRuntime({maxSteps: 10}).run(loop);
  assert.equal(capped.status, "FAIL");
});

test("A14 investigator malformed prior coverage rejected, never NaN", async () => {
  const {coverageMap, selectInvariant} = await import("../src/investigator.mjs");
  assert.throws(() => coverageMap("x"), /coverageMap/);
  assert.throws(() => coverageMap([null]), /coverageMap/);
  assert.throws(() => coverageMap([{searchedSpace: {"INV-HOST": {experiments: NaN}}}]), /coverageMap/);
  assert.throws(() => coverageMap([{findings: {}}]), /coverageMap/);
  assert.throws(() => selectInvariant({}, 1), /selectInvariant/);
  assert.throws(() => selectInvariant(coverageMap([]), NaN), /selectInvariant/);
  const sel = selectInvariant(coverageMap([]), 7);
  assert.ok(Number.isFinite(sel.selected.score));
});

test("A15 concurrent runs on one runtime do not leak memory", async () => {
  const rt = createRuntime({tools: {
    slow: classifyTool(async a => {
      await new Promise(r => setTimeout(r, 30));
      return a[0];
    }, ["compute"]),
  }});
  const [r1, r2] = await Promise.all([
    rt.run(wrap(`REMEMBER [k: one]\nACT [slow: a]\nVERIFY [true]`)),
    rt.run(wrap(`REMEMBER [k: two]\nACT [slow: b]\nVERIFY [true]`)),
  ]);
  assert.equal(r1.status, "DONE");
  assert.equal(r2.status, "DONE");
  assert.equal(r1.memory.k, "one");
  assert.equal(r2.memory.k, "two");
  // Sequential session persistence still works after the queue.
  const r3 = await rt.run(wrap(`PRINT [1]`));
  assert.equal(r3.memory.k, "two");
});
