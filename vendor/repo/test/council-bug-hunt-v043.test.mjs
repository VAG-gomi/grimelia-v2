import test from "node:test";import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {spawnSync} from "node:child_process";
import {createRuntime,runFast,runWithSelfhost,createHttpHost,renderUi,
  createAccountStore,completions,connectMcpServer,demoTools,
  PACKAGE_NAME,PACKAGE_VERSION} from "../src/index.mjs";
import {runJerusalem} from "../browser/index.mjs";

// Council bug hunt v0.43: 10 findings, adversarial Muse investigator.
// Each test names the defect class, not only the exposing input.
const wrap=body=>`ASL [creator: council]\nGOAL [regression]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
async function outcomes(body){
  const program=wrap(body);
  const interp=await createRuntime({}).run(program);
  const attempt=fn=>{try{return{status:"DONE",output:fn()};}catch(e){return{status:"FAIL",output:[]};}};
  let self;try{self={status:"DONE",output:await runWithSelfhost(program)};}
  catch{self={status:"FAIL",output:[]};}
  return{interp:{status:interp.status,output:interp.output},
    fast:attempt(()=>runFast(program).output),self,
    browser:attempt(()=>runJerusalem(program))};
}
function assertParity(o,status,output){
  for(const[name,r]of Object.entries(o)){
    assert.equal(r.status,status,`${name} status`);
    if(status==="DONE")assert.deepEqual(r.output,output,`${name} output`);}
}

test("1 len/sum/get are list-only on every backend (tlen is string length)",async()=>{
  assertParity(await outcomes(`PRINT [len("abc")]`),"FAIL");
  assertParity(await outcomes(`PRINT [sum("abc")]`),"FAIL");
  assertParity(await outcomes(`PRINT [get("abc", 0)]`),"FAIL");
  assertParity(await outcomes(
    `LIST [xs = 1, 2]\nPRINT [len(xs) + tlen("abc")]`),"DONE",[5]);
});

test("2 nested FN captures defining env lexically, recursion-safe",async()=>{
  assertParity(await outcomes(
    `FN [outer]\nSET [x = 10]\nFN [inner]\nRETURN [x]\nEND\nRETURN [inner()]\nEND\nPRINT [outer()]`),
    "DONE",[10]);
  // Recursive outer must not overwrite the inner closure an earlier
  // outer frame still needs.
  assertParity(await outcomes(
    `FN [outer n]\nSET [x = n]\nFN [inner]\nRETURN [x]\nEND\nWHEN [n > 0]\nPRINT [outer(n - 1)]\nEND\nRETURN [inner()]\nEND\nPRINT [outer(2)]`),
    "DONE",[0,1,2]);
  // Inner SET shadows; captured/global values unchanged.
  assertParity(await outcomes(
    `SET [x = 1]\nFN [outer]\nSET [x = 10]\nFN [inner]\nSET [x = 99]\nRETURN [x]\nEND\nPRINT [inner()]\nRETURN [x]\nEND\nPRINT [outer()]\nPRINT [x]`),
    "DONE",[99,10,1]);
});

test("3 no-space assignment compiles on every backend incl. selfhost",async()=>{
  assertParity(await outcomes(`LIST [xs=3,1]\nPRINT [sum(xs)]`),"DONE",[4]);
  assertParity(await outcomes(`SET [x=10]\nPRINT [x+1]`),"DONE",[11]);
  assertParity(await outcomes(
    `RECORD [r=a: 5]\nPRINT [getf(r, "a")]`),"DONE",[5]);
  assertParity(await outcomes(`LIST [xs=]\nPRINT [len(xs)]`),"DONE",[0]);
});

test("4 HTTP host method allowlist: default GET/POST, opt-in explicit",async()=>{
  const prog=wrap(`PRINT [42]`);
  const host=createHttpHost({routes:{"/answer":prog}});
  const port=await host.listen();
  try{
    for(const m of["GET","POST"]){
      const r=await fetch(`http://127.0.0.1:${port}/answer`,{method:m});
      assert.equal(r.status,200,m);await r.text();}
    for(const m of["PUT","DELETE","PATCH"]){
      const r=await fetch(`http://127.0.0.1:${port}/answer`,{method:m});
      assert.equal(r.status,405,m);
      assert.match(r.headers.get("allow")||"",/GET/);await r.text();}
  }finally{await host.close();}
  const del=createHttpHost({routes:{"/answer":prog},methods:["DELETE"]});
  const dport=await del.listen();
  try{
    const r=await fetch(`http://127.0.0.1:${dport}/answer`,{method:"DELETE"});
    assert.equal(r.status,200);await r.text();
    const g=await fetch(`http://127.0.0.1:${dport}/answer`);
    assert.equal(g.status,405);await g.text();
  }finally{await del.close();}
  assert.throws(()=>createHttpHost({routes:{},methods:[]}),/methods/);
});

test("5 renderUi dangerous tags/URLs never pass through",()=>{
  assert.equal(renderUi({tag:"script",text:"alert(1)"}),"<div>alert(1)</div>");
  assert.equal(renderUi({tag:"iframe",attrs:{srcdoc:"<script>x</script>"},text:""}),
    "<div></div>");
  assert.equal(renderUi({tag:"a",attrs:{href:"javascript:alert(1)"},text:"x"}),
    "<a>x</a>");
  assert.equal(renderUi({tag:"a",attrs:{href:" \tJaVaScRiPt:alert(1)"},text:"x"}),
    "<a>x</a>");
  assert.equal(renderUi({tag:"img",attrs:{src:"data:text/html,<script>x</script>"}}),
    "<img></img>");
  assert.equal(renderUi({tag:"div",attrs:{style:"x;behavior:url(evil)"},text:"hi"}),
    "<div>hi</div>");
  // Safe URLs and tags still render.
  assert.equal(renderUi({tag:"a",attrs:{href:"https://example.com"},text:"x"}),
    '<a href="https://example.com">x</a>');
  assert.equal(renderUi({tag:"a",attrs:{href:"/local"},text:"x"}),
    '<a href="/local">x</a>');
  assert.match(renderUi({tag:"img",attrs:{src:"data:image/png;base64,AAAA"}}),
    /data:image\/png/);
});

test("6 CLI usage/file errors are clean lines, exit 2, no stack trace",()=>{
  const cli=new URL("../src/cli.mjs",import.meta.url).pathname;
  for(const args of[["--unknown"],["--format","examples/first-user.jerusalem"],
      ["missing-file-xyz.jerusalem"],["--run"],["--run","a","b"]]){
    const r=spawnSync(process.execPath,[cli,...args],{encoding:"utf8"});
    assert.equal(r.status,2,args.join(" "));
    assert.match(r.stderr,/^error: /m,args.join(" "));
    assert.doesNotMatch(r.stderr,/node:fs|at .*cli\.mjs|ENOENT: no such/);}
  const ok=spawnSync(process.execPath,[cli,"--help"],{encoding:"utf8"});
  assert.equal(ok.status,0);assert.match(ok.stdout,/jerusalem \[--run\]/);
});

test("7 account usernames case-insensitive, no case duplicates",()=>{
  const store=createAccountStore({secret:"s3cret"});
  const reg=store.register("Alice","password123");
  assert.equal(reg.subject,"alice");
  assert.throws(()=>store.register("alice","password123"),/taken/);
  assert.throws(()=>store.register("ALICE","password123"),/taken/);
  const login=store.login("ALICE","password123");
  assert.equal(login.subject,"alice");
  assert.equal(store.verifyAccess(login.accessToken).sub,"alice");
  assert.equal(store.sessionCount("Alice")>=2,true);
  assert.equal(store.revokeAll("aLiCe")>=2,true);
  assert.equal(store.verifyAccess(login.accessToken),null);
  // Legacy file with case duplicates migrates, first record wins.
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-case-"));
  const file=path.join(dir,"accounts.json");
  const seed=createAccountStore({secret:"s3cret",file});
  seed.register("Bob","password123");
  const data=JSON.parse(fs.readFileSync(file,"utf8"));
  data.users.BOB=data.users.bob; // simulate pre-fix duplicate
  fs.writeFileSync(file,JSON.stringify(data));
  const reopened=createAccountStore({secret:"s3cret",file});
  assert.equal(reopened.login("bOb","password123").subject,"bob");
  assert.throws(()=>reopened.register("BOB","password123"),/taken/);
});

test("8 MCP identity is Jerusalem package name/version, not stale GRIM",async()=>{
  assert.equal(PACKAGE_NAME,"jerusalem-language");
  assert.match(PACKAGE_VERSION,/^\d+\.\d+\.\d+$/);
  const serverPath=new URL("../src/mcp-server.mjs",import.meta.url).pathname;
  const client=await connectMcpServer(process.execPath,[serverPath]);
  try{
    assert.deepEqual(client.init.serverInfo,
      {name:PACKAGE_NAME,version:PACKAGE_VERSION});
    const tools=await client.listTools();
    assert.ok(tools.every(t=>!/GRIM/.test(t.description)));
  }finally{client.close();}
});

test("9 restore validates snapshot atomically, bad types never corrupt",async()=>{
  const rt=createRuntime({tools:demoTools});
  rt.restore({memory:{k:"v"},links:{a:["b"]}});
  for(const bad of[null,"garbage",42,[],{memory:"garbage"},
      {memory:{k:{nested:1}}},{memory:{k:undefined}},{links:"garbage"},
      {links:{a:"b"}},{links:{a:[1]}}])
    assert.throws(()=>rt.restore(bad),/restore:/,JSON.stringify(bad));
  // Failed restores left prior state untouched.
  assert.deepEqual(rt.snapshot(),{memory:{k:"v"},links:{a:["b"]}});
  const r=await rt.run(wrap(`ACT [echo: x]\nVERIFY [contains: x]`));
  assert.equal(r.memory.k,"v");
  assert.throws(()=>createRuntime({memory:"garbage"}),/createRuntime: memory/);
});

test("10 completions rejects non-string prefix with clear TypeError",()=>{
  for(const bad of[null,42,{},[]])
    assert.throws(()=>completions(bad),
      e=>e instanceof TypeError&&/prefix must be a string/.test(e.message));
  assert.deepEqual(completions("VE"),["VERIFY"]);
  assert.ok(completions().includes("PRINT"));
});
