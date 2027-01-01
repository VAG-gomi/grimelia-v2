import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {listPackages,isValidPackageName,isValidPackageVersion,
  verifyPackageManifest,compareVersions,satisfies,assertTrustedKey,
  assertKeyContinuity,assertNoSymlinkComponents,ensurePackageDir,
  writeFileNoFollow} from "./pkg.mjs";
// Remote registry: serves signed packages over HTTP, GET only. Only
// complete package files physically inside the registry are served
// (symlink escapes are refused). The server is never trusted: fetch
// verifies hash+signature before writing, pins the signing key against
// anything already mirrored under that name, and honours an explicit
// {trustedKeys} option (see pkg.mjs). Install re-verifies everything,
// including the cannot-act detention law.
function containedRegularFile(registryDir,name,version,file){
  try{
    const root=fs.realpathSync(registryDir);
    const dir=path.join(registryDir,name,version);
    // Both files must be present as regular files: a manifest-only or
    // source-only entry is incomplete and nothing of it is served.
    for(const f of ["manifest.json","package.jerusalem"]){
      const p=path.join(dir,f);
      if(!fs.lstatSync(p).isFile())return null;
      const real=fs.realpathSync(p);
      if(real!==root&&!real.startsWith(root+path.sep))return null;
    }
    return path.join(dir,file);
  }catch{return null;}
}
export function createRegistryServer(registryDir){
  return http.createServer((req,res)=>{
    try{
      if(req.method!=="GET"){
        res.statusCode=405;res.setHeader("allow","GET");
        return res.end("method not allowed");
      }
      const url=new URL(req.url,"http://x");
      if(url.pathname==="/packages"){
        res.setHeader("content-type","application/json");
        return res.end(JSON.stringify(listPackages(registryDir)));
      }
      const m=url.pathname.match(/^\/packages\/([a-z][a-z0-9_-]*)\/(\d+\.\d+\.\d+)\/(manifest\.json|package\.jerusalem)$/);
      if(m&&isValidPackageVersion(m[2])){
        const file=containedRegularFile(registryDir,m[1],m[2],m[3]);
        if(file){
          res.setHeader("content-type",
            m[3]==="manifest.json"?"application/json":"text/plain");
          return res.end(fs.readFileSync(file));
        }
      }
      res.statusCode=404;res.end("not found");
    }catch{
      // A malformed registry or request must never crash the server.
      if(!res.headersSent)res.statusCode=500;
      res.end("registry error");
    }
  });
}
const MAX_DOWNLOAD_BYTES=8*1024*1024;
async function download(base,name,version,file){
  const r=await fetch(
    `${base}/packages/${encodeURIComponent(name)}/`+
    `${encodeURIComponent(version)}/${file}`);
  if(!r.ok)throw new Error(`registry fetch failed ${r.status}`);
  return readCapped(r);
}
async function readCapped(r){
  const declared=Number(r.headers?.get?.("content-length"));
  if(Number.isFinite(declared)&&declared>MAX_DOWNLOAD_BYTES)
    throw new Error("registry fetch response too large");
  if(!r.body||typeof r.body.getReader!=="function"){
    const text=await r.text();
    if(Buffer.byteLength(text)>MAX_DOWNLOAD_BYTES)
      throw new Error("registry fetch response too large");
    return text;
  }
  const reader=r.body.getReader();
  const chunks=[];let total=0;
  for(;;){
    const{done,value}=await reader.read();
    if(done)break;
    total+=value.byteLength;
    if(total>MAX_DOWNLOAD_BYTES){
      try{await reader.cancel();}catch{}
      throw new Error("registry fetch response too large");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function fetchInner(base,name,version,registryDir,ctx){
  if(!isValidPackageName(name))throw new Error(`bad package name ${name}`);
  if(!isValidPackageVersion(version))
    throw new Error(`bad version ${version}`);
  const key=`${name}@${version}`;
  const dir=path.join(registryDir,name,version);
  if(ctx.stack.includes(key))
    throw new Error(
      `package dependency cycle: ${[...ctx.stack,key].join(" -> ")}`);
  if(ctx.done.has(key))return dir;
  // Refuse symlinked mirror components before downloading or writing:
  // a planted link must not redirect the mirror outside its root.
  assertNoSymlinkComponents(registryDir,name,version);
  ctx.stack.push(key);
  try{
    // Download fully before writing anything: a failed fetch leaves no
    // partial package behind.
    const manifestText=await download(base,name,version,"manifest.json");
    const source=await download(base,name,version,"package.jerusalem");
    let manifest=null;
    try{manifest=JSON.parse(manifestText);}catch{}
    // Every fetch is verified, not just overwrites: matching
    // name/version, hash, and signature under the manifest key, plus
    // the continuity pin against keys already mirrored for this name
    // and any explicit trustedKeys. A self-signed overwrite of an
    // existing mirror entry under a new key is refused here.
    if(!manifest||typeof manifest!=="object"||Array.isArray(manifest)||
       manifest.name!==name||manifest.version!==version||
       !verifyPackageManifest(manifest,source))
      throw new Error("registry fetch refused unverified overwrite");
    const explicitlyTrusted=
      assertTrustedKey(ctx.trustedKeys,name,manifest.publicKey);
    // Re-fetching the exact entry already mirrored under the same key
    // makes no new trust decision, even if other versions rotated.
    let resolvedByExisting=false;
    try{
      const prev=JSON.parse(fs.readFileSync(
        path.join(dir,"manifest.json"),"utf8"));
      resolvedByExisting=prev&&prev.name===name&&
        prev.version===version&&prev.publicKey===manifest.publicKey;
    }catch{}
    assertKeyContinuity({registryDir,name,
      publicKey:manifest.publicKey,explicitlyTrusted,
      resolvedByExisting});
    // Dependencies are fetched too, resolved against the server
    // listing, before this package is committed to the mirror.
    const deps=manifest.dependencies||{};
    if(typeof deps!=="object"||Array.isArray(deps))
      throw new Error("bad package dependencies");
    const depNames=Object.keys(deps);
    if(depNames.length){
      const r=await fetch(`${base}/packages`);
      if(!r.ok)throw new Error(`registry fetch failed ${r.status}`);
      let listed;
      try{listed=JSON.parse(await readCapped(r));}
      catch{throw new Error("registry fetch failed: bad package listing");}
      for(const dep of depNames){
        if(!isValidPackageName(dep))
          throw new Error(`bad package name ${dep}`);
        const range=deps[dep];
        if(typeof range!=="string")
          throw new Error(`bad dependency range for ${dep}`);
        const versions=(Array.isArray(listed)?listed:[])
          .filter(p=>p&&typeof p==="object"&&p.name===dep&&
            isValidPackageVersion(p.version)&&satisfies(p.version,range))
          .map(p=>p.version).sort(compareVersions);
        if(!versions.length)
          throw new Error(`no version of ${dep} satisfies ${range}`);
        await fetchInner(base,dep,versions[versions.length-1],
          registryDir,ctx);
      }
    }
    const existed=fs.existsSync(dir);
    const realDir=ensurePackageDir(registryDir,name,version);
    for(const f of ["package.jerusalem","manifest.json"]){
      try{
        const st=fs.lstatSync(path.join(realDir,f));
        if(st.isSymbolicLink()||!st.isFile())
          throw new Error(
            `refusing symlink or non-file path ${path.join(realDir,f)}`);
      }catch(e){if(e.code!=="ENOENT")throw e;}
    }
    if(!existed)ctx.created.push(realDir);
    writeFileNoFollow(path.join(realDir,"package.jerusalem"),source);
    writeFileNoFollow(path.join(realDir,"manifest.json"),manifestText);
    ctx.done.add(key);
    return dir;
  }finally{
    ctx.stack.pop();
  }
}
export async function fetchPackage(baseUrl,name,version,registryDir,
  {trustedKeys=null}={}){
  const base=String(baseUrl).replace(/\/+$/,"");
  const ctx={done:new Set(),stack:[],created:[],trustedKeys};
  try{
    return await fetchInner(base,name,version,registryDir,ctx);
  }catch(e){
    // Roll back package dirs this fetch created (deepest first) so a
    // failed fetch leaves no partial mirror behind. Pre-existing
    // entries are never removed; verified overwrites stay verified.
    for(const dir of [...ctx.created].reverse()){
      try{fs.rmSync(dir,{recursive:true,force:true});}catch{}
    }
    throw e;
  }
}
