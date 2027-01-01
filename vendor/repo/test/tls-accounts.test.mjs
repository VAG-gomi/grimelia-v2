import test from "node:test";import assert from "node:assert";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import https from "node:https";import {execFileSync} from "node:child_process";
import {createHttpHost,createAccountStore} from "../src/index.mjs";
const H="ASL [creator: tls]\nGOAL [x]\nHOLD [delete, spend, send]\n";
const prog=H+"PRINT [42]\nREPORT [ledger, proof]";
function selfSigned(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-tls-"));
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes",
    "-keyout",path.join(dir,"key.pem"),"-out",path.join(dir,"cert.pem"),
    "-days","1","-subj","/CN=localhost"],{stdio:"pipe"});
  return{key:fs.readFileSync(path.join(dir,"key.pem")),
    cert:fs.readFileSync(path.join(dir,"cert.pem"))};}
const httpsGet=(port,p,headers={})=>new Promise((resolve,reject)=>{
  https.get({host:"127.0.0.1",port,path:p,rejectUnauthorized:false,headers},res=>{
    let d="";res.on("data",c=>d+=c);res.on("end",()=>resolve({code:res.statusCode,body:JSON.parse(d)}));})
    .on("error",reject);});
test("HTTPS host: tls option serves DONE over TLS, bad tls throws",async()=>{
  assert.throws(()=>createHttpHost({routes:{},tls:{key:"x"}}),/tls needs/);
  const host=createHttpHost({routes:{"/answer":prog},tls:selfSigned()});
  assert.equal(host.protocol,"https");
  const port=await host.listen();
  try{const r=await httpsGet(port,"/answer");
    assert.equal(r.code,200);assert.equal(r.body.status,"DONE");
    assert.deepEqual(r.body.output,[42]);assert.ok(r.body.proof);}
  finally{await host.close();}
});
test("accounts: register/login/refresh-rotate/reuse-revoke/logout",()=>{
  const store=createAccountStore({secret:"s3cret"});
  assert.throws(()=>store.register("ab","password123"),/bad username/);
  assert.throws(()=>store.register("shariya","short"),/8\+/);
  const reg=store.register("shariya","password123");
  assert.equal(store.verifyAccess(reg.accessToken).sub,"shariya");
  assert.throws(()=>store.register("shariya","password123"),/taken/);
  assert.throws(()=>store.login("shariya","wrong-password"),/invalid credentials/);
  assert.throws(()=>store.login("ghost","password123"),/invalid credentials/);
  const login=store.login("shariya","password123");
  const rotated=store.refresh(login.refreshToken);
  assert.notEqual(rotated.refreshToken,login.refreshToken);
  assert.equal(store.verifyAccess(rotated.accessToken).sub,"shariya");
  // Reuse of rotated-out refresh token revokes the whole session.
  assert.throws(()=>store.refresh(login.refreshToken),/reuse/);
  assert.equal(store.verifyAccess(rotated.accessToken),null);
  assert.throws(()=>store.refresh(rotated.refreshToken),/revoked/);
  const again=store.login("shariya","password123");
  assert.equal(store.logout(again.refreshToken),true);
  assert.equal(store.verifyAccess(again.accessToken),null);
  const a=store.login("shariya","password123"),b=store.login("shariya","password123");
  assert.equal(store.revokeAll("shariya")>=2,true);
  assert.equal(store.verifyAccess(a.accessToken),null);
  assert.equal(store.verifyAccess(b.accessToken),null);
});
test("accounts persist hashed to file, expiry honoured",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-acct-"));
  const file=path.join(dir,"accounts.json");
  let t=1700000000000;
  const store=createAccountStore({secret:"s3cret",file,now:()=>t,refreshTtlSeconds:60});
  const reg=store.register("shariya","password123");
  const raw=fs.readFileSync(file,"utf8");
  assert.ok(!raw.includes("password123")&&!raw.includes(reg.refreshToken));
  const reopened=createAccountStore({secret:"s3cret",file,now:()=>t,refreshTtlSeconds:60});
  assert.equal(reopened.verifyAccess(reg.accessToken).sub,"shariya");
  t+=61000;
  assert.equal(reopened.verifyAccess(reg.accessToken),null);
  assert.throws(()=>reopened.refresh(reg.refreshToken),/expired/);
});
test("HTTP account routes + revoked access token gets 401",async()=>{
  const accounts=createAccountStore({secret:"s3cret"});
  const host=createHttpHost({routes:{"/answer":prog},accounts,authRoutes:true});
  const port=await host.listen();
  const post=async(p,body)=>{const r=await fetch(`http://127.0.0.1:${port}${p}`,
    {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
    return{code:r.status,body:await r.json()};};
  try{
    assert.equal((await fetch(`http://127.0.0.1:${port}/answer`)).status,401);
    const reg=await post("/auth/register",{username:"shariya",password:"password123"});
    assert.equal(reg.code,201);
    const ok=await fetch(`http://127.0.0.1:${port}/answer`,
      {headers:{authorization:`Bearer ${reg.body.accessToken}`}});
    assert.equal(ok.status,200);
    const bad=await post("/auth/login",{username:"shariya",password:"nope-nope"});
    assert.equal(bad.code,401);
    const refreshed=await post("/auth/refresh",{refreshToken:reg.body.refreshToken});
    assert.equal(refreshed.code,200);
    await post("/auth/logout",{refreshToken:refreshed.body.refreshToken});
    const after=await fetch(`http://127.0.0.1:${port}/answer`,
      {headers:{authorization:`Bearer ${refreshed.body.accessToken}`}});
    assert.equal(after.status,401);
  }finally{await host.close();}
});
