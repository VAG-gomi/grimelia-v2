import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {spawnSync} from "node:child_process";
import {createHttpHost,createAccountStore,createFileDb,renderUi,
  publishPackage,installPackage,createIdentity,createRegistryServer,
  fetchPackage,mcpToolsAsRuntime,connectMcpServer,signProof,
  verifySignedProof} from "../src/index.mjs";
import {satisfies} from "../src/pkg.mjs";

const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),"jer-hunt2-"));
const prog="ASL [creator: b]\nGOAL [x]\nHOLD [delete, spend, send]\n"+
  "PRINT [42]\nREPORT [ledger, proof]";
const SRC="MODULE [m]\nFN [x n]\nRETURN [n]\nEND\nEND\n";
async function withHost(opts,fn){
  const h=createHttpHost(opts);const p=await h.listen();
  try{return await fn(p);}finally{await h.close();}
}
async function serve(dir){
  const s=createRegistryServer(dir);
  await new Promise(r=>s.listen(0,"127.0.0.1",r));
  return {s,url:`http://127.0.0.1:${s.address().port}`,
    close:async()=>{s.closeAllConnections?.();
      await new Promise(r=>s.close(r));}};
}

// --- group 2: package trust root ---
test("2 publish overwrite same version different key refused",()=>{
  const dir=tmp(),reg=path.join(dir,"reg"),id=createIdentity(),
    attacker=createIdentity();
  publishPackage({name:"lib",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id});
  assert.throws(()=>publishPackage({name:"lib",version:"1.0.0",
    source:SRC.replace("RETURN [n]","RETURN [n + 100]"),
    registryDir:reg,identity:attacker}),/different key/);
  // New version under a different key is also refused (continuity pin)…
  assert.throws(()=>publishPackage({name:"lib",version:"1.0.1",
    source:SRC,registryDir:reg,identity:attacker}),/pinned key/);
  // …unless the new key is explicitly trusted (rotation).
  publishPackage({name:"lib",version:"1.0.1",source:SRC,
    registryDir:reg,identity:attacker,
    trustedKeys:[attacker.publicKey]});
  // Same key republish of same version still works.
  publishPackage({name:"lib",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id});
});
test("2 install trustedKeys enforced, pin blocks attacker version",()=>{
  const dir=tmp(),reg=path.join(dir,"reg"),id=createIdentity(),
    attacker=createIdentity();
  publishPackage({name:"lib",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id});
  // Hand-plant an attacker-signed newer version beside the genuine one.
  const evilReg=path.join(dir,"evil");
  publishPackage({name:"lib",version:"1.0.1",
    source:SRC.replace("RETURN [n]","RETURN [n + 100]"),
    registryDir:evilReg,identity:attacker});
  fs.cpSync(path.join(evilReg,"lib","1.0.1"),
    path.join(reg,"lib","1.0.1"),{recursive:true});
  assert.throws(()=>installPackage({name:"lib",version:"1.0.1",
    registryDir:reg,installDir:path.join(dir,"i1")}),/pinned|ambiguous/);
  assert.throws(()=>installPackage({name:"lib",version:"1.0.0",
    registryDir:reg,installDir:path.join(dir,"i2"),
    trustedKeys:[attacker.publicKey]}),/untrusted key/);
  const ok=installPackage({name:"lib",version:"1.0.0",
    registryDir:reg,installDir:path.join(dir,"i3"),
    trustedKeys:{lib:id.publicKey}});
  assert.equal(ok.installed,true);
  // Installed sidecar pin: swapping registry key afterwards is refused.
  const reg2=path.join(dir,"reg2");
  publishPackage({name:"lib",version:"1.0.0",
    source:SRC.replace("RETURN [n]","RETURN [n + 100]"),
    registryDir:reg2,identity:attacker});
  assert.throws(()=>installPackage({name:"lib",version:"1.0.0",
    registryDir:reg2,installDir:path.join(dir,"i3")}),
    /installed pinned key/);
});
test("2 fetch self-signed overwrite of mirror refused",async()=>{
  const dir=tmp(),id=createIdentity(),attacker=createIdentity();
  const regGood=path.join(dir,"good"),regBad=path.join(dir,"bad"),
    mirror=path.join(dir,"mirror");
  publishPackage({name:"lib",version:"1.0.0",source:SRC,
    registryDir:regGood,identity:id});
  publishPackage({name:"lib",version:"1.0.0",
    source:SRC.replace("RETURN [n]","RETURN [n + 100]"),
    registryDir:regBad,identity:attacker});
  const g=await serve(regGood);
  try{await fetchPackage(g.url,"lib","1.0.0",mirror);}
  finally{await g.close();}
  const b=await serve(regBad);
  try{
    await assert.rejects(fetchPackage(b.url,"lib","1.0.0",mirror),
      /pinned key/);
    await assert.rejects(
      fetchPackage(b.url,"lib","1.0.0",path.join(dir,"m2"),
        {trustedKeys:[id.publicKey]}),/untrusted key/);
  }finally{await b.close();}
  const src=fs.readFileSync(
    path.join(mirror,"lib","1.0.0","package.jerusalem"),"utf8");
  assert.equal(src,SRC);
});

// --- group 25: proof trust root ---
test("25 verifySignedProof requires pinned key",()=>{
  const id=createIdentity(),attacker=createIdentity();
  const bundle=signProof({proof:"abc",program:prog,status:"DONE"},id);
  const forged=signProof({proof:"abc",program:prog,status:"DONE"},
    attacker);
  assert.equal(verifySignedProof(bundle),false); // unpinned
  assert.equal(verifySignedProof(forged),false);
  assert.equal(
    verifySignedProof(bundle,{publicKey:id.publicKey}),true);
  assert.equal(
    verifySignedProof(forged,{publicKey:id.publicKey}),false);
  assert.equal(verifySignedProof(bundle,
    {trustedKeys:[attacker.publicKey,id.publicKey]}),true);
  assert.equal(verifySignedProof(
    {...bundle,status:"FAIL"},{publicKey:id.publicKey}),false);
  // Legacy self-consistency only when explicitly requested.
  assert.equal(verifySignedProof(bundle,{allowEmbeddedKey:true}),true);
  assert.equal(verifySignedProof(null,{publicKey:id.publicKey}),false);
  assert.equal(verifySignedProof("x",{publicKey:id.publicKey}),false);
});

// --- group 11: symlink writes ---
test("11 account/FileDb tmp symlink not followed",()=>{
  const dir=tmp();
  const victim=path.join(dir,"victim.txt");
  fs.writeFileSync(victim,"ORIGINAL");
  const afile=path.join(dir,"acct.json");
  fs.symlinkSync(victim,afile+".tmp");
  const store=createAccountStore({secret:"s",file:afile});
  store.register("dave123","password123");
  assert.equal(fs.readFileSync(victim,"utf8"),"ORIGINAL");
  assert.equal(fs.lstatSync(afile).isSymbolicLink(),false);
  assert.equal(
    createAccountStore({secret:"s",file:afile})
      .login("dave123","password123").subject,"dave123");
  const dbVictim=path.join(dir,"dbvictim.txt");
  fs.writeFileSync(dbVictim,"ORIGINAL");
  const dbFile=path.join(dir,"db.json");
  fs.symlinkSync(dbVictim,dbFile+".tmp");
  createFileDb(dbFile).insert("t",{id:1});
  assert.equal(fs.readFileSync(dbVictim,"utf8"),"ORIGINAL");
  assert.equal(fs.lstatSync(dbFile).isSymbolicLink(),false);
  assert.equal(fs.statSync(dbFile).mode&0o777,0o600);
});
test("11 install/publish symlink targets refused, victim intact",()=>{
  const dir=tmp(),reg=path.join(dir,"reg"),id=createIdentity();
  publishPackage({name:"lib",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id});
  const victim=path.join(dir,"victim.txt");
  fs.writeFileSync(victim,"ORIGINAL");
  const inst=path.join(dir,"inst");fs.mkdirSync(inst);
  fs.symlinkSync(victim,path.join(inst,"lib.jerusalem"));
  assert.throws(()=>installPackage({name:"lib",version:"1.0.0",
    registryDir:reg,installDir:inst}),/symlink/);
  assert.equal(fs.readFileSync(victim,"utf8"),"ORIGINAL");
  const outside=path.join(dir,"outside");fs.mkdirSync(outside);
  const reg3=path.join(dir,"reg3");
  fs.mkdirSync(path.join(reg3,"evil"),{recursive:true});
  fs.symlinkSync(outside,path.join(reg3,"evil","1.0.0"));
  assert.throws(()=>publishPackage({name:"evil",version:"1.0.0",
    source:SRC,registryDir:reg3,identity:id}),/symlink/);
  assert.deepEqual(fs.readdirSync(outside),[]);
});

// --- group 12: HTTP body limit / bad JSON ---
test("12 HTTP oversized 413, bad JSON 400, non-object 400",async()=>{
  await withHost({routes:{"/answer":prog}},async p=>{
    const big=await fetch(`http://127.0.0.1:${p}/answer`,
      {method:"POST",body:JSON.stringify({x:"A".repeat(8*1024*1024)})});
    assert.equal(big.status,413);
    const bad=await fetch(`http://127.0.0.1:${p}/answer`,
      {method:"POST",body:"{bad"});
    assert.equal(bad.status,400);
    for(const body of ["null","[1]","42",'"x"']){
      const r=await fetch(`http://127.0.0.1:${p}/answer`,
        {method:"POST",body});
      assert.equal(r.status,400,body);
    }
    const ok=await fetch(`http://127.0.0.1:${p}/answer`,
      {method:"POST",body:JSON.stringify({x:1})});
    assert.equal(ok.status,200);
    // Inherited Object.prototype names are not routes.
    for(const q of ["/toString","/constructor","/__proto__",
                    "/hasOwnProperty"]){
      const r=await fetch(`http://127.0.0.1:${p}${q}`);
      assert.equal(r.status,404,q);
    }
  });
  await withHost({routes:{"/answer":prog},maxBodyBytes:16},async p=>{
    const r=await fetch(`http://127.0.0.1:${p}/answer`,
      {method:"POST",body:JSON.stringify({x:"A".repeat(100)})});
    assert.equal(r.status,413);
  });
});

// --- group 17: methods / proto usernames / dep cycle / rollback ---
test("17 methods GET-only host gains no POST auth routes",async()=>{
  await withHost({routes:{"/answer":prog},
    accounts:createAccountStore({secret:"s"}),authRoutes:true,
    methods:["GET"]},async p=>{
    const r=await fetch(`http://127.0.0.1:${p}/auth/register`,
      {method:"POST",headers:{"content-type":"application/json"},
       body:JSON.stringify({username:"erin123",
         password:"password123"})});
    assert.equal(r.status,405);
    const ok=await fetch(`http://127.0.0.1:${p}/answer`);
    assert.equal(ok.status,401); // accounts still guard routes
  });
});
test("17 proto/constructor usernames are ordinary accounts",()=>{
  const dir=tmp(),file=path.join(dir,"acct.json");
  const store=createAccountStore({secret:"s",file});
  for(const name of ["__proto__","constructor","toString","valueOf",
                     "hasOwnProperty"]){
    const r=store.register(name,"password123");
    assert.equal(r.subject,name.toLowerCase());
    assert.equal(store.login(name,"password123").subject,
      name.toLowerCase());
    assert.throws(()=>store.register(name,"password123"),/taken/);
  }
  const reopened=createAccountStore({secret:"s",file});
  assert.equal(reopened.login("__proto__","password123").subject,
    "__proto__");
  assert.equal({}.polluted,undefined);
  // Type confusion rejected, malformed persisted records dropped.
  assert.throws(()=>store.register("bob123",12345678),/8\+/);
  assert.throws(()=>store.register({toString:()=>"carol1"},
    "password123"),/bad username/);
  const bad=path.join(dir,"bad.json");
  fs.writeFileSync(bad,JSON.stringify(
    {users:{alice:null},sessions:{x:null}}));
  assert.equal(
    createAccountStore({secret:"s",file:bad}).sessionCount(),0);
});
test("17 dep cycle refused, partial install rolled back",()=>{
  const dir=tmp(),reg=path.join(dir,"reg"),id=createIdentity();
  publishPackage({name:"selfdep",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id,dependencies:{selfdep:"1.0.0"}});
  assert.throws(()=>installPackage({name:"selfdep",version:"1.0.0",
    registryDir:reg,installDir:path.join(dir,"i1")}),/cycle/);
  publishPackage({name:"aa",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id,dependencies:{bb:"1.0.0"}});
  publishPackage({name:"bb",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id,dependencies:{aa:"1.0.0"}});
  assert.throws(()=>installPackage({name:"aa",version:"1.0.0",
    registryDir:reg,installDir:path.join(dir,"i2")}),/cycle/);
  // Partial failure: good dep must not remain installed.
  publishPackage({name:"good",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id});
  publishPackage({name:"top",version:"1.0.0",source:SRC,
    registryDir:reg,identity:id,
    dependencies:{good:"1.0.0",missing:"1.0.0"}});
  const inst=path.join(dir,"i3");
  assert.throws(()=>installPackage({name:"top",version:"1.0.0",
    registryDir:reg,installDir:inst}),/no version of missing/);
  assert.equal(fs.existsSync(inst)&&fs.readdirSync(inst).length>0,
    false);
  // Malformed manifest / numeric dep range: clean errors, no TypeError.
  const reg4=path.join(dir,"reg4");
  fs.mkdirSync(path.join(reg4,"lib","1.0.0"),{recursive:true});
  fs.writeFileSync(path.join(reg4,"lib","1.0.0","manifest.json"),"null");
  fs.writeFileSync(path.join(reg4,"lib","1.0.0","package.jerusalem"),
    SRC);
  assert.throws(()=>installPackage({name:"lib",version:"1.0.0",
    registryDir:reg4,installDir:path.join(dir,"i4")}),
    /bad package manifest/);
  assert.throws(()=>publishPackage({name:"top2",version:"1.0.0",
    source:SRC,registryDir:reg,identity:id,
    dependencies:{lib:123}}),/bad dependency range/);
});

// --- group 18: FileDb / SQL ---
test("18 FileDb proto tables safe, SQL literals and NULL semantics",()=>{
  const dir=tmp(),db=createFileDb(path.join(dir,"db.json"));
  db.insert("__proto__",{id:1});
  db.insert("constructor",{id:2});
  assert.deepEqual(db.find("__proto__",{}),[{id:1}]);
  assert.deepEqual(db.query("SELECT * FROM constructor"),[{id:2}]);
  assert.equal({}.polluted,undefined);
  // String literals containing comma / AND / semicolon / escaped quote.
  db.query("INSERT INTO t (id, city) VALUES (1, 'a,b')");
  db.query("INSERT INTO t (id, city) VALUES (2, 'a;b')");
  db.query("INSERT INTO t (id, city) VALUES (3, 'it''s AND x')");
  assert.deepEqual(db.query("SELECT city FROM t WHERE id = 1"),
    [{city:"a,b"}]);
  assert.deepEqual(db.query("SELECT city FROM t WHERE id = 2"),
    [{city:"a;b"}]);
  assert.deepEqual(
    db.query("SELECT id FROM t WHERE city = 'it''s AND x'"),[{id:3}]);
  assert.throws(()=>db.query("SELECT * FROM t; DROP TABLE t"),
    /one statement/);
  // Proto columns rejected in SQL, never a fake update count.
  db.insert("v",{id:1});
  assert.throws(()=>db.query(
    "UPDATE v SET __proto__ = 'polluted' WHERE id = 1"),/identifier/);
  assert.throws(()=>db.query(
    "INSERT INTO v (id, __proto__) VALUES (2, 'x')"),/identifier/);
  assert.equal({}.polluted,undefined);
  assert.deepEqual(db.find("v",{}),[{id:1}]);
  // WHERE absent column: NULL semantics.
  db.insert("w",{id:1});
  db.insert("w",{id:2,absent:null});
  db.insert("w",{id:3,absent:5});
  assert.deepEqual(
    db.query("SELECT id FROM w WHERE absent != null"),[{id:3}]);
  assert.deepEqual(
    db.query("SELECT id FROM w WHERE absent = null"),
    [{id:1},{id:2}]);
  assert.deepEqual(
    db.query("SELECT id FROM w WHERE absent > 1"),[{id:3}]);
  // Direct update with __proto__ patch key is data, not pollution.
  db.update("v",{id:1},JSON.parse('{"__proto__":{"polluted":1}}'));
  assert.equal({}.polluted,undefined);
});

// --- group 13: renderUi ---
test("13 renderUi srcset/ping/formaction/textarea/id-name/proto-rel",()=>{
  const img=renderUi({tag:"img",attrs:{src:"/x.png",
    srcset:"data:image/svg+xml,<svg onload=alert(1)> 1x, "+
      "https://evil.example/t.png 2x"}});
  assert.ok(!img.includes("srcset")&&!img.includes("evil"),img);
  const a=renderUi({tag:"a",attrs:{href:"/local",
    ping:"/local https://evil.example/track"},text:"x"});
  assert.ok(!a.includes("ping")&&!a.includes("evil"),a);
  const input=renderUi({tag:"input",attrs:{type:"submit",
    formaction:"https://evil.example/collect",form:"hostForm",
    autofocus:"",id:"location",name:"cookie"}});
  assert.ok(!input.includes("formaction")&&!input.includes("evil")&&
    !input.includes("autofocus")&&!input.includes("location")&&
    !input.includes("cookie")&&!input.includes("hostForm"),input);
  const button=renderUi({tag:"button",attrs:{
    formaction:"https://evil.example/collect"},text:"go"});
  assert.ok(!button.includes("evil"),button);
  const misc=renderUi({tag:"div",attrs:{is:"evil-element",slot:"x",
    contenteditable:"true",accesskey:"s"},text:"y"});
  assert.equal(misc,"<div>y</div>");
  // Textarea breakout: nested markup is text, never live elements.
  const ta=renderUi({tag:"textarea",children:[
    {tag:"textarea",text:"hi"},
    {tag:"input",attrs:{autofocus:"",value:"after"}}]});
  assert.ok(!ta.includes("<input")&&!ta.includes("autofocus"),ta);
  assert.equal((ta.match(/<\/textarea>/g)||[]).length,1,ta);
  // Protocol-relative and backslash URLs dropped.
  for(const href of ["//evil.example/phish","\\\\evil.example/phish",
                     "/\\evil.example/phish","\\/evil.example/phish"])
    assert.equal(renderUi({tag:"a",attrs:{href},text:"x"}),
      "<a>x</a>",href);
  // Safe rendering still works, target=_blank gains rel protection.
  assert.equal(renderUi({tag:"a",attrs:{href:"/local",
    id:"ok",name:"field1"},text:"x"}),
    '<a href="/local" id="ok" name="field1">x</a>');
  assert.match(renderUi({tag:"a",attrs:{href:"https://example.com",
    target:"_blank"},text:"x"}),/rel="noopener noreferrer"/);
  assert.throws(()=>{
    let n={tag:"div",text:"x"};
    for(let i=0;i<5000;i++)n={tag:"div",children:[n]};
    renderUi(n);
  },/too deep/);
});

// --- group 19: semver caret 0.x ---
test("19 semver caret pins leftmost non-zero component",()=>{
  assert.equal(satisfies("0.9.9","^0.2.3"),false);
  assert.equal(satisfies("0.2.9","^0.2.3"),true);
  assert.equal(satisfies("0.2.2","^0.2.3"),false);
  assert.equal(satisfies("0.0.9","^0.0.3"),false);
  assert.equal(satisfies("0.0.3","^0.0.3"),true);
  assert.equal(satisfies("1.9.9","^1.2.3"),true);
  assert.equal(satisfies("2.0.0","^1.2.3"),false);
  assert.equal(satisfies("1.2.3","*"),true);
  assert.equal(satisfies("01.2.3","1.2.3"),false);
  assert.equal(satisfies("1.2.3",123),false);
  assert.equal(satisfies("1.2.3","^1"),true);
  assert.equal(satisfies("0.5.0","^0"),true);
  assert.equal(satisfies("1.0.0","^0"),false);
  assert.equal(satisfies("1.2.9","~1.2.3"),true);
  assert.equal(satisfies("1.3.0","~1.2.3"),false);
});

// --- groups 10+19: MCP client / schema type confusion ---
test("10/19 MCP schema coercion strict, proto args preserved",async()=>{
  let seen;
  const client={listTools:async()=>[{name:"t",inputSchema:{
      properties:JSON.parse(
        '{"__proto__":{"type":"string"},"b":{"type":"boolean"},'+
        '"n":{"type":"number"},"i":{"type":"integer"}}'),
      required:["b"]}}],
    callTool:async(name,args)=>{
      seen={keys:Object.keys(args),json:JSON.stringify(args),args};
      return {content:[{type:"text",text:"done"}]};}};
  const tools=await mcpToolsAsRuntime(client);
  await tools.t(["polluted",true]);
  assert.deepEqual(seen.keys,["__proto__","b"]);
  assert.equal(seen.args.b,true); // boolean stays boolean
  assert.equal(JSON.parse(seen.json).__proto__,"polluted");
  assert.equal({}.polluted,undefined);
  // Missing required / bad types throw before calling the server.
  await assert.rejects(tools.t(["x"]),/missing required/);
  await assert.rejects(tools.t(["x","yes"]),/must be boolean/);
  await assert.rejects(tools.t(["x",true,NaN]),/must be number/);
  await assert.rejects(tools.t(["x",true,1.5,2.5]),/must be integer/);
  await assert.rejects(tools.t(["x",true,null]),/must be number/);
  // Duplicate tools and non-array tool lists rejected.
  await assert.rejects(mcpToolsAsRuntime({
    listTools:async()=>[{name:"dup"},{name:"dup"}],
    callTool:async()=>({})}),/duplicate tool/);
  await assert.rejects(mcpToolsAsRuntime({
    listTools:async()=>"nope",callTool:async()=>({})}),
    /must be an array/);
  await assert.rejects(mcpToolsAsRuntime({
    listTools:async()=>[{name:"t",inputSchema:{
      properties:{a:{type:"frobnicate"}}}}],
    callTool:async()=>({})}),/bad type/);
  // Null tool result is a clean error, not a crash.
  const nullClient={listTools:async()=>[{name:"t",
      inputSchema:{properties:{}}}],callTool:async()=>null};
  const nullTools=await mcpToolsAsRuntime(nullClient);
  await assert.rejects(nullTools.t([]),/malformed result/);
});
function fakeServer(dir,name,code){
  const f=path.join(dir,name);fs.writeFileSync(f,code);return f;
}
test("10 MCP null line does not crash host",()=>{
  const dir=tmp();
  const srv=fakeServer(dir,"nullsrv.mjs",
    `process.stdout.write("null\\n[]\\n42\\n");setTimeout(()=>{},2000);`);
  const indexPath=new URL("../src/index.mjs",import.meta.url).pathname;
  const child=fakeServer(dir,"nullchild.mjs",
    `import {connectMcpServer} from ${JSON.stringify(indexPath)};
     try{await connectMcpServer(process.execPath,
       [${JSON.stringify(srv)}],{timeoutMs:600});
       console.log("connected");}
     catch(e){console.log("rejected",e.message);}`);
  const r=spawnSync(process.execPath,[child],
    {encoding:"utf8",timeout:8000});
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/rejected MCP timeout/);
});
test("10 MCP stderr flood does not deadlock",async()=>{
  const dir=tmp();
  const srv=fakeServer(dir,"floodsrv.mjs",
    `import readline from "node:readline";
     readline.createInterface({input:process.stdin}).on("line",l=>{
       const m=JSON.parse(l);
       if(m.method==="initialize")
         process.stdout.write(JSON.stringify(
           {jsonrpc:"2.0",id:m.id,result:{}})+"\\n");
       if(m.method==="tools/list")
         process.stderr.write("E".repeat(2*1024*1024),()=>
           process.stdout.write(JSON.stringify(
             {jsonrpc:"2.0",id:m.id,result:{tools:[]}})+"\\n"));});`);
  const c=await connectMcpServer(process.execPath,[srv],
    {timeoutMs:5000});
  try{assert.deepEqual(await c.listTools(),[]);}
  finally{c.close();}
});
test("10 MCP init timeout kills orphan server",async()=>{
  const dir=tmp(),pidFile=path.join(dir,"orphan.pid");
  const srv=fakeServer(dir,"hangsrv.mjs",
    `import fs from "node:fs";
     fs.writeFileSync(${JSON.stringify(pidFile)},String(process.pid));
     setTimeout(()=>{},10000);`);
  await assert.rejects(
    connectMcpServer(process.execPath,[srv],{timeoutMs:2000}),
    /timeout/);
  const pid=Number(fs.readFileSync(pidFile,"utf8"));
  await new Promise(r=>setTimeout(r,300));
  let alive=true;
  try{process.kill(pid,0);}catch{alive=false;}
  if(alive)try{process.kill(pid,"SIGKILL");}catch{}
  assert.equal(alive,false);
});
test("10 MCP server request cannot steal response id",async()=>{
  const dir=tmp();
  const srv=fakeServer(dir,"collidesrv.mjs",
    `import readline from "node:readline";
     readline.createInterface({input:process.stdin}).on("line",l=>{
       const m=JSON.parse(l);
       if(m.method==="initialize"){
         process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:m.id,
           method:"sampling/createMessage",params:{}})+"\\n");
         setTimeout(()=>process.stdout.write(JSON.stringify(
           {jsonrpc:"2.0",id:m.id,
            result:{protocolVersion:"2024-11-05"}})+"\\n"),50);}});`);
  const c=await connectMcpServer(process.execPath,[srv],
    {timeoutMs:2000});
  try{assert.equal(c.init.protocolVersion,"2024-11-05");}
  finally{c.close();}
  // String-typed id echo is a different id: never resolves the request.
  const srv2=fakeServer(dir,"idsrv.mjs",
    `import readline from "node:readline";
     readline.createInterface({input:process.stdin}).on("line",l=>{
       const m=JSON.parse(l);
       if(m.id!==undefined)process.stdout.write(JSON.stringify(
         {jsonrpc:"2.0",id:String(m.id),result:{}})+"\\n");});`);
  await assert.rejects(
    connectMcpServer(process.execPath,[srv2],{timeoutMs:500}),
    /timeout/);
});
test("10/19 MCP server wire validation",()=>{
  const srv=new URL("../src/mcp-server.mjs",import.meta.url).pathname;
  const input=[
    JSON.stringify({jsonrpc:"2.0",id:{x:1},method:"ping"}),
    JSON.stringify([{jsonrpc:"2.0",id:1,method:"ping"}]),
    JSON.stringify({jsonrpc:"2.0",method:"tools/call",
      params:{name:"echo",arguments:{text:"notif"}}}),
    JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",
      params:{name:"echo",arguments:{text:"hi",extra:1}}}),
    JSON.stringify({jsonrpc:"2.0",id:null,method:"ping"}),
    JSON.stringify({jsonrpc:"2.0",id:3,method:"ping"}),
  ].join("\n")+"\n";
  const r=spawnSync(process.execPath,[srv],
    {input,encoding:"utf8",timeout:8000});
  assert.equal(r.status,0,r.stderr);
  const msgs=r.stdout.trim().split("\n").filter(Boolean)
    .map(l=>JSON.parse(l));
  // Object id, batch, null id -> Invalid Request; notification silent;
  // extra tool argument -> isError; valid ping answered.
  assert.equal(msgs.filter(m=>m.error?.code===-32600).length,3);
  assert.ok(!msgs.some(m=>JSON.stringify(m).includes("notif")));
  const extra=msgs.find(m=>m.id===2);
  assert.equal(extra.result.isError,true);
  assert.ok(msgs.find(m=>m.id===3&&m.result));
});
