// Hunt3 HOST (finder-b B1-B15) regression tests. Each test names the
// defect; known-good controls are asserted beside the fix so a fix
// that breaks normal use fails here too.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {spawn} from "node:child_process";
import {fileTools} from "../src/runtime.mjs";
import {createHttpHost,createAccountStore,createFileDb,renderUi,
  trainLinear,trainLogistic,trainClassifier} from "../src/host.mjs";
import {publishPackage,installPackage,verifyPackageManifest}
  from "../src/pkg.mjs";
import {createIdentity} from "../src/proof.mjs";
import {createShopApp} from "../src/app.mjs";
import {trainDecisionTree,evaluateClassifier} from "../src/ml.mjs";

const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),"jer-hunt3b-"));
const prog="ASL [creator: t]\nGOAL [g]\nPRINT [42]\n"+
  "VERIFY [true]\nREPORT [ledger, proof]";
const SRC="MODULE [m]\nFN [f]\nRETURN [1]\nEND\nEND";
async function withHost(opts,fn){
  const h=createHttpHost(opts);const p=await h.listen();
  try{return await fn(p);}finally{await h.close();}
}

test("B1 fileTools sibling-prefix and symlink escape blocked",()=>{
  const dir=tmp();
  fs.mkdirSync(path.join(dir,"foo"));fs.mkdirSync(path.join(dir,"foo2"));
  fs.writeFileSync(path.join(dir,"foo2","secret.txt"),"SIBLING-SECRET");
  fs.writeFileSync(path.join(dir,"foo","ok.txt"),"inside");
  const tools=fileTools(path.join(dir,"foo"));
  assert.equal(tools.readfile(["ok.txt"]),"inside"); // control
  assert.throws(()=>tools.readfile(["../foo2/secret.txt"]),/escapes/);
  assert.throws(()=>tools.writefile(["../foo2/pwned.txt","x"]),/escapes/);
  assert.equal(fs.existsSync(path.join(dir,"foo2","pwned.txt")),false);
  fs.symlinkSync(path.join(dir,"foo2"),path.join(dir,"foo","link"));
  assert.throws(()=>tools.readfile(["link/secret.txt"]),/escapes/);
  assert.throws(()=>tools.writefile(["link/pwned.txt","x"]),/escapes/);
  // Symlink as the final component (incl. broken/outside target).
  fs.symlinkSync(path.join(dir,"foo2","secret.txt"),
    path.join(dir,"foo","slink.txt"));
  assert.throws(()=>tools.readfile(["slink.txt"]),/escapes/);
  assert.throws(()=>tools.writefile(["slink.txt","x"]),/escapes/);
  assert.equal(fs.readFileSync(path.join(dir,"foo2","secret.txt"),"utf8"),
    "SIBLING-SECRET");
  // Normal write still works.
  tools.writefile(["note.txt","hello"]);
  assert.equal(tools.readfile(["note.txt"]),"hello");
});

test("B2 renderUi rel opener stripped, _blank gains protection",()=>{
  const a=renderUi({tag:"a",attrs:{href:"https://example.com",
    target:"_blank",rel:"opener"},text:"x"});
  assert.ok(!/\bopener\b(?!-)/.test(a.replace("noopener","")),a);
  assert.match(a,/rel="noopener noreferrer"/);
  const b=renderUi({tag:"a",attrs:{href:"https://example.com",
    target:"_blank",rel:"opener noreferrer nofollow"},text:"x"});
  assert.match(b,/rel="noreferrer nofollow noopener"/);
  // Control: supplied noopener preserved, no-rel gains protection,
  // rel without target keeps safe tokens only.
  assert.match(renderUi({tag:"a",attrs:{href:"/l",target:"_blank",
    rel:"noopener"},text:"x"}),/rel="noopener noreferrer"/);
  assert.match(renderUi({tag:"a",attrs:{href:"/l",target:"_blank"},
    text:"x"}),/rel="noopener noreferrer"/);
  assert.equal(renderUi({tag:"a",attrs:{href:"/l",rel:"opener"},
    text:"x"}),'<a href="/l">x</a>');
  // Duplicate attribute names (case variants) cannot smuggle rel.
  const dup=renderUi({tag:"a",attrs:{href:"/l",target:"_blank",
    rel:"noopener",REL:"opener"},text:"x"});
  assert.equal((dup.match(/rel=/g)||[]).length,1,dup);
});

test("B3 renderUi text-only recursion obeys depth/node caps",()=>{
  let deep={tag:"span",text:"x"};
  for(let i=0;i<5000;i++)deep={tag:"span",children:[deep]};
  assert.throws(()=>renderUi({tag:"textarea",children:[deep]}),
    /nesting too deep/);
  const cyc={tag:"span",text:"x"};cyc.children=[cyc];
  assert.throws(()=>renderUi({tag:"option",children:[cyc]}),
    /nesting too deep/);
  assert.throws(()=>renderUi(deep),/nesting too deep/); // control
  // Wide text subtree charged to the node budget.
  const wide={tag:"textarea",
    children:Array.from({length:100001},()=>({tag:"span",text:"x"}))};
  assert.throws(()=>renderUi(wide),/too many nodes/);
  // Control: ordinary textarea/option text still renders in order.
  assert.equal(renderUi({tag:"textarea",children:[
    {tag:"span",text:"a"},{tag:"span",children:["b","c"]}]}),
    "<textarea>abc</textarea>");
  assert.equal(renderUi({tag:"option",text:"hi"}),"<option>hi</option>");
});

test("B4 async route functions awaited, non-string rejected",async()=>{
  await withHost({routes:{"/sync":()=>prog,"/async":async()=>prog,
    "/bad":async()=>42}},async port=>{
    for(const p of["/sync","/async"]){
      const r=await fetch(`http://127.0.0.1:${port}${p}`);
      assert.equal(r.status,200,p);
      assert.deepEqual((await r.json()).output,[42]);
    }
    const bad=await fetch(`http://127.0.0.1:${port}/bad`);
    assert.equal(bad.status,500);
    assert.match((await bad.json()).error,/must return a program string/);
  });
});

test("B5 empty authSecret/authToken fail closed at construction",async()=>{
  assert.throws(()=>createHttpHost({routes:{},authSecret:""}),/authSecret/);
  assert.throws(()=>createHttpHost({routes:{},authToken:""}),/authToken/);
  assert.throws(()=>createHttpHost({routes:{},authSecret:123}),/authSecret/);
  // Controls: omitted = no auth; real secret = 401 without header.
  await withHost({routes:{"/x":prog}},async port=>{
    assert.equal((await fetch(`http://127.0.0.1:${port}/x`)).status,200);
  });
  await withHost({routes:{"/x":prog},authSecret:"s"},async port=>{
    assert.equal((await fetch(`http://127.0.0.1:${port}/x`)).status,401);
  });
});

test("B6 listen() port conflict rejects instead of crashing",async()=>{
  const h1=createHttpHost({routes:{}});const port=await h1.listen(0);
  try{
    const h2=createHttpHost({routes:{}});
    await assert.rejects(()=>h2.listen(port),
      e=>e.code==="EADDRINUSE");
  }finally{await h1.close();}
});

test("B7 account TTLs validated at construction",()=>{
  for(const bad of[Infinity,-Infinity,NaN,0,-5,"900",null])
    assert.throws(()=>createAccountStore({secret:"s",
      accessTtlSeconds:bad}),/accessTtlSeconds/,String(bad));
  for(const bad of[Infinity,NaN,0,-1])
    assert.throws(()=>createAccountStore({secret:"s",
      refreshTtlSeconds:bad}),/refreshTtlSeconds/,String(bad));
  // Control: normal store registers, verifies, counts.
  const store=createAccountStore({secret:"s"});
  const r=store.register("alice","password1");
  assert.ok(store.verifyAccess(r.accessToken));
  assert.equal(store.sessionCount(),1);
});

test("B8 publishPackage refuses mismatched identity, writes nothing",()=>{
  const dir=tmp(),reg=path.join(dir,"reg");
  const A=createIdentity(),B=createIdentity();
  assert.throws(()=>publishPackage({name:"alpha",version:"1.0.0",
    source:SRC,registryDir:reg,
    identity:{publicKey:A.publicKey,privateKey:B.privateKey}}),
    /does not match publicKey/);
  assert.equal(fs.existsSync(path.join(reg,"alpha")),false);
  // Control: matching identity publishes and installs.
  const m=publishPackage({name:"alpha",version:"1.0.0",source:SRC,
    registryDir:reg,identity:A});
  assert.equal(verifyPackageManifest(m,SRC),true);
  assert.equal(installPackage({name:"alpha",version:"1.0.0",
    registryDir:reg,installDir:path.join(dir,"inst")}).installed,true);
});

test("B9 installPackage diamond result is linear, shared stubbed",()=>{
  const dir=tmp(),reg=path.join(dir,"reg"),id=createIdentity(),N=14;
  for(let i=N;i>=0;i--){
    const deps=i<N?{[`p${i+1}`]:"^1.0.0",[`q${i+1}`]:"^1.0.0"}:{};
    for(const n of[`p${i}`,`q${i}`])
      publishPackage({name:n,version:"1.0.0",source:SRC,
        registryDir:reg,identity:id,dependencies:deps});
  }
  const res=installPackage({name:"p0",version:"1.0.0",registryDir:reg,
    installDir:path.join(dir,"inst")});
  const count=o=>1+o.dependencies.reduce((a,d)=>a+count(d),0);
  // 29 reachable packages, edges linear: nodes well under the old
  // 32767, JSON kilobytes not megabytes.
  assert.ok(count(res)<=2*(2*N+1),`nodes=${count(res)}`);
  assert.ok(JSON.stringify(res).length<20000);
  assert.equal(fs.readdirSync(path.join(dir,"inst")).length,58);
  // Control: a plain dependency still expands fully.
  const reg2=path.join(dir,"reg2");
  publishPackage({name:"base",version:"1.0.0",source:SRC,
    registryDir:reg2,identity:id});
  publishPackage({name:"top",version:"1.0.0",source:SRC,
    registryDir:reg2,identity:id,dependencies:{base:"^1.0.0"}});
  const got=installPackage({name:"top",version:"1.0.0",registryDir:reg2,
    installDir:path.join(dir,"inst2")});
  assert.equal(got.dependencies.length,1);
  assert.equal(got.dependencies[0].name,"base");
  assert.equal(got.dependencies[0].shared,undefined);
});

test("B10 manifest signature canonical, extra fields rejected",()=>{
  const dir=tmp(),reg=path.join(dir,"reg"),id=createIdentity();
  const m=publishPackage({name:"gamma",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id,
    dependencies:{bbb:"^1.0.0",aaa:"^1.0.0"}});
  assert.equal(verifyPackageManifest(m,SRC),true); // control
  // JSON-equal manifest, dependency keys reordered: still verifies.
  assert.equal(verifyPackageManifest(
    {...m,dependencies:{aaa:"^1.0.0",bbb:"^1.0.0"}},SRC),true);
  assert.equal(verifyPackageManifest(
    {...m,dependencies:{bbb:"^1.0.0",aaa:"^1.0.0"}},SRC),true);
  // Unsigned extra fields are rejected, not silently trusted.
  assert.equal(verifyPackageManifest(
    {...m,scripts:{postinstall:"evil"}},SRC),false);
});

test("B11 shop alien training labels rejected, never silent approve",()=>{
  const dir=tmp();
  const X=[[10,1,0],[20,1,0],[500,1,0],[900,1,0]];
  assert.throws(()=>createShopApp({secret:"s",
    dbFile:path.join(dir,"a.json"),
    training:{X,y:["ok","ok","fraud","fraud"]}}),/approve\/review/);
  assert.throws(()=>createShopApp({secret:"s",
    dbFile:path.join(dir,"b.json"),
    training:{X,y:["approve","approve","approve","approve"]}}),
    /approve\/review/);
  // Control: default training still scores.
  const shop=createShopApp({secret:"s",dbFile:path.join(dir,"c.json")});
  assert.ok(["approve","review"].includes(shop.predictRisk([50,1,8]).label));
});

test("B12 ml label keys never collide with literal typed labels",()=>{
  const tree=trainDecisionTree([[0],[1],[2],[3]],
    [1,"1","number:1","number:1"],{maxDepth:0});
  const p=tree.predictProba([0]);
  assert.equal(Object.keys(p).length,3,JSON.stringify(p));
  assert.ok(Math.abs(Object.values(p).reduce((a,b)=>a+b,0)-1)<1e-9);
  const ev=evaluateClassifier([1,"1","number:1"],[1,"1","number:1"]);
  assert.equal(Object.keys(ev.perClass).length,3);
  assert.equal(ev.macroF1,1);
  // Controls: round-2 typed keys and plain keys unchanged.
  assert.deepEqual(trainDecisionTree([[0],[1],[0],[1]],[1,"1",1,"1"])
    .predictProba([0]),{"number:1":1,"string:1":0});
  assert.equal(trainDecisionTree([[0],[1]],["low","high"])
    .predictProba([1]).high,1);
});

test("B13 host ML helpers validate labels, rows, overflow",()=>{
  const clf=trainClassifier([[0],[0.1],[10],[10.1]],
    [1,"1","01","1e1"]);
  assert.deepEqual(clf.classes,[1,"1","01","1e1"]);
  assert.equal(clf.accuracy,1);
  assert.equal(clf.predict([0]),1);
  assert.equal(clf.predict([10]),"01");
  assert.throws(()=>clf.predict([]),/finite numeric features/);
  assert.throws(()=>clf.predict([0,999]),/finite numeric features/);
  assert.throws(()=>clf.predict([NaN]),/finite numeric features/);
  assert.throws(()=>trainClassifier([[0],[1]],[null,"x"]),/labels/);
  const log=trainLogistic([[0],[1]],[0,1],{epochs:10});
  assert.throws(()=>log.predictProba([]),/finite numeric features/);
  assert.throws(()=>log.predictProba([1,999]),/finite numeric features/);
  assert.throws(()=>log.predict([Infinity]),/finite numeric features/);
  assert.ok(log.predictProba(1)>0.5); // scalar control (d=1)
  const lin=trainLinear([1e308,1.5e308],[1,2]);
  assert.ok(Number.isFinite(lin.w)&&Number.isFinite(lin.b)&&
    Number.isFinite(lin.mse),JSON.stringify(lin));
  assert.ok(Math.abs(lin.predict(1e308)-1)<1e-6);
  assert.throws(()=>lin.predict(NaN),/finite/);
  // Controls: ordinary models unchanged.
  const m=trainLinear([1,2,3,4],[3,5,7,9]);
  assert.equal(m.w,2);assert.equal(m.b,1);assert.equal(m.mse,0);
  assert.equal(trainClassifier([[0],[9]],["low","high"]).predict([9]),
    "high");
  const flat=trainLinear([1,2,3],[5,5,5]); // constant y: sy=0 path
  assert.deepEqual([flat.w,flat.b,flat.mse,flat.predict(10)],[0,5,0,5]);
});

test("B14 FileDb rejects non-JSON values loudly",()=>{
  const dir=tmp(),db=createFileDb(path.join(dir,"db.json"));
  for(const bad of[{a:NaN},{a:Infinity},{a:-Infinity},{a:undefined},
      {a:()=>1},{a:10n},{a:new Date(0)},{a:[1,undefined]},
      {a:{b:NaN}}])
    assert.throws(()=>db.insert("t",bad),/non-JSON/);
  const cyc={};cyc.self=cyc;
  assert.throws(()=>db.insert("t",cyc),/non-JSON/);
  assert.equal(db.count("t"),0); // nothing silently stored
  db.insert("t",{a:1,b:null,c:[1,"x",true],d:{e:2}});
  assert.deepEqual(db.find("t"),[{a:1,b:null,c:[1,"x",true],d:{e:2}}]);
  assert.throws(()=>db.update("t",{a:1},{f:NaN}),/non-JSON/);
  assert.throws(()=>db.update("t",{a:999},{f:undefined}),/non-JSON/);
  assert.deepEqual(db.find("t"),[{a:1,b:null,c:[1,"x",true],d:{e:2}}]);
  assert.equal(db.update("t",{a:1},{f:3}),1); // control
  assert.equal(db.find("t")[0].f,3);
});

test("B15 MCP server bounds unterminated line, framing resumes",async()=>{
  const srv=spawn(process.execPath,
    [new URL("../src/mcp-server.mjs",import.meta.url).pathname],
    {stdio:["pipe","pipe","pipe"]});
  let out="";srv.stdout.on("data",c=>out+=c);
  srv.stdin.on("error",()=>{});
  const waitFor=async(needle,ms=5000)=>{
    const t0=Date.now();
    while(!out.includes(needle)){
      if(Date.now()-t0>ms)throw new Error(
        `timeout waiting ${needle}; got ${out.slice(-200)}`);
      await new Promise(r=>setTimeout(r,25));
    }};
  try{
    // Control: normal request answered.
    srv.stdin.write(JSON.stringify({jsonrpc:"2.0",id:1,
      method:"initialize",params:{}})+"\n");
    await waitFor('"id":1');
    // Oversized unterminated line: error before any newline.
    srv.stdin.write("x".repeat(9*1024*1024));
    await waitFor("message too large");
    // Terminate the oversized line; normal framing resumes.
    srv.stdin.write("\n"+JSON.stringify({jsonrpc:"2.0",id:2,
      method:"ping",params:{}})+"\n");
    await waitFor('"id":2');
  }finally{srv.kill();}
});
