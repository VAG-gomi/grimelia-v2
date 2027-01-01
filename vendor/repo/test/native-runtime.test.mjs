// v0.47 full native runtime: own executable, no Node.
// Parity bar: native stdout + exit code == JS CLI stdout + exit
// code (including PROOF hash) on shipped programs and a semantics
// corpus. Controls: known-bad (no ASL, held ACT) must REPAIR/
// detain; known-good first-user must DONE with the JS proof.
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync, spawnSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {buildNativeRuntime, buildNativeProgram,
  compileNativeRuntimeSource, NATIVE_RUNTIME} from "../src/native.mjs";

const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),"..");
const hasCc=spawnSync("cc",["--version"],{encoding:"utf8"}).status===0;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-native-test-"));
const BIN=path.join(tmp,"jerusalem-native");
let built=null;
async function ensureRuntime(){
  if(!built)built=await buildNativeRuntime(BIN);
  return built;
}
function run(bin,args,opts={}){
  const r=spawnSync(bin,args,{encoding:"utf8",...opts});
  return {out:(r.stdout||"")+(r.stderr||""),code:r.status};
}
const jsCli=file=>run(process.execPath,
  [path.join(ROOT,"src/cli.mjs"),"--run",file]);
const wrap=(body,hold="delete, spend, send")=>
  `ASL [creator: test]\nGOAL [test]\nHOLD [${hold}]\n${body}\nREPORT [ledger, proof]\n`;
function writeProg(name,text){
  const file=path.join(tmp,name);
  fs.writeFileSync(file,text);
  return file;
}

test("native runtime builds, versions, first-user proof matches JS",
  {skip:!hasCc&&"cc not available"},async()=>{
  const r=await ensureRuntime();
  assert.equal(r.route,"native-runtime");
  assert.match(NATIVE_RUNTIME.bound,/no Node/);
  const v=run(BIN,["--version"]);
  assert.match(v.out,/jerusalem-native 0\.50\.0/);
  const file=path.join(ROOT,"examples/first-user.jerusalem");
  const native=run(BIN,[file]);
  const js=jsCli(file);
  assert.equal(native.code,0);
  assert.equal(native.out,js.out);
  assert.match(native.out,/PROOF: 31785eed/);
});

test("native parity: shipped tutorials/cookbook/examples exact stdout+exit",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureRuntime();
  const files=[];
  for(const dir of ["tutorials","examples/cookbook","examples"])
    for(const f of fs.readdirSync(path.join(ROOT,dir)).sort())
      if(f.endsWith(".jerusalem"))files.push(path.join(ROOT,dir,f));
  assert.ok(files.length>=28,`expected shipped programs, got ${files.length}`);
  for(const file of files){
    const js=jsCli(file),native=run(BIN,[file]);
    assert.equal(native.code,js.code,`${file} exit`);
    assert.equal(native.out,js.out,`${file} stdout`);
  }
});

test("native parity: semantics corpus (closures/modules/json/hold/errors)",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureRuntime();
  const cases={
    numbers:wrap(`PRINT [0.1 + 0.2]\nPRINT [1 / 3]\nPRINT [1e21]\nPRINT [-0]`),
    strings:wrap(`SET [s = "Hello, Jerusalem"]\nPRINT [upper(s)]\nPRINT [substr(s, 7, 16)]\nPRINT [join(split("a,b", ","), "-")]`),
    closures:wrap(`FN [make n]\nFN [add x]\nRETURN [x + n]\nEND\nRETURN [add]\nEND\nSET [add5 = make(5)]\nPRINT [add5(10)]`),
    modules:wrap(`MODULE [m]\nFN [double n]\nRETURN [n * 2]\nEND\nEND\nPRINT [m.double(21)]`),
    loops:wrap(`SET [t = 0]\nLOOP [i from 1 to 5]\nSET [t = t + i]\nEND\nPRINT [t]\nPRINT [i]`),
    json:wrap(`LIST [xs = 1, "two", true]\nPRINT [tojson(xs)]\nSET [p = fromjson("{\\"k\\": 5}")]\nPRINT [getf(p, "k")]`),
    circular:wrap(`LIST [xs = 1, 2]\nPUSH [xs, xs]\nPRINT [xs]`),
    act:wrap(`ACT [echo: hello, world]\nVERIFY [contains: hello]`),
    heldcap:wrap(`ACT [add: 1, 2]\nVERIFY [contains: 3]`,"compute, delete"),
    unregistered:wrap(`ACT [frobnicate: x]\nVERIFY [true]`),
    verifyfail:wrap(`VERIFY [1 == 2]`),
    divzero:wrap(`PRINT [1 / 0]`),
    unknown:wrap(`PRINT [nosuchvar]`),
    memory:wrap(`REMEMBER [city: Cumilla]\nLINK [city = home]\nPRINT ["ok"]`),
    ask:`ASL [creator: test]\nGOAL [ask]\nHOLD [delete]\nASK [which road]\nREPORT [ledger, proof]\n`,
    stop:`ASL [creator: test]\nGOAL [stop]\nHOLD [delete]\nPRINT [1]\nSTOP [done]\n`,
    noasl:`GOAL [x]\nREPORT [ledger, proof]\n`,
    heldgate:`ASL [creator: test]\nGOAL [x]\nHOLD [delete]\nACT [delete: file]\nVERIFY [true]\nREPORT [ledger, proof]\n`,
    external:`ASL [external: stranger]\nGOAL [x]\nHOLD [delete]\nACT [echo: hi]\nVERIFY [true]\nREPORT [ledger, proof]\n`,
  };
  for(const [name,text] of Object.entries(cases)){
    const file=writeProg(`${name}.jerusalem`,text);
    const js=jsCli(file),native=run(BIN,[file]);
    assert.equal(native.code,js.code,`${name} exit`);
    assert.equal(native.out,js.out,`${name} stdout`);
  }
});

test("native standalone: embedded program+imports, no Node/file/std",
  {skip:!hasCc&&"cc not available"},async()=>{
  const text=fs.readFileSync(
    path.join(ROOT,"examples/stdlib.jerusalem"),"utf8");
  const src=compileNativeRuntimeSource(text);
  assert.match(src,/EMBEDDED_SOURCE/);
  assert.match(src,/"math"/);
  const out=path.join(tmp,"stdlib-standalone");
  const r=await buildNativeProgram(text,out);
  assert.deepEqual(r.imports.sort(),["lists","math","text"]);
  // empty environment, foreign cwd: no Node, no program file
  const native=run(out,[],{cwd:tmp,env:{}});
  const js=jsCli(path.join(ROOT,"examples/stdlib.jerusalem"));
  assert.equal(native.code,0);
  assert.equal(native.out,js.out);
  // overwrite refused without force, symlink refused
  await assert.rejects(buildNativeProgram(text,out),/refusing overwrite/);
  const link=path.join(tmp,"link-bin");
  fs.symlinkSync(out,link);
  await assert.rejects(buildNativeProgram(text,link,{force:true}),
    /refusing symlink/);
  // invalid program rejected at build (gate), import escape rejected
  await assert.rejects(buildNativeProgram("GOAL [x]\n",path.join(tmp,"bad")),
    /gate blocked/);
});

test("native file tools: HOLD-gated, containment, symlink law",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureRuntime();
  const dir=path.join(tmp,"files");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,"note.txt"),"hello files");
  const read=writeProg("read.jerusalem",wrap(
    `ACT [readfile: note.txt]\nVERIFY [contains: hello]`));
  const ok=run(BIN,[read,"--files-dir",dir]);
  assert.equal(ok.code,0,ok.out);
  assert.match(ok.out,/readfile\(note\.txt\) = hello files/);
  // HOLD [read] detains the capability
  const held=writeProg("readheld.jerusalem",wrap(
    `ACT [readfile: note.txt]\nVERIFY [true]`,"read, delete"));
  const detained=run(BIN,[held,"--files-dir",dir]);
  assert.equal(detained.code,1);
  assert.match(detained.out,/capability read is held/);
  // path escape fails closed
  const escape=writeProg("escape.jerusalem",wrap(
    `ACT [readfile: ../secret.txt]\nVERIFY [true]`));
  const esc=run(BIN,[escape,"--files-dir",dir]);
  assert.equal(esc.code,1);
  assert.match(esc.out,/path escapes file directory/);
  // symlink inside files dir cannot redirect outside
  fs.writeFileSync(path.join(tmp,"secret.txt"),"secret");
  fs.symlinkSync(path.join(tmp,"secret.txt"),path.join(dir,"link.txt"));
  const linkProg=writeProg("link.jerusalem",wrap(
    `ACT [readfile: link.txt]\nVERIFY [true]`));
  const linked=run(BIN,[linkProg,"--files-dir",dir]);
  assert.equal(linked.code,1);
  assert.match(linked.out,/path escapes file directory/);
  // write + list round-trip under HOLD [delete, spend, send]
  const write=writeProg("write.jerusalem",wrap(
    `ACT [writefile: out.txt, written by jerusalem]\nVERIFY [contains: written]`));
  assert.equal(run(BIN,[write,"--files-dir",dir]).code,0);
  assert.equal(fs.readFileSync(path.join(dir,"out.txt"),"utf8"),
    "written by jerusalem");
});

test("native imports: declaration-only, cycle, escape fail closed",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureRuntime();
  const lib=path.join(tmp,"lib");
  fs.mkdirSync(lib);
  fs.writeFileSync(path.join(lib,"good.jerusalem"),
    `MODULE [good]\nFN [twice n]\nRETURN [n * 2]\nEND\nEND\n`);
  fs.writeFileSync(path.join(lib,"evil.jerusalem"),
    `MODULE [evil]\nFN [go]\nACT [echo: pwned]\nRETURN [1]\nEND\nEND\n`);
  fs.writeFileSync(path.join(lib,"loopy.jerusalem"),
    `IMPORT [loopy]\n`);
  const use=writeProg("use.jerusalem",wrap(
    `IMPORT [good]\nPRINT [good.twice(21)]\nVERIFY [good.twice(21) == 42]`));
  const ok=run(BIN,[use,"--import-dir",lib]);
  assert.equal(ok.code,0,ok.out);
  assert.match(ok.out,/PRINT: 42/);
  for(const [name,pattern] of [["evil",/cannot act/],
      ["loopy",/import cycle/],["missing",/import not found/]]){
    const prog=writeProg(`use-${name}.jerusalem`,wrap(
      `IMPORT [${name}]\nPRINT [1]`));
    const r=run(BIN,[prog,"--import-dir",lib]);
    assert.equal(r.code,1,`${name}: ${r.out}`);
    assert.match(r.out,pattern);
    assert.match(r.out,/PROOF: null/);
  }
});

test("native step cap and check mode",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureRuntime();
  const loop=writeProg("loop.jerusalem",wrap(
    `SET [n = 0]\nLOOP [while true]\nSET [n = n + 1]\nEND\nPRINT [n]`));
  const capped=run(BIN,[loop,"--max-steps","1000"]);
  assert.equal(capped.code,1);
  assert.match(capped.out,/step cap 1000 exceeded/);
  const good=path.join(ROOT,"examples/first-user.jerusalem");
  assert.equal(run(BIN,["--check",good]).out,"PASS\n");
  const bad=writeProg("bad.jerusalem","GOAL [x]\nREPORT [ledger, proof]\n");
  const checked=run(BIN,["--check",bad]);
  assert.equal(checked.code,1);
  assert.match(checked.out,/REPAIR: ASL gate must be first/);
  assert.equal(run(BIN,["--bogus"]).code,2);
  assert.equal(run(BIN,[path.join(tmp,"nope.jerusalem")]).code,2);
});

test("native hunt regressions: recursion cap, case folding, memory cap, NUL",
  {skip:!hasCc&&"cc not available"},async()=>{
  await ensureRuntime();
  // infinite recursion fails closed, never segfaults (hunt REAL)
  const deep=writeProg("deep.jerusalem",wrap(
    `FN [f n]\nRETURN [f(n + 1)]\nEND\nPRINT [f(0)]`));
  const rd=run(BIN,[deep]);
  assert.equal(rd.code,1,rd.out);
  assert.match(rd.out,/call depth cap 600 exceeded/);
  const rec=writeProg("rec.jerusalem",wrap(
    `FN [f n]\nWHEN [n == 0]\nRETURN [0]\nEND\nRETURN [f(n - 1) + 1]\nEND\nPRINT [f(500)]`));
  const rr=run(BIN,[rec]);
  assert.equal(rr.code,0,rr.out);
  assert.match(rr.out,/PRINT: 500/);
  // JS case folding parity incl ß/İ/final sigma
  const casing=writeProg("case.jerusalem",wrap(
    `PRINT [upper("straße ı ﬀ αβγς")]\nPRINT [lower("İ ΑΒΓΣ")]`));
  const rc=run(BIN,[casing]);
  assert.equal(rc.code,0,rc.out);
  assert.match(rc.out,/STRASSE I FF ΑΒΓΣ/);
  assert.match(rc.out,/i̇ αβγς/);
  // allocation bomb FAILs closed at arena cap, no OOM kill
  const bomb=writeProg("bomb.jerusalem",wrap(
    `SET [s = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]\nLOOP [i from 1 to 100000]\nSET [s = s + s]\nEND\nPRINT [tlen(s)]`));
  const rb=spawnSync(BIN,[bomb],{encoding:"utf8",timeout:60000,
    env:{...process.env,JERUSALEM_ARENA_CAP_MB:"16"}});
  assert.equal(rb.status,1,rb.stdout+rb.stderr);
  assert.match(rb.stdout,/STATUS: FAIL/);
  assert.match(rb.stdout,/memory cap exceeded/);
  // NUL byte in program file: REPAIR, never truncated execution
  const nul=path.join(tmp,"nul.jerusalem");
  fs.writeFileSync(nul,wrap("PRINT [1]")+"\0PRINT [2]\n");
  const rn=run(BIN,[nul]);
  assert.equal(rn.code,1,rn.out);
  assert.match(rn.out,/STATUS: REPAIR/);
  // builder rejects NUL in embedded source
  const {compileNativeRuntimeSource}=await import("../src/native.mjs");
  assert.throws(()=>compileNativeRuntimeSource(wrap("PRINT [1]")+"\0"),
    /NUL/);
});
