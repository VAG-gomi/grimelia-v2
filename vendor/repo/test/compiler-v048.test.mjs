// v0.48 complete Jerusalem-written compiler: all heads handled,
// native compiler executable (no Node), bootstrap parity.
// Controls: known-bad no-ASL must REPAIR with no JS emitted;
// known-good first-user/corpus must compile byte-identical to
// the JS-hosted self compiler.
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync, spawnSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {buildNativeCompiler, compileNativeCompilerSource,
  compileWithSelfhost, runWithSelfhost, runCompiledJs,
  selfCompilerProgram, FROZEN_CORPUS, SELFHOST_SUBSET, HEADS}
  from "../src/index.mjs";

const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),"..");
const hasCc=spawnSync("cc",["--version"],{encoding:"utf8"}).status===0;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-compiler-test-"));
const BIN=path.join(tmp,"jerusalem-compiler");
let built=null;
async function ensureCompiler(){
  if(!built)built=await buildNativeCompiler(BIN);
  return built;
}
const wrap=(body,hold="delete, spend, send")=>
  `ASL [creator: test]\nGOAL [test]\nHOLD [${hold}]\n${body}\nREPORT [ledger, proof]\n`;
function compileNative(text,name="prog.jerusalem",args=[]){
  const file=path.join(tmp,name);
  fs.writeFileSync(file,text);
  const r=spawnSync(BIN,[file,...args],{encoding:"utf8",cwd:tmp,env:{}});
  return {out:r.stdout||"",err:r.stderr||"",code:r.status};
}

test("compiler head coverage: every grammar head handled",()=>{
  assert.deepEqual([...SELFHOST_SUBSET].sort(),[...HEADS].sort());
});

test("compiler agent heads: ACT/REMEMBER/LINK/ASK/STOP/declarations",async()=>{
  assert.deepEqual(await runWithSelfhost(wrap(
    `ACT [echo: hello, world]\nVERIFY [contains: hello]\nPRINT ["ok"]`)),["ok"]);
  assert.deepEqual(await runWithSelfhost(wrap(
    `ACT [add: 20, 22]\nVERIFY [contains: 42]\nPRINT ["ok"]`)),["ok"]);
  assert.deepEqual(await runWithSelfhost(wrap(
    `REMEMBER [city: Cumilla]\nLINK [city = home]\nPRINT ["ok"]`)),["ok"]);
  assert.deepEqual(await runWithSelfhost(wrap(
    `SHK @S [doubt]\nPLAN [road]\nCONTEXT [ctx]\nTARGET [goal]\nPRINT [7]`)),[7]);
  assert.deepEqual(await runWithSelfhost(wrap(
    `PRINT [1]\nASK [which road]`)),[1]);
  assert.deepEqual(await runWithSelfhost(
    `ASL [creator: t]\nGOAL [t]\nHOLD [delete]\nPRINT [1]\nSTOP [done]\n`),[1]);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `ACT [echo: hi]\nVERIFY [contains: hi]`,"compute")),
    /capability compute is held/);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `ACT [echo: hi]\nVERIFY [contains: hi]`,"computing")),
    /capability compute is held/);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `ACT [frobnicate: x]\nVERIFY [true]`)),/unregistered tool frobnicate/);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `DELEGATE [echo: hi]\nVERIFY [true]`)),/unregistered delegate echo/);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `CONTEXT [x]\nPREDICT [next]`)),/JEPA verbs fail closed/);
});

test("native compiler builds embedded, version, gate control",
  {skip:!hasCc&&"cc not available"},async()=>{
  const r=await ensureCompiler();
  assert.equal(r.route,"native-compiler");
  assert.match(compileNativeCompilerSource(),/EMBEDDED_COMPILER_SOURCE/);
  const v=spawnSync(BIN,["--version"],{encoding:"utf8"});
  assert.match(v.stdout,/jerusalem-native 0\.50\.0/);
  const bad=compileNative("PRINT [1]\n","bad.jerusalem");
  assert.equal(bad.code,1);
  assert.equal(bad.out,"");
  assert.match(bad.err,/REPAIR: ASL gate must be first/);
  await assert.rejects(buildNativeCompiler(BIN),/refusing overwrite/);
});

test("native compiler parity: corpus byte-identical to JS-hosted",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureCompiler();
  for(const c of FROZEN_CORPUS){
    const native=compileNative(c.source,`${c.name}.jerusalem`);
    assert.equal(native.code,0,c.name+" "+native.err);
    assert.equal(native.out.trimEnd(),
      await compileWithSelfhost(c.source),c.name);
    assert.deepEqual(runCompiledJs(native.out),c.expected,c.name);
  }
  const first=fs.readFileSync(
    path.join(ROOT,"examples/first-user.jerusalem"),"utf8");
  const native=compileNative(first,"first.jerusalem");
  assert.equal(native.out.trimEnd(),await compileWithSelfhost(first));
});

test("native compiler imports expanded by driver (stdlib)",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureCompiler();
  const file=path.join(ROOT,"examples/stdlib.jerusalem");
  const r=spawnSync(BIN,[file],{encoding:"utf8",cwd:ROOT,env:{}});
  assert.equal(r.status,0,r.stderr);
  assert.deepEqual(runCompiledJs(r.stdout),
    [100,12,55,2,76.75,"JERUSALEM!","60-70-85-92"]);
});

test("bootstrap native: compiler compiles itself, stage2 identical",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureCompiler();
  const compiler=fs.readFileSync(
    path.join(ROOT,"selfhost/full.jerusalem"),"utf8");
  const self=compileNative(compiler,"full.jerusalem");
  assert.equal(self.code,0,self.err);
  assert.equal(self.out.trimEnd(),await compileWithSelfhost(compiler));
  const c=FROZEN_CORPUS.find(x=>x.name==="fn-recursion");
  const stage2prog=compileNative(selfCompilerProgram(c.source),
    "stage2.jerusalem");
  assert.equal(stage2prog.code,0,stage2prog.err);
  assert.equal(runCompiledJs(stage2prog.out)[0],
    await compileWithSelfhost(c.source));
});

// Independent refuter regressions (Council v2.6 hunt, 6 REAL + 4 EDGE):
// compound/camel/retroactive HOLD, REMEMBER/LINK last + form,
// control-char encoding, malformed ACT, imported HOLD, CLI modes.
test("refuter regressions: HOLD compounds, retroactive, forms",async()=>{
  for(const hold of ["compute-file","compute_file","computeFile"])
    await assert.rejects(()=>runWithSelfhost(wrap(
      `ACT [echo: hi]\nVERIFY [contains: hi]`,hold)),
      /capability compute is held/,hold);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `ACT [echo: hi]\nHOLD [compute]\nVERIFY [contains: hi]`)),
    /capability compute is held/);
  assert.deepEqual(await runWithSelfhost(wrap(
    `PRINT [1]\nREMEMBER [city: Cumilla]\nVERIFY [last == 1]`)),[1]);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `REMEMBER [City: X]`)),/REMEMBER needs/);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `REMEMBER [city]`)),/REMEMBER needs/);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `LINK [a b]`)),/LINK needs/);
  assert.deepEqual(await runWithSelfhost(wrap(
    'PRINT ["a\\u0001b"]')),["a\\u0001b"]);
  await assert.rejects(()=>runWithSelfhost(wrap(
    `ACT [echo hi]\nVERIFY [true]`)),/ACT needs tool form/);
});

test("refuter regressions native: imported HOLD, NBSP, CLI modes",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureCompiler();
  fs.writeFileSync(path.join(tmp,"holdmod.jerusalem"),
    "ASL [creator: m]\nGOAL [m]\nHOLD [compute]\nFN [noop]\nRETURN [1]\nEND\n");
  const main=compileNative(wrap(
    `IMPORT [holdmod]\nACT [echo: hi]\nVERIFY [contains: hi]\nPRINT ["ok"]`),
    "imp-main.jerusalem");
  assert.equal(main.code,0,main.err);
  assert.deepEqual(runCompiledJs(main.out),["ok"]);
  const nbsp=compileNative("\u00a0"+wrap(`PRINT ["ok"]`),"nbsp.jerusalem");
  assert.equal(nbsp.code,0,nbsp.err);
  const conflict=spawnSync(BIN,["--check",path.join(tmp,"nbsp.jerusalem")],
    {encoding:"utf8"});
  assert.equal(conflict.status,2);
});
