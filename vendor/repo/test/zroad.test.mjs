import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {diagnostics,completions,createRegistryServer,fetchPackage,
  createIdentity,publishPackage,installPackage} from "../src/index.mjs";
test("lsp diagnostics and completions",()=>{
  const bad=diagnostics("GOAL [x]\nREPORT [ledger, proof]");
  assert.equal(bad[0].severity,"error");assert.ok(bad[0].hint);
  assert.deepEqual(completions("VE"),["VERIFY"]);
});
test("remote registry serves, install verifies",async()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-reg-"));
  const registryDir=path.join(base,"registry");
  publishPackage({name:"geo",version:"1.0.0",registryDir,
    identity:createIdentity(),
    source:"MODULE [geo]\nFN [area w h]\nRETURN [w * h]\nEND\nEND\n"});
  const server=createRegistryServer(registryDir);
  await new Promise(r=>server.listen(0,r));
  try{
    const url=`http://127.0.0.1:${server.address().port}`;
    const list=await (await fetch(url+"/packages")).json();
    assert.deepEqual(list,[{name:"geo",version:"1.0.0"}]);
    const mirror=path.join(base,"mirror");
    await fetchPackage(url,"geo","1.0.0",mirror);
    const r=installPackage({name:"geo",version:"1.0.0",
      registryDir:mirror,installDir:path.join(base,"packages")});
    assert.equal(r.installed,true);
  }finally{server.close();}
});
