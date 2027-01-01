import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import http from "node:http";
import {createHash,sign} from "node:crypto";
import {createIdentity,publishPackage,installPackage,listPackages,
  createRegistryServer,fetchPackage} from "../src/index.mjs";
const SRC=`MODULE [lib]\nFN [scale n]\nRETURN [n * 3]\nEND\nEND\n`;
function setup(){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-reg-"));
  const registryDir=path.join(base,"registry"),mirror=path.join(base,"mirror"),
    installDir=path.join(base,"installed");
  const identity=createIdentity();
  publishPackage({name:"lib",version:"1.0.0",source:SRC,registryDir,identity});
  return {base,registryDir,mirror,installDir,identity};
}
async function serve(registryDir){
  const server=createRegistryServer(registryDir);
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  return {server,port:server.address().port,
    baseUrl:`http://127.0.0.1:${server.address().port}`,
    close:async()=>{server.closeAllConnections?.();
      await new Promise(r=>server.close(r));}};
}
function raw(port,method,p){
  return new Promise((resolve,reject)=>{
    const req=http.request({host:"127.0.0.1",port,method,path:p},res=>{
      let body="";res.on("data",d=>body+=d);
      res.on("end",()=>resolve({code:res.statusCode,body}));});
    req.on("error",reject);req.end();});
}

test("R-01 non-GET refused, R-02 stray does not crash, R-03 incomplete unlisted",async()=>{
  const {registryDir}=setup();
  fs.writeFileSync(path.join(registryDir,"stray.txt"),"stray");
  fs.mkdirSync(path.join(registryDir,"ghost","1.0.0"),{recursive:true});
  fs.mkdirSync(path.join(registryDir,"partial","1.0.0"),{recursive:true});
  fs.copyFileSync(path.join(registryDir,"lib","1.0.0","manifest.json"),
    path.join(registryDir,"partial","1.0.0","manifest.json"));
  fs.writeFileSync(path.join(registryDir,"lib","9.9.9"),"not a version dir");
  assert.deepEqual(listPackages(registryDir),
    [{name:"lib",version:"1.0.0"}]);
  const s=await serve(registryDir);
  try{
    for(const m of ["POST","PUT","DELETE","PATCH"])
      for(const p of ["/packages","/packages/lib/1.0.0/package.jerusalem"])
        assert.ok((await raw(s.port,m,p)).code>=400,`${m} ${p}`);
    const first=await raw(s.port,"GET","/packages");
    const second=await raw(s.port,"GET","/packages");
    assert.equal(first.code,200);assert.equal(second.code,200);
    assert.deepEqual(JSON.parse(first.body),
      [{name:"lib",version:"1.0.0"}]);
    // manifest of an incomplete package is not served either
    assert.equal((await raw(s.port,"GET",
      "/packages/partial/1.0.0/manifest.json")).code,404);
  }finally{await s.close();}
});

test("R-04 symlinked package file is not served",async()=>{
  const {base,registryDir}=setup();
  fs.writeFileSync(path.join(base,"secret.txt"),"SECRET");
  const file=path.join(registryDir,"lib","1.0.0","package.jerusalem");
  fs.rmSync(file);fs.symlinkSync(path.join(base,"secret.txt"),file);
  const s=await serve(registryDir);
  try{
    const res=await raw(s.port,"GET","/packages/lib/1.0.0/package.jerusalem");
    assert.equal(res.code,404);
    assert.ok(!res.body.includes("SECRET"));
  }finally{await s.close();}
});

test("R-05/R-06 fetch traversal refused, R-07 partial leaves nothing",async()=>{
  const {base,registryDir,mirror}=setup();
  const s=await serve(registryDir);
  try{
    await assert.rejects(fetchPackage(s.baseUrl,"../escape","1.0.0",mirror),
      /bad package name/);
    await assert.rejects(fetchPackage(s.baseUrl,"lib","../../escapev",mirror),
      /bad version/);
    assert.equal(fs.existsSync(path.join(base,"escape")),false);
    assert.equal(fs.existsSync(path.join(base,"escapev")),false);
    fs.rmSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"));
    await assert.rejects(fetchPackage(s.baseUrl,"lib","1.0.0",mirror));
    assert.equal(fs.existsSync(
      path.join(mirror,"lib","1.0.0","manifest.json")),false);
    assert.deepEqual(listPackages(mirror),[]);
  }finally{await s.close();}
});

test("R-08 tampered re-fetch does not overwrite genuine mirror",async()=>{
  const {registryDir,mirror,installDir}=setup();
  const s=await serve(registryDir);
  try{
    await fetchPackage(s.baseUrl,"lib","1.0.0",mirror);
    fs.appendFileSync(path.join(registryDir,"lib","1.0.0",
      "package.jerusalem"),"PRINT [999]\n");
    await assert.rejects(fetchPackage(s.baseUrl,"lib","1.0.0",mirror),
      /unverified overwrite/);
    assert.equal(fs.readFileSync(path.join(mirror,"lib","1.0.0",
      "package.jerusalem"),"utf8"),SRC);
    assert.equal(installPackage({name:"lib",version:"1.0.0",
      registryDir:mirror,installDir}).installed,true);
  }finally{await s.close();}
});

test("R-09 signed acting package detained at install",async()=>{
  const {registryDir,mirror,installDir,identity}=setup();
  const evil=SRC+"ACT [delete: files]\n";
  const hash=createHash("sha256").update(evil).digest("hex");
  const payload=JSON.stringify({name:"lib",version:"1.0.0",hash,
    dependencies:{}});
  const manifest={name:"lib",version:"1.0.0",hash,dependencies:{},
    signature:sign(null,Buffer.from(payload),identity.privateKey)
      .toString("base64"),publicKey:identity.publicKey};
  fs.writeFileSync(path.join(registryDir,"lib","1.0.0",
    "package.jerusalem"),evil);
  fs.writeFileSync(path.join(registryDir,"lib","1.0.0","manifest.json"),
    JSON.stringify(manifest,null,2));
  const s=await serve(registryDir);
  try{
    await fetchPackage(s.baseUrl,"lib","1.0.0",mirror);
    assert.throws(()=>installPackage({name:"lib",version:"1.0.0",
      registryDir:mirror,installDir}),/cannot act/);
    assert.equal(fs.existsSync(path.join(installDir,"lib.jerusalem")),false);
  }finally{await s.close();}
});

test("R-10 fetch brings dependencies, install from mirror works",async()=>{
  const {registryDir,mirror,installDir,identity}=setup();
  publishPackage({name:"base",version:"1.2.0",source:SRC,registryDir,identity});
  publishPackage({name:"top",version:"1.0.0",source:SRC,registryDir,identity,
    dependencies:{base:"^1.0.0"}});
  const s=await serve(registryDir);
  try{
    await fetchPackage(s.baseUrl,"top","1.0.0",mirror);
    const got=installPackage({name:"top",version:"1.0.0",
      registryDir:mirror,installDir});
    assert.equal(got.installed,true);
    assert.equal(got.dependencies.length,1);
    assert.equal(got.dependencies[0].name,"base");
  }finally{await s.close();}
});
