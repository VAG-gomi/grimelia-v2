import test from "node:test";import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {execFileSync} from "node:child_process";
import {createRuntime,runFast,runWithSelfhost,validate,compileToC}
  from "../src/index.mjs";
import {runJerusalem} from "../browser/index.mjs";

// Council hunt round 2, language-core groups 1,3-9,14-16,26.
// Canonical semantics pinned here: single namespace (builtins are
// initial bindings, later definition wins), executable top-level
// MODULE whose body only defines FN, exact arity/parts, integer
// indices, strict operators, own-field access, gate rejection of
// malformed numbers/names/LOOP/FN forms on every backend.
const wrap=body=>`ASL [creator: council]\nGOAL [regression]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
async function outcomes(body,raw=false){
  const program=raw?body:wrap(body);
  const interpR=await createRuntime({}).run(program);
  const attempt=fn=>{try{return{status:"DONE",output:fn()};}catch{return{status:"FAIL",output:[]};}};
  let self;try{self={status:"DONE",output:await runWithSelfhost(program)};}
  catch{self={status:"FAIL",output:[]};}
  return{interp:{status:interpR.status==="DONE"?"DONE":"FAIL",output:interpR.output},
    fast:attempt(()=>runFast(program).output),self,
    browser:attempt(()=>runJerusalem(program))};
}
async function parity(body,status,output){
  const o=await outcomes(body);
  for(const[name,r]of Object.entries(o)){
    assert.equal(r.status,status,`${name} status for ${body.slice(0,60)}`);
    if(status==="DONE")assert.deepEqual(r.output,output,`${name} output for ${body.slice(0,60)}`);
  }
}

test("1 selfhost has no host passthrough",async()=>{
  await parity(`PRINT [eval("40 + 2")]`,"FAIL");
  await parity(`PRINT [Infinity]`,"FAIL");
  await parity(`PRINT [globalThis == globalThis]`,"FAIL");
  await parity(`RECORD [r = a: 5]\nPRINT [r.constructor]`,"FAIL");
  await parity(`RECORD [r = a: 5]\nPRINT [r.a]`,"DONE",[5]);
  await parity(String.raw`PRINT ["a\nb"]`,"DONE",["a\\nb"]);
  await parity(String.raw`PRINT ["a\"b"]`,"FAIL");
  await parity(`PRINT [constructor]`,"FAIL");
  await parity(`PRINT [toString]`,"FAIL");
});

test("3 browser gate matches validator",async()=>{
  for(const prog of[`PRINT [42]`,
      wrap(`PRINT [1]`)+`\nPRINT [2]`,
      `ASL [creator: x]\nGOAL [a]\nGOAL [b]\nHOLD [delete]\nPRINT [1]\nREPORT [ledger, proof]`]){
    assert.equal(validate(prog).verdict,"REPAIR");
    assert.throws(()=>runJerusalem(prog),/gate blocked/);
  }
  // __proto__ SETF is a safe own field on every backend, not a bypass.
  await parity(`RECORD [r = a: 1]\nSETF [r, __proto__, 5]\nPRINT [getf(r, "__proto__")]\nPRINT [r.a]`,
    "DONE",[5,1]);
});

test("4 single namespace: builtin/FN/var collisions, later wins",async()=>{
  await parity(`FN [abs x]\nRETURN [x + 100]\nEND\nPRINT [abs(-5)]`,"DONE",[95]);
  await parity(`FN [get x]\nRETURN [x + 100]\nEND\nLIST [xs = 7, 8]\nPRINT [get(xs)]`,"FAIL"); // list + number
  await parity(`SET [abs = 5]\nPRINT [abs(-1)]`,"FAIL");
  await parity(`FN [f x]\nRETURN [x + 1]\nEND\nSET [f = 5]\nPRINT [f]\nPRINT [f(1)]`,"FAIL");
  await parity(`FN [delete x]\nRETURN [x + 1]\nEND\nPRINT [delete(1)]`,"DONE",[2]);
  await parity(`SET [class = 7]\nPRINT [class]`,"DONE",[7]);
  await parity(`SET [g = abs]\nPRINT [g(-3)]`,"DONE",[3]);
});

test("5 validator FN scoping and params",async()=>{
  await parity(`FN [a]\nFN [helper]\nRETURN [1]\nEND\nRETURN [helper()]\nEND\nFN [b]\nFN [helper]\nRETURN [2]\nEND\nRETURN [helper()]\nEND\nPRINT [a()]\nPRINT [b()]`,
    "DONE",[1,2]);
  for(const body of[`FN [f true]\nRETURN [true]\nEND\nPRINT [f(7)]`,
      `FN [f x x]\nRETURN [x]\nEND\nPRINT [f(1, 2)]`,
      `FN [f X]\nRETURN [X]\nEND\nPRINT [f(7)]`,
      `FN [f 123]\nRETURN [1]\nEND\nPRINT [f(7)]`,
      `LOOP [banana]\nPRINT [1]\nEND`,
      `LOOP [i from 1]\nPRINT [i]\nEND`])
    await parity(body,"FAIL");
});

test("6 MODULE semantics: executable, top-level, later wins",async()=>{
  await parity(`MODULE [m]\nFN [f]\nRETURN [1]\nEND\nFN [f]\nRETURN [2]\nEND\nEND\nPRINT [m.f()]`,"DONE",[2]);
  await parity(`MODULE [m]\nFN [f]\nRETURN [1]\nEND\nEND\nMODULE [n]\nFN [f]\nRETURN [2]\nEND\nEND\nPRINT [m.f() + n.f()]`,"DONE",[3]);
  await parity(`MODULE [m]\nWHEN [false]\nFN [f]\nRETURN [3]\nEND\nEND\nEND\nPRINT [m.f()]`,"FAIL");
  await parity(`MODULE [m]\nFN [a]\nRETURN [b()]\nEND\nFN [b]\nRETURN [2]\nEND\nEND\nPRINT [m.a()]`,"FAIL");
  for(const body of[
      `FN [outer]\nMODULE [m]\nFN [f]\nRETURN [3]\nEND\nEND\nRETURN [m.f()]\nEND\nPRINT [outer()]`,
      `MODULE [m]\nMODULE [n]\nFN [f]\nRETURN [3]\nEND\nEND\nEND\nPRINT [m.f()]`,
      `MODULE [m]\nSET [x = 1]\nEND\nPRINT [x]`])
    await parity(body,"FAIL");
});

test("7 arity, index typing, SETAT",async()=>{
  for(const body of[
      `LIST [xs = 1, 2]\nPRINT [len(xs, nosuchvar)]`,
      `LIST [xs = 1, 2]\nPRINT [get(xs, 0, nosuchvar)]`,
      `RECORD [r = a: 5]\nPRINT [getf(r, "a", nosuchvar)]`,
      `PRINT [len()]`,`LIST [xs = 1]\nPRINT [get(xs)]`,
      `PRINT [abs(-1, nosuchvar)]`,`PRINT [upper()]`,
      `LIST [xs = 1, 2, 3]\nPRINT [getf(xs, "length")]`,
      `PRINT [getf("abc", "length")]`,
      `LIST [xs = 10, 20, 30]\nPRINT [get(xs, 1.5)]`,
      `LIST [xs = 10, 20, 30]\nPRINT [get(xs, "1")]`,
      `LIST [xs = 10, 20]\nPRINT [get(xs, true)]`,
      `LIST [xs = 10, 20]\nSETAT [xs, 0.5, 99]\nPRINT [len(xs)]`])
    await parity(body,"FAIL");
});

test("8 extra/empty parts and RECORD shape",async()=>{
  for(const body of[
      `LIST [xs = 1]\nPUSH [xs, 2, nosuchvar]\nPRINT [len(xs)]`,
      `LIST [xs = 1]\nSETAT [xs, 0, 9, nosuchvar]\nPRINT [get(xs, 0)]`,
      `RECORD [r = a: 1]\nSETF [r, a, 9, nosuchvar]\nPRINT [getf(r, "a")]`,
      `LIST [xs = , 1]\nPRINT [len(xs)]`,
      `LIST [xs = 1,, 2]\nPRINT [len(xs)]`,
      `SET [b = 7]\nRECORD [r = a: 1, b]\nPRINT [getf(r, "b")]`,
      `WHEN [false]\nPRINT [1]\nELSE [bogus]\nPRINT [2]\nEND`])
    await parity(body,"FAIL");
  await parity(`RECORD [r = Foo: 5, __proto__: 6]\nPRINT [getf(r, "Foo")]\nPRINT [getf(r, "__proto__")]`,
    "DONE",[5,6]);
  await parity(`RECORD [r = a: 1, a: 2]\nPRINT [getf(r, "a")]`,"DONE",[2]);
  await parity(`RECORD [r = ]\nSETF [r, a, 3]\nPRINT [r.a]`,"DONE",[3]);
});

test("9 malformed numbers rejected, valid forms agree",async()=>{
  await parity(`PRINT [1.2.3]`,"FAIL");
  await parity(`PRINT [.5]`,"DONE",[0.5]);
  await parity(`PRINT [1e3]`,"DONE",[1000]);
  await parity(`PRINT [1.]`,"DONE",[1]);
  await parity(`PRINT [1e]`,"FAIL");
});

test("14 syntax parity: comments, operator, depth, spacing, tabs",async()=>{
  await parity(`# hello\nPRINT [42]`,"DONE",[42]);
  await parity(`PRINT ! [42]`,"DONE",[42]);
  await parity(`PRINT @S [42]`,"DONE",[42]);
  await parity(`PRINT[42]`,"DONE",[42]);
  await parity("PRINT\t[42]","DONE",[42]);
  await parity(`FN [f  x]\nRETURN [x]\nEND\nPRINT [f(7)]`,"DONE",[7]);
  await parity("FN [f\tx]\nRETURN [x]\nEND\nPRINT [f(7)]","DONE",[7]);
  await parity(`SET [x: number = 1]\nPRINT [x]`,"FAIL");
  // VERIFY ? [words] is the agent natural-language assertion: gate-valid
  // in a plan, but every executable backend fails closed rather than
  // mechanically claiming it passed. Mechanical VERIFY has no ?.
  assert.equal(validate(wrap(`VERIFY ? [same answer as reference]`)).verdict,"PASS");
  await parity(`VERIFY ? [same answer as reference]`,"FAIL");
  await parity(`VERIFY ! [true]`,"DONE",[]);
  await parity(`VERIFY @S [true]`,"DONE",[]);
  assert.throws(()=>compileToC(wrap(`VERIFY ? [same answer as reference]`)),
    /C codegen does not cover VERIFY \?/);
  // Operator/depth survive the interpreter's expanded-program re-gate.
  const shk=wrap(`SHK @S [unknowns explicit]\nWHEN [1 < 2]\nPRINT ["yes"]\nELSE\nPRINT ["no"]\nEND`);
  const shkRun=await createRuntime({}).run(shk);
  assert.equal(shkRun.status,"DONE");assert.deepEqual(shkRun.output,["yes"]);
});

test("15 C codegen mangles reserved/libc names",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-c-"));
  const cases=[
    [`SET [int = 5]\nPRINT [int]`,"5"],
    [`SET [main = 5]\nPRINT [main]`,"5"],
    [`FN [printf x]\nRETURN [x + 1]\nEND\nPRINT [printf(1)]`,"2"],
    [`LOOP [printf from 1 to 2]\nPRINT [printf]\nEND`,"1\n2"],
    [`FN [abs x]\nRETURN [x + 100]\nEND\nPRINT [abs(-5)]`,"95"],
    [`RECORD [r = Foo: 5]\nPRINT [r.Foo]`,"5"],
  ];
  cases.forEach(([body,want],i)=>{
    const c=path.join(dir,`p${i}.c`),bin=path.join(dir,`p${i}`);
    fs.writeFileSync(c,compileToC(wrap(body)));
    execFileSync("cc",["-std=c11","-Wall","-Werror",c,"-o",bin]);
    assert.equal(execFileSync(bin,{encoding:"utf8"}).trim(),want,body);
  });
  // Shadowed/forward/duplicate definitions reject explicitly, never UB C.
  assert.throws(()=>compileToC(wrap(`SET [abs = 5]\nPRINT [abs(-1)]`)),/does not cover/);
  assert.throws(()=>compileToC(wrap(`PRINT [f()]\nFN [f]\nRETURN [1]\nEND`)),/unknown function/);
  assert.throws(()=>compileToC(wrap(
    `MODULE [m]\nFN [f]\nRETURN [1]\nEND\nFN [f]\nRETURN [2]\nEND\nEND\nPRINT [m.f()]`)),
    /does not cover/);
});

test("16 assorted parity",async()=>{
  await parity(`FN [f]\nSET [x = 1]\nEND\nPRINT [f()]\nPRINT [f() == f()]`,"DONE",[null,true]);
  await parity(`LOOP [i from "1" to "3"]\nPRINT [i]\nEND`,"FAIL");
  await parity(`LOOP [i from true to 3]\nPRINT [i]\nEND`,"FAIL");
  await parity(`LOOP [i from 1.5 to 3]\nPRINT [i]\nEND\nPRINT [i]`,"DONE",[1.5,2.5,3.5]);
  await parity(`SET [t = 0]\nLOOP [i from 1 to 60000]\nSET [t = t + 1]\nEND\nPRINT [t]`,"DONE",[60000]);
  await parity(`SET [x = 5]\nVERIFY [last == 5]\nPRINT [1]`,"DONE",[1]);
  await parity(`SET [x = "hello"]\nVERIFY [contains: ell]\nPRINT [1]`,"DONE",[1]);
  await parity(`INTERFACE [Shape = area: number]\nRECORD [r = area: 3]\nPRINT [getf(r, "area")]`,"DONE",[3]);
  await parity(`PRINT ["a]b"]`,"FAIL");
  await parity(`PRINT [${"(".repeat(2000)}1${")".repeat(2000)}]`,"FAIL");
  await parity(`PRINT [${Array(20000).fill("1").join("+")}]`,"FAIL");
  await parity(`PRINT [1 < 2 < 3]`,"FAIL");
  await parity(`PRINT [--5 + - -3]`,"DONE",[8]);
  // IMPORT is interp/fast only; browser/selfhost fail closed explicitly.
  const imp=wrap(`IMPORT  [math]\nPRINT [math.clamp(5, 0, 3)]`);
  assert.deepEqual((await createRuntime({}).run(imp)).output,[3]);
  assert.deepEqual(runFast(imp).output,[3]);
  assert.throws(()=>runJerusalem(imp),/fails closed on: IMPORT/);
  await assert.rejects(()=>runWithSelfhost(imp),/unsupported head IMPORT/);
});

test("26 strict arithmetic: no string mult, no bool arith",async()=>{
  for(const body of[`PRINT ["a" * 3]`,`PRINT [true + 1]`,`PRINT [-"5"]`,
      `PRINT ["5" * 2]`,`PRINT [1 + true]`])
    await parity(body,"FAIL");
  await parity(`PRINT ["x" + true]`,"DONE",["xtrue"]);
  await parity(`LIST [xs = true, 2]\nPRINT [sum(xs)]`,"DONE",[3]); // builtin coercion kept
});
