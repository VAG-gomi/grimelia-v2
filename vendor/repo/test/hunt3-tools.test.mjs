// Hunt-3 tools/stdlib fixes C1-C14 (C15 rejected, not covered).
// Each test names the claim it locks in.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {encodeCompact,decodeCompact,parse,format,doctor,lintProgram,
  diagnostics,completions,formatProgram,createRepl,encodeBinary,
  decodeBinary,createRuntime,demoTools,narrate,validate,HEADS}
  from "../src/index.mjs";

const H="ASL [creator: x]\nGOAL [y]\nHOLD [delete]\nSHK @S [unknowns explicit]\n";
const T="\nREPORT [ledger, proof]";
const prog=body=>H+body+T;
const cli=(args,opts={})=>spawnSync(process.execPath,
  ["src/cli.mjs",...args],{encoding:"utf8",...opts});

test("C1 compact round-trip: frame content is never structure",()=>{
  const bodies=[
    "WHEN [x > 0]\nPRINT [1]\nEND",
    "PRINT [@S]",
    "PRINT [> x]",
    "PRINT [!]",
    "PRINT [3000]",
    "PRINT [3000, 4000]",
    'PRINT ["meet @N noon"]',
    'PRINT ["call @K now"]',
    "VERIFY [== x]",
    'SET [x = "a > b"]\nPRINT [x]',
    "SET [x = 1]\nVERIFY [x == 1]",
  ];
  for(const body of bodies){
    const p=prog(body);
    assert.equal(decodeCompact(encodeCompact(p)),format(parse(p)),body);
  }
  // GOAL frame starting with a comparison word keeps its frame.
  const goal="ASL [creator: x]\nGOAL [a > b]\nHOLD [delete]"+T;
  assert.equal(decodeCompact(encodeCompact(goal)),format(parse(goal)));
  // Corrupt token streams fail closed, never silently decode.
  assert.throws(()=>decodeCompact([2000,null,true,{}]),/bad compact token/);
  assert.throws(()=>decodeCompact([]),/non-empty/);
  assert.throws(()=>decodeCompact("nope"),/non-empty/);
  assert.throws(()=>decodeCompact([9999,"x"]),/outside line|unknown/);
  assert.throws(()=>decodeCompact([2000,9999]),/unknown compact code/);
});

test("C1 compact round-trip exact on every shipped std/example file",()=>{
  const files=[];
  const walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    const p=path.join(dir,e.name);
    if(e.isDirectory())walk(p);
    else if(e.name.endsWith(".jerusalem"))files.push(p);}};
  walk("std");walk("examples");
  assert.ok(files.length>=135,`expected >=135 files, got ${files.length}`);
  for(const f of files){
    const text=fs.readFileSync(f,"utf8");
    assert.equal(decodeCompact(encodeCompact(text)),
      format(parse(text)),f);
  }
});

test("C2 head lists derive from HEADS: completions, narrator, editor, spec",()=>{
  assert.deepEqual(new Set(completions("")),new Set(HEADS));
  assert.deepEqual(completions("SH"),["SHK"]);
  assert.deepEqual(completions("TN"),["TNQ"]);
  assert.deepEqual(completions("INT"),["INTERFACE"]);
  assert.deepEqual(completions("J"),["JSD"]);
  // Every head narrates with a real name, not the raw head fallback.
  for(const head of HEADS){
    const s=narrate({lines:[{head,operator:null,depth:null,frame:"x"}]});
    assert.ok(!s.startsWith(`${head}:`),`${head} has no SAY entry`);
  }
  const tm=fs.readFileSync("editor/jerusalem.tmLanguage.json","utf8");
  for(const head of HEADS)
    assert.ok(new RegExp(`\\b${head}\\b`).test(tm),`${head} missing in editor grammar`);
  const spec=fs.readFileSync("JERUSALEM_LANGUAGE_SPECIFICATION.md","utf8");
  const programming=/Programming:([^\n]*\n[^\n]*)/.exec(spec)[1];
  assert.ok(/\bINTERFACE\b/.test(programming),"spec programming list omits INTERFACE");
});

test("C3 doctor debug check is real: FAIL program reports debug:false",async()=>{
  const bad=await doctor(prog("PRINT [1 / 0]"));
  assert.equal(bad.debug,false);
  const good=await doctor(prog("PRINT [1]"));
  assert.deepEqual(good,{format:true,lint:true,debug:true,lsp:true,
    completions:true,explain:true});
  const invalid=await doctor("garbage");
  assert.equal(invalid.debug,false);
  assert.equal(typeof invalid.error,"string");
});

test("C4 CLI --doctor exit code gates on the result",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-doctor-"));
  const bad=path.join(dir,"bad.jerusalem");
  fs.writeFileSync(bad,"garbage\n");
  const rBad=cli(["--doctor",bad]);
  assert.equal(rBad.status,1,rBad.stdout+rBad.stderr);
  assert.equal(JSON.parse(rBad.stdout).format,false);
  const div0=path.join(dir,"div0.jerusalem");
  fs.writeFileSync(div0,prog("PRINT [1 / 0]")+"\n");
  assert.equal(cli(["--doctor",div0]).status,1);
  const rGood=cli(["--doctor","examples/first-user.jerusalem"]);
  assert.equal(rGood.status,0,rGood.stdout+rGood.stderr);
});

test("C5 formatter preserves comments, idempotently",()=>{
  const src="# top\nASL [creator: x]\nGOAL [y]\nHOLD [delete]\n"+
    "WHEN [1 < 2]\n# inside\nPRINT [1]\n# before end\nEND\n"+
    "REPORT [ledger, proof]\n# tail\n";
  const once=formatProgram(src);
  for(const c of ["# top","# inside","# before end","# tail"])
    assert.ok(once.includes(c),`comment ${c} deleted`);
  assert.match(once,/ {2}# inside/);
  assert.equal(formatProgram(once),once);
});

test("C6 linter is scope/binding aware",()=>{
  const msgs=body=>lintProgram(prog(body)).map(w=>w.message);
  // Same binding kind as SET: LIST/RECORD unused warn.
  assert.ok(msgs("LIST [xs = 1, 2]").includes("variable xs set but never used"));
  assert.ok(msgs("RECORD [p = a: 1]").includes("variable p set but never used"));
  assert.deepEqual(msgs("LIST [xs = 1, 2]\nPRINT [len(xs)]"),[]);
  // FN, parameter, loop variable bindings warn when unused.
  assert.ok(msgs("FN [f a]\nRETURN [a]\nEND")
    .includes("function f defined but never used"));
  assert.ok(msgs("FN [f a b]\nRETURN [a]\nEND\nPRINT [f(1, 2)]")
    .includes("parameter b never used"));
  assert.ok(msgs("LOOP [i from 1 to 3]\nPRINT [1]\nEND")
    .includes("loop variable i never used"));
  assert.deepEqual(msgs("LOOP [i from 1 to 3]\nPRINT [i]\nEND"),[]);
  // Prose mention is not a use.
  const goalProse="ASL [creator: x]\nGOAL [x]\nHOLD [delete]\n"+
    "SHK @S [u]\nSET [x = 1]\nPRINT [2]"+T;
  assert.ok(lintProgram(goalProse).map(w=>w.message)
    .includes("variable x set but never used"));
  // A parameter shadows the outer SET instead of using it.
  assert.ok(msgs("SET [x = 1]\nFN [f x]\nRETURN [x]\nEND\nPRINT [f(2)]")
    .includes("variable x set but never used"));
  // Deferred FN-body read of a later global is a real use.
  assert.deepEqual(
    msgs("FN [f]\nRETURN [x]\nEND\nSET [x = 1]\nPRINT [f()]"),[]);
  // MODULE functions are exported: no unused warning (params still lint).
  assert.ok(!msgs("MODULE [m]\nFN [f a]\nRETURN [a]\nEND\nEND")
    .some(m=>/function f/.test(m)));
  // Warnings carry the definition line.
  const w=lintProgram(prog("SET [x = 1]"));
  assert.equal(w.find(x=>/never used/.test(x.message)).line,5);
});

test("C7 diagnostics carry structured line and range",()=>{
  const err=diagnostics("ASL [creator: x]\nGOAL [y]\nFOO [z]\nREPORT [ledger, proof]");
  assert.equal(err[0].severity,"error");
  assert.equal(err[0].line,3);
  assert.deepEqual(err[0].range,
    {startLine:3,startColumn:1,endLine:3,endColumn:8});
  const warn=diagnostics(prog("SET [x = 1]"));
  const unused=warn.find(d=>/never used/.test(d.message));
  assert.equal(unused.line,5);
  assert.equal(unused.range.startLine,5);
  const noDoubt=diagnostics(
    "ASL [creator: x]\nGOAL [y]\nHOLD [delete]\nPRINT [1]"+T);
  assert.ok(noDoubt.every(d=>d.line!==null&&d.range!==null),
    JSON.stringify(noDoubt));
});

test("C8 binary decoder fails closed on corrupt operator/depth/length",()=>{
  const bin=encodeBinary(prog("PRINT [1]"));
  assert.equal(decodeBinary(bin),format(parse(prog("PRINT [1]"))));
  // First line header: magic(4)+version(1)+count(2), head(2), op, depth.
  for(const off of [9,10]){
    const m=Buffer.from(bin);m[off]=99;
    assert.throws(()=>decodeBinary(m),/unknown (operator|depth) byte 99/);
  }
  assert.throws(()=>decodeBinary(bin.subarray(0,bin.length-2)),
    /truncated/);
  assert.throws(()=>decodeBinary(Buffer.from("JERU")),/truncated/);
  assert.throws(()=>decodeBinary(null),
    e=>e instanceof TypeError&&/Buffer or Uint8Array/.test(e.message));
  // Frame-length lie: inflate first frame length past the buffer.
  const lie=Buffer.from(bin);lie.writeUInt16BE(60000,11);
  assert.throws(()=>decodeBinary(lie),/truncated/);
  // Oversize frame encode is a clean Error, not a raw RangeError.
  assert.throws(
    ()=>encodeBinary(prog(`PRINT [${"1+".repeat(40000)}1]`)),
    e=>!(e instanceof RangeError)&&/frame too long/.test(e.message));
});

test("C9 REPL submits only on a real REPORT head line",async()=>{
  const repl=createRepl();
  for(const line of ["ASL [creator: x]","GOAL [y]","HOLD [delete]",
                     "REPORTX [ledger, proof]","REPORTING [x]","PRINT [1]"])
    assert.equal((await repl.feed(line)).waiting,true,line);
  // The accumulated program (with its invalid lines) is what runs —
  // the buffer was not discarded by the REPORT-prefixed lines.
  const r=await repl.feed("REPORT [ledger, proof]");
  assert.equal(r.status,"REPAIR");
  assert.match(r.reason,/REPORTX/);
  const repl2=createRepl();
  for(const line of prog("PRINT [1]").split("\n").slice(0,-1))
    assert.equal((await repl2.feed(line)).waiting,true);
  const done=await repl2.feed("  REPORT [ledger, proof]");
  assert.equal(done.status,"DONE");
  assert.deepEqual(done.output,[1]);
});

test("C10 shipped objects-imports example runs via CLI",()=>{
  const r=cli(["--run","examples/objects-imports.jerusalem"]);
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.match(r.stdout,/STATUS: DONE/);
  assert.match(r.stdout,/PRINT: 42/);
  const flagged=cli(["--run","examples/objects-imports.jerusalem",
    "--import-dir","examples/lib"]);
  assert.equal(flagged.status,0,flagged.stdout+flagged.stderr);
  assert.equal(cli(["--run","examples/objects-imports.jerusalem",
    "--bogus","x"]).status,2);
});

test("C11 every ADVANCED_TUTORIAL example program validates",()=>{
  const doc=fs.readFileSync("ADVANCED_TUTORIAL.md","utf8");
  const blocks=[...doc.matchAll(/```text\n([\s\S]*?)```/g)].map(m=>m[1]);
  assert.ok(blocks.length>=2);
  for(const b of blocks)
    assert.equal(validate(b).verdict,"PASS",b);
});

test("C12 std geometry uses pi, not 3",async()=>{
  const run=async body=>{
    const r=await createRuntime({tools:demoTools}).run(prog(body));
    assert.equal(r.status,"DONE",r.reason);return r.output[0];};
  assert.ok(Math.abs(await run("IMPORT [angle]\nPRINT [angle.radian(180)]")
    -Math.PI)<1e-12);
  assert.ok(Math.abs(await run("IMPORT [circle]\nPRINT [circle.circumference(10)]")
    -20*Math.PI)<1e-9);
  assert.ok(Math.abs(await run("IMPORT [area]\nPRINT [area.circle(10)]")
    -100*Math.PI)<1e-9);
});

test("C13 install.sh works from any cwd, copies no .git, prints a runnable command",()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-home-"));
  const elsewhere=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-cwd-"));
  const out=execFileSync("sh",[path.resolve("install.sh")],
    {cwd:elsewhere,env:{...process.env,HOME:home},encoding:"utf8"});
  const dest=path.join(home,".jerusalem");
  assert.ok(fs.existsSync(path.join(dest,"src/cli.mjs")));
  assert.ok(!fs.existsSync(path.join(dest,".git")),".git copied into install");
  assert.ok(out.includes(path.join(dest,"examples/program.jerusalem")),out);
  const r=spawnSync(process.execPath,
    [path.join(dest,"src/cli.mjs"),"--run",
     path.join(dest,"examples/program.jerusalem")],
    {cwd:elsewhere,encoding:"utf8"});
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.match(r.stdout,/STATUS: DONE/);
});

test("C14 package exports expose browser, src subpaths, package.json",async()=>{
  const browser=await import("jerusalem-language/browser/index.mjs");
  assert.equal(typeof browser.runJerusalem,"function");
  const browserBare=await import("jerusalem-language/browser");
  assert.equal(typeof browserBare.runJerusalem,"function");
  const tools=await import("jerusalem-language/src/tools.mjs");
  assert.equal(typeof tools.formatProgram,"function");
  const pkg=await import("jerusalem-language/package.json",
    {with:{type:"json"}});
  assert.equal(pkg.default.name,"jerusalem-language");
});
