import test from "node:test";
import assert from "node:assert/strict";
import { runJerusalem } from "../browser/engine.mjs";
import { createRuntime } from "../src/index.mjs";
const prog = body => `ASL [creator: browser]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;

// INV-BROWSER B-01..B-07 regression: browser must match the interpreter.
test("B-01 FN SET is local, does not mutate global", async () => {
  const body = "SET [x = 1]\nFN [f n]\nSET [x = n]\nRETURN [x]\nEND\nPRINT [f(9)]\nPRINT [x]";
  assert.deepEqual(runJerusalem(prog(body)), [9, 1]);
  const node = await createRuntime({}).run(prog(body));
  assert.deepEqual(node.output, [9, 1]);
});

test("B-02 prototype fields fail closed in browser and interpreter getf", async () => {
  for (const expr of ["r.constructor", "r.__proto__", "r.toString",
                      'getf(r, "constructor")', 'getf(r, "__proto__")',
                      'getf(r, "toString")'])
    assert.throws(() => runJerusalem(prog(`RECORD [r = a: 1]\nPRINT [${expr}]`)),
      /missing field/, expr);
  // Own fields still work, including a field literally named constructor.
  assert.deepEqual(runJerusalem(prog(
    'RECORD [r = constructor: 7]\nPRINT [r.constructor]\nPRINT [getf(r, "constructor")]')), [7, 7]);
  // Interpreter getf: same own-property rule.
  for (const field of ["constructor", "__proto__", "toString"]) {
    const node = await createRuntime({}).run(prog(
      `RECORD [r = a: 1]\nPRINT [getf(r, "${field}")]`));
    assert.equal(node.status, "FAIL", field);
    assert.match(node.reason, /no field/);
  }
  const ok = await createRuntime({}).run(prog(
    'RECORD [r = a: 1]\nPRINT [getf(r, "a")]'));
  assert.deepEqual(ok.output, [1]);
  // SETF __proto__ must not mutate the record prototype in either engine.
  assert.deepEqual(runJerusalem(prog(
    'RECORD [r = a: 1]\nSETF [r, __proto__, 5]\nPRINT [getf(r, "__proto__")]\nPRINT [r.a]')), [5, 1]);
});

test("B-03 counted LOOP variable ends one-past-end", async () => {
  const body = "LOOP [i from 1 to 3]\nPRINT [i]\nEND\nPRINT [i]";
  assert.deepEqual(runJerusalem(prog(body)), [1, 2, 3, 4]);
  const node = await createRuntime({}).run(prog(body));
  assert.deepEqual(node.output, [1, 2, 3, 4]);
  // Empty range: variable holds the from-value, as in the interpreter.
  const empty = "LOOP [i from 5 to 3]\nPRINT [i]\nEND\nPRINT [i]";
  assert.deepEqual(runJerusalem(prog(empty)), [5]);
  assert.deepEqual((await createRuntime({}).run(prog(empty))).output, [5]);
});

test("B-04 RETURN outside FN throws", () => {
  assert.throws(() => runJerusalem(prog("PRINT [1]\nRETURN [2]\nPRINT [3]")),
    /RETURN outside FN/);
  assert.throws(() => runJerusalem(prog(
    "LOOP [i from 1 to 2]\nRETURN [i]\nEND")), /RETURN outside FN/);
  // RETURN inside FN (incl. nested WHEN/LOOP) still works.
  assert.deepEqual(runJerusalem(prog(
    "FN [f n]\nLOOP [i from 1 to 9]\nWHEN [i == n]\nRETURN [i * 10]\nEND\nEND\nRETURN [0]\nEND\nPRINT [f(3)]")), [30]);
});

test("B-05 deep recursion does not overflow the JS stack", () => {
  const body = "FN [f n]\nWHEN [n <= 0]\nRETURN [0]\nELSE\nRETURN [f(n - 1) + 1]\nEND\nEND\nPRINT [f(4000)]";
  assert.deepEqual(runJerusalem(prog(body)), [4000]);
});

test("B-06 sum of strings is NaN, not concatenation", async () => {
  const body = 'LIST [xs = "a", "b"]\nPRINT [sum(xs)]';
  const browser = runJerusalem(prog(body));
  assert.equal(browser.length, 1);
  assert.ok(Number.isNaN(browser[0]));
  const node = await createRuntime({}).run(prog(body));
  assert.ok(Number.isNaN(node.output[0]));
  assert.deepEqual(runJerusalem(prog("LIST [xs = 1, 2, 3]\nPRINT [sum(xs)]")), [6]);
});

test("B-07 string literals are verbatim, no escape processing", async () => {
  const body = 'PRINT ["a\\nb"]';
  assert.deepEqual(runJerusalem(prog(body)), ["a\\nb"]);
  const node = await createRuntime({}).run(prog(body));
  assert.deepEqual(node.output, ["a\\nb"]);
});
