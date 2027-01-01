import test from "node:test";
import assert from "node:assert/strict";
import { runJerusalem } from "../browser/engine.mjs";
import { createRuntime } from "../src/index.mjs";
const prog = body => `ASL [creator: browser]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;

const BODY = `FN [fib n]
WHEN [n < 2]
RETURN [n]
END
RETURN [fib(n - 1) + fib(n - 2)]
END
LIST [scores = 10, 20, 30]
PUSH [scores, 40]
SETAT [scores, 0, 5]
PRINT [fib(15)]
PRINT [sum(scores)]
PRINT [len(scores)]
WHEN [sum(scores) > 100]
PRINT ["big"]
ELSE
PRINT ["small"]
END
MODULE [math]
FN [square n]
RETURN [n * n]
END
END
PRINT [math.square(9)]
RECORD [person = name: "Aure", age: 30]
SETF [person, age, 31]
PRINT [getf(person, "age")]
SET [total = 0]
LOOP [i from 1 to 10]
SET [total = total + i]
END
PRINT [total]`;

test("browser engine: FN/LIST/WHEN-ELSE/MODULE/RECORD match Node interpreter", async () => {
  const browser = runJerusalem(prog(BODY));
  const node = await createRuntime({ traceMode: "summary" }).run(prog(BODY));
  assert.equal(node.status, "DONE");
  assert.deepEqual(browser, node.output);
  assert.deepEqual(browser, [610, 95, 4, "small", 81, 31, 55]);
});

test("browser engine defect hunt: fails closed, no host access", () => {
  assert.throws(() => runJerusalem(prog("PRINT [get(a, 5)]")), /unknown variable/);
  assert.throws(() => runJerusalem(prog("LIST [a = 1, 2]\nPRINT [get(a, 5)]")), /out of bounds/);
  assert.throws(() => runJerusalem(prog("PRINT [globalThis]")), /unknown variable/);
  assert.throws(() => runJerusalem(prog("ACT [send]")), /fails closed/);
  assert.throws(() => runJerusalem(prog("SET [x = 1 / 0]")), /division by zero/);
  assert.throws(() => runJerusalem(prog("LOOP [while true]\nSET [x = 1]\nEND")), /step cap/);
});
