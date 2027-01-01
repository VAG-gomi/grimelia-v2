import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync,execFileSync} from "node:child_process";
import {initProject,buildNativeFile,ECOSYSTEM} from "../src/ecosystem.mjs";
import {createRuntime,demoTools} from "../src/runtime.mjs";
import {createIdentity} from "../src/proof.mjs";
import {publishPackage,installPackage,listPackages} from "../src/pkg.mjs";

const root=new URL("..",import.meta.url).pathname;
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),"jer-eco-"));

test("init scaffolds a runnable project and refuses overwrite",async()=>{
  const dir=path.join(tmp(),"my-app");
  const r=initProject(dir);
  assert.equal(r.name,"my-app");
  for(const f of ["main.jerusalem","jerusalem.json","README.md",".gitignore"])
    assert.ok(fs.existsSync(path.join(dir,f)),f);
  const text=fs.readFileSync(path.join(dir,"main.jerusalem"),"utf8");
  const run=await createRuntime({tools:demoTools}).run(text);
  assert.equal(run.status,"DONE");
  assert.deepEqual(run.output,["hello from my-app",55]);
  assert.throws(()=>initProject(dir),/non-empty/);
  assert.throws(()=>initProject(path.join(tmp(),"Bad Name")),/bad project name/);
});

test("every tutorial and cookbook program runs DONE",async()=>{
  const dirs=["tutorials","examples/cookbook"];
  let count=0;
  for(const d of dirs)
    for(const f of fs.readdirSync(path.join(root,d)).sort())
      if(f.endsWith(".jerusalem")){
        const text=fs.readFileSync(path.join(root,d,f),"utf8");
        const run=await createRuntime({tools:demoTools,
          importDir:path.join(root,"packages")}).run(text);
        assert.equal(run.status,"DONE",`${d}/${f}: ${run.reason||""}`);
        count++;
      }
  assert.equal(count,10);
});

test("first-party packages publish, install, import, cannot act",async()=>{
  const base=tmp(),registry=path.join(base,"registry"),
    install=path.join(base,"installed");
  const identity=createIdentity();
  for(const name of ["greet","shopmath"]){
    const meta=JSON.parse(fs.readFileSync(
      path.join(root,"packages",name,"jerusalem.json"),"utf8"));
    const source=fs.readFileSync(
      path.join(root,"packages",name,"package.jerusalem"),"utf8");
    publishPackage({name,version:meta.version,source,registryDir:registry,identity});
    installPackage({name,version:meta.version,registryDir:registry,installDir:install});
  }
  assert.deepEqual(listPackages(registry).map(p=>p.name).sort(),
    ["greet","shopmath"]);
  const prog=`ASL [creator: eco test]
GOAL [use packages]
HOLD [delete, spend, send]
IMPORT [greet]
IMPORT [shopmath]
PRINT [greet.double(21)]
PRINT [shopmath.line_total(200, 3)]
VERIFY [greet.answer() == 42]
REPORT [ledger, proof]
`;
  const run=await createRuntime({tools:demoTools,importDir:install}).run(prog);
  assert.equal(run.status,"DONE",run.reason||"");
  assert.deepEqual(run.output,[42,600]);
  assert.throws(()=>publishPackage({name:"evil",version:"0.1.0",
    source:"MODULE [evil]\nACT [send, \"x\"]\nEND\n",
    registryDir:registry,identity}),/act|ACT|detain/i);
});

test("native build to named file runs; overwrite refused",async()=>{
  const dir=tmp(),out=path.join(dir,"app");
  const text=fs.readFileSync(
    path.join(root,"tutorials/06-packages-native.jerusalem"),"utf8");
  const r=await buildNativeFile(text,out);
  assert.equal(r.route,"native-file");
  assert.equal(execFileSync(out,{encoding:"utf8"}).trim(),"5050");
  await assert.rejects(()=>buildNativeFile(text,out),/overwrite/);
  const r2=await buildNativeFile(text,out,{force:true});
  assert.ok(r2.compileMs>0);
});

test("CLI init/native/learn surface",()=>{
  const cli=path.join(root,"src/cli.mjs");
  const help=spawnSync(process.execPath,[cli,"--help"],{encoding:"utf8"});
  assert.match(help.stdout,/init:/);assert.match(help.stdout,/native:/);
  const tut=spawnSync(process.execPath,[cli,"--tutorials"],{encoding:"utf8"});
  assert.equal(tut.status,0);assert.match(tut.stdout,/01-hello-proof/);
  const dir=path.join(tmp(),"cli-app");
  const init=spawnSync(process.execPath,[cli,"init",dir],{encoding:"utf8"});
  assert.equal(init.status,0,init.stderr);assert.match(init.stdout,/INIT:/);
  const bad=spawnSync(process.execPath,[cli,"init",dir],{encoding:"utf8"});
  assert.equal(bad.status,2);assert.match(bad.stderr,/non-empty/);
  assert.ok(ECOSYSTEM.bound.includes("UNKNOWN"));
});

test("refuter regressions: native/init/CLI edge defects fixed",async()=>{
  const dir=tmp(),cli=path.join(root,"src/cli.mjs");
  const text=fs.readFileSync(
    path.join(root,"tutorials/06-packages-native.jerusalem"),"utf8");
  // missing parent: clean error, no tmp-path leak
  await assert.rejects(
    ()=>buildNativeFile(text,path.join(dir,"nope","app")),
    e=>/output directory does not exist/.test(e.message)&&
      !/tmp-/.test(e.message));
  // directory output refused cleanly, no leftover tmp
  const adir=path.join(dir,"adir");fs.mkdirSync(adir);
  await assert.rejects(()=>buildNativeFile(text,adir,{force:true}),
    /refusing directory output/);
  assert.deepEqual(fs.readdirSync(dir).filter(f=>f.includes(".tmp-")),[]);
  // pre-planted tmp symlink cannot clobber victim (unique O_EXCL tmp)
  const victim=path.join(dir,"victim");fs.writeFileSync(victim,"PRECIOUS");
  const out=path.join(dir,"app");
  fs.symlinkSync(victim,`${out}.tmp-${process.pid}`);
  await buildNativeFile(text,out);
  assert.equal(fs.readFileSync(victim,"utf8"),"PRECIOUS");
  assert.equal(execFileSync(out,{encoding:"utf8"}).trim(),"5050");
  // ENOTDIR clean for init + native
  const afile=path.join(dir,"afile");fs.writeFileSync(afile,"x");
  assert.throws(()=>initProject(path.join(afile,"sub-app")),
    /init parent is not a directory/);
  await assert.rejects(()=>buildNativeFile(text,path.join(afile,"app")),
    /output parent is not a directory/);
  // --tutorials prints runnable absolute paths from any cwd
  const tut=spawnSync(process.execPath,[cli,"--tutorials"],
    {encoding:"utf8",cwd:dir});
  const first=tut.stdout.split("\n").find(l=>l.endsWith("01-hello-proof.jerusalem"));
  assert.ok(path.isAbsolute(first),first);
  const run=spawnSync(process.execPath,[cli,"--run",first],
    {encoding:"utf8",cwd:dir});
  assert.equal(run.status,0,run.stderr);
  // -o --force is a usage error, not a file named --force
  const bad=spawnSync(process.execPath,
    [cli,"--native",path.join(root,"tutorials/06-packages-native.jerusalem"),
     "-o","--force"],{encoding:"utf8",cwd:dir});
  assert.equal(bad.status,2);
  assert.ok(!fs.existsSync(path.join(dir,"--force")));
});
