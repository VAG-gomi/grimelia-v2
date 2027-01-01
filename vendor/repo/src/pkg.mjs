import fs from "node:fs";import path from "node:path";
import {createHash,randomUUID,sign,verify} from "node:crypto";
import {parse} from "./parser.mjs";
import {canonicalPublicKey} from "./proof.mjs";
// Jerusalem package manager: local registry, signed packages.
// Detention law: a package may define modules, never ACT/DELEGATE/ASK.
// Install verifies hash + Ed25519 signature + cannot-act before writing.
//
// Trust root: a signature checked against the key inside the same
// manifest proves only self-consistency. Two pins close that hole:
//  1. Continuity pin — once a package name exists in a registry (or an
//     installed manifest sidecar exists), later publishes/fetches/
//     installs of that name under a different key are refused. A
//     same-version overwrite under a different key is always refused.
//  2. Explicit trustedKeys — installPackage/fetchPackage accept
//     {trustedKeys} as a PEM string, an array of PEM strings, or a
//     {packageName: keyOrKeys, "*": keyOrKeys} map. When supplied, the
//     manifest key must be in the trusted set for that name; an
//     explicitly trusted key is also the only way to rotate a pinned
//     key for a new version. First contact with no pin and no
//     trustedKeys is trust-on-first-use and is documented as such.
//
// Symlink law: the caller-chosen registry/install root may itself be a
// symlink, but components below it that we create or write (package
// name/version dirs, package files, installed files) must not be
// symlinks, and writes go through a fresh O_EXCL temp file + rename so
// a pre-planted symlink is never followed.
const sha=s=>createHash("sha256").update(s).digest("hex");
const NAME=/^[a-z][a-z0-9_-]*$/;
// Strict semver core: no leading zeros.
const VERSION=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const isValidPackageName=n=>typeof n==="string"&&NAME.test(n);
export const isValidPackageVersion=v=>typeof v==="string"&&VERSION.test(v);
const isPlainObject=o=>!!o&&typeof o==="object"&&!Array.isArray(o);

export function assertPackageCannotAct(source){
  if(typeof source!=="string")throw new Error("package source must be a string");
  for(const l of parse(source).lines)
    if(["ACT","DELEGATE","ASK"].includes(l.head))
      throw new Error(`package cannot act: ${l.head} detained`);
}
function validateDependencies(deps){
  if(deps===undefined)return {};
  if(!isPlainObject(deps))throw new Error("bad package dependencies");
  for(const[dep,range]of Object.entries(deps)){
    if(!isValidPackageName(dep))throw new Error(`bad package name ${dep}`);
    if(typeof range!=="string"||!isValidRange(range))
      throw new Error(`bad dependency range for ${dep}`);
  }
  return deps;
}
// Canonical signing payload: dependency keys sorted, so a JSON-equal
// manifest verifies regardless of stored key order. Verify also
// accepts the legacy unsorted payload (packages signed before this
// canonicalisation) but rejects unsigned extra manifest fields.
const canonicalDeps=deps=>Object.fromEntries(
  Object.entries(deps||{}).sort(([a],[b])=>a<b?-1:a>b?1:0));
const signingPayload=(name,version,hash,dependencies)=>
  JSON.stringify({name,version,hash,
    dependencies:canonicalDeps(dependencies)});
const MANIFEST_FIELDS=new Set(["name","version","hash","dependencies",
  "signature","publicKey"]);
export function verifyPackageManifest(manifest,source){
  try{
    if(!isPlainObject(manifest)||typeof source!=="string")return false;
    if(Object.keys(manifest).some(k=>!MANIFEST_FIELDS.has(k)))
      return false;
    if(!isValidPackageName(manifest.name)||
       !isValidPackageVersion(manifest.version))return false;
    if(typeof manifest.hash!=="string"||sha(source)!==manifest.hash)
      return false;
    if(typeof manifest.signature!=="string"||!manifest.signature)
      return false;
    const key=canonicalPublicKey(manifest.publicKey);
    if(!key)return false;
    validateDependencies(manifest.dependencies);
    const sig=Buffer.from(manifest.signature,"base64");
    const payloads=[signingPayload(manifest.name,manifest.version,
      manifest.hash,manifest.dependencies),
      JSON.stringify({name:manifest.name,version:manifest.version,
        hash:manifest.hash,dependencies:manifest.dependencies||{}})];
    return payloads.some(p=>verify(null,Buffer.from(p),key,sig));
  }catch{return false;}
}
// Resolve the explicit trusted set for one package name.
// Returns null when no trustedKeys option was supplied at all.
export function trustedKeysFor(trustedKeys,name){
  if(trustedKeys===undefined||trustedKeys===null)return null;
  let list;
  if(typeof trustedKeys==="string")list=[trustedKeys];
  else if(Array.isArray(trustedKeys))list=trustedKeys;
  else if(isPlainObject(trustedKeys)){
    const picked=[];
    for(const k of [name,"*"]){
      if(!Object.hasOwn(trustedKeys,k))continue;
      const v=trustedKeys[k];
      if(typeof v==="string")picked.push(v);
      else if(Array.isArray(v))picked.push(...v);
      else throw new Error("bad trustedKeys option");
    }
    list=picked; // map supplied but no entry for this name: trust nothing
  }else throw new Error("bad trustedKeys option");
  return list.map(k=>{
    const c=canonicalPublicKey(k);
    if(!c)throw new Error("bad trustedKeys option: invalid public key");
    return c;});
}
// Throws when an explicit trusted set exists and key is not in it.
// Returns true when key was explicitly trusted (rotation authorised).
export function assertTrustedKey(trustedKeys,name,publicKey){
  const trusted=trustedKeysFor(trustedKeys,name);
  if(trusted===null)return false;
  const key=canonicalPublicKey(publicKey);
  if(!key||!trusted.includes(key))
    throw new Error(`package ${name} signed by untrusted key`);
  return true;
}
// Canonical keys already present for a name in a registry directory,
// read only from non-symlink dirs/files whose manifest matches location.
export function pinnedKeysInRegistry(registryDir,name){
  const keys=new Set();
  let versions;
  try{versions=fs.readdirSync(path.join(registryDir,name),
    {withFileTypes:true});}catch{return keys;}
  for(const ent of versions){
    if(!ent.isDirectory()||!isValidPackageVersion(ent.name))continue;
    const file=path.join(registryDir,name,ent.name,"manifest.json");
    try{
      if(!fs.lstatSync(file).isFile())continue;
      const m=JSON.parse(fs.readFileSync(file,"utf8"));
      if(!isPlainObject(m)||m.name!==name||m.version!==ent.name)continue;
      const k=canonicalPublicKey(m.publicKey);
      if(k)keys.add(k);
    }catch{continue;}
  }
  return keys;
}
// Continuity pin check shared by publish/install/fetch.
export function assertKeyContinuity({registryDir,name,publicKey,
  trustedKeys=null,explicitlyTrusted=false,resolvedByExisting=false}){
  const key=canonicalPublicKey(publicKey);
  if(!key)throw new Error(`package ${name} has invalid public key`);
  const pinned=pinnedKeysInRegistry(registryDir,name);
  if(pinned.size&&!pinned.has(key)&&!explicitlyTrusted)
    throw new Error(
      `package ${name} key does not match pinned key for ${name}`);
  if(pinned.size>1&&pinned.has(key)&&!explicitlyTrusted&&
     !resolvedByExisting)
    throw new Error(
      `package ${name} has ambiguous pinned keys; supply trustedKeys`);
  return key;
}
// --- symlink-safe filesystem helpers (below caller-chosen roots) ---
export function ensureRealDir(dir){
  // Create dir; if it already exists it must be a real directory.
  try{
    const st=fs.lstatSync(dir);
    if(st.isSymbolicLink()||!st.isDirectory())
      throw new Error(`refusing symlink or non-directory path ${dir}`);
    return dir;
  }catch(e){
    if(e.code!=="ENOENT")throw e;
  }
  fs.mkdirSync(dir);
  return dir;
}
export function ensurePackageDir(root,name,version){
  fs.mkdirSync(root,{recursive:true});
  const nameDir=ensureRealDir(path.join(root,name));
  return ensureRealDir(path.join(nameDir,version));
}
export function assertNoSymlinkComponents(root,name,version){
  for(const p of [path.join(root,name),path.join(root,name,version)]){
    try{
      const st=fs.lstatSync(p);
      if(st.isSymbolicLink()||!st.isDirectory())
        throw new Error(`refusing symlink or non-directory path ${p}`);
    }catch(e){if(e.code!=="ENOENT")throw e;}
  }
}
export function writeFileNoFollow(file,text,{mode=0o644}={}){
  const dir=path.dirname(file);
  const tmp=path.join(dir,`.tmp-${process.pid}-${randomUUID()}`);
  let fd;
  try{
    fd=fs.openSync(tmp,"wx",mode);
    fs.writeFileSync(fd,text);
    fs.closeSync(fd);fd=undefined;
    // A pre-existing symlink target is replaced by rename, never
    // followed; callers that must refuse symlinks check beforehand.
    fs.renameSync(tmp,file);
  }catch(e){
    if(fd!==undefined)try{fs.closeSync(fd);}catch{}
    try{fs.rmSync(tmp,{force:true});}catch{}
    throw e;
  }
}
function assertRegularOrAbsent(file){
  try{
    const st=fs.lstatSync(file);
    if(st.isSymbolicLink()||!st.isFile())
      throw new Error(`refusing symlink or non-file path ${file}`);
  }catch(e){if(e.code!=="ENOENT")throw e;}
}
function readRegularFile(file){
  const st=fs.lstatSync(file);
  if(st.isSymbolicLink()||!st.isFile())
    throw new Error(`refusing symlink or non-file path ${file}`);
  return fs.readFileSync(file,"utf8");
}

export function publishPackage({name,version,source,registryDir,identity,
  dependencies={},trustedKeys=null}){
  if(!isValidPackageName(name))throw new Error(`bad package name ${name}`);
  if(!isValidPackageVersion(version))throw new Error(`bad version ${version}`);
  if(typeof registryDir!=="string"||!registryDir)
    throw new Error("publishPackage needs registryDir");
  if(!isPlainObject(identity)||typeof identity.privateKey!=="string"||
     !canonicalPublicKey(identity.publicKey))
    throw new Error("publishPackage needs identity {publicKey, privateKey}");
  validateDependencies(dependencies);
  assertPackageCannotAct(source);
  const key=canonicalPublicKey(identity.publicKey);
  // Same-version overwrite under a different key: always refused,
  // even if the new key is explicitly trusted (version immutability
  // of the signer). New-version rotation needs explicit trust.
  const dir=path.join(registryDir,name,version);
  let existing=null;
  try{
    existing=JSON.parse(readRegularFile(path.join(dir,"manifest.json")));
  }catch(e){
    if(e.code!=="ENOENT"&&!/refusing symlink/.test(e.message))existing=null;
    else if(/refusing symlink/.test(e.message))throw e;
  }
  if(isPlainObject(existing)&&existing.name===name&&
     existing.version===version&&
     canonicalPublicKey(existing.publicKey)!==key)
    throw new Error(
      `publish refused: ${name}@${version} already exists under a different key`);
  const explicitlyTrusted=assertTrustedKey(trustedKeys,name,key);
  assertKeyContinuity({registryDir,name,publicKey:key,explicitlyTrusted,
    resolvedByExisting:isPlainObject(existing)&&
      existing.name===name&&existing.version===version&&
      canonicalPublicKey(existing.publicKey)===key});
  const hash=sha(source);
  const sortedDeps=canonicalDeps(dependencies);
  let signature;
  try{
    signature=sign(null,
      Buffer.from(signingPayload(name,version,hash,sortedDeps)),
      identity.privateKey).toString("base64");
  }catch{throw new Error(
    "publishPackage identity privateKey is not a valid signing key");}
  const manifest={name,version,hash,dependencies:sortedDeps,signature,
    publicKey:identity.publicKey};
  // Self-verify before writing anything: a mismatched identity
  // (public key A, private key B) must not publish a manifest that
  // can never verify at install time.
  if(!verifyPackageManifest(manifest,source))
    throw new Error(
      "publishPackage identity privateKey does not match publicKey");
  const realDir=ensurePackageDir(registryDir,name,version);
  for(const f of ["package.jerusalem","manifest.json"])
    assertRegularOrAbsent(path.join(realDir,f));
  writeFileNoFollow(path.join(realDir,"package.jerusalem"),source);
  writeFileNoFollow(path.join(realDir,"manifest.json"),
    JSON.stringify(manifest,null,2));
  return manifest;
}
function isRegularFile(p){
  try{return fs.lstatSync(p).isFile();}catch{return false;}
}
// Only complete packages are listed: valid name/version directories
// holding both files as regular files, manifest matching its location.
// Stray, incomplete, symlink, or malformed entries are skipped.
export function listPackages(registryDir){
  const out=[];
  let names;
  try{names=fs.readdirSync(registryDir,{withFileTypes:true});}
  catch{return out;}
  for(const nameEnt of names){
    if(!nameEnt.isDirectory()||!isValidPackageName(nameEnt.name))continue;
    let versions;
    try{versions=fs.readdirSync(path.join(registryDir,nameEnt.name),
      {withFileTypes:true});}catch{continue;}
    for(const verEnt of versions){
      if(!verEnt.isDirectory()||!isValidPackageVersion(verEnt.name))continue;
      const dir=path.join(registryDir,nameEnt.name,verEnt.name);
      if(!isRegularFile(path.join(dir,"manifest.json"))||
         !isRegularFile(path.join(dir,"package.jerusalem")))continue;
      try{
        const manifest=JSON.parse(fs.readFileSync(
          path.join(dir,"manifest.json"),"utf8"));
        if(!isPlainObject(manifest)||manifest.name!==nameEnt.name||
           manifest.version!==verEnt.name)continue;
      }catch{continue;}
      out.push({name:nameEnt.name,version:verEnt.name});
    }
  }
  return out;
}
// Plan the whole install (resolve + verify + cycle/conflict detection)
// before writing anything, then commit transactionally: a failure at
// any point leaves the install directory exactly as it was.
export function installPackage({name,version,registryDir,installDir,
  trustedKeys=null}){
  if(typeof registryDir!=="string"||!registryDir)
    throw new Error("installPackage needs registryDir");
  if(typeof installDir!=="string"||!installDir)
    throw new Error("installPackage needs installDir");
  const plan=new Map(); // name -> {name,version,hash,source,manifest,deps:[names]}
  const stack=[];
  const resolve=(pkgName,pkgVersion)=>{
    if(!isValidPackageName(pkgName))
      throw new Error(`bad package name ${pkgName}`);
    if(!isValidPackageVersion(pkgVersion))
      throw new Error(`bad version ${pkgVersion}`);
    if(stack.includes(pkgName))
      throw new Error(
        `package dependency cycle: ${[...stack,pkgName].join(" -> ")}`);
    const planned=plan.get(pkgName);
    if(planned){
      if(planned.version!==pkgVersion)
        throw new Error(
          `package dependency conflict: ${pkgName}@${planned.version} vs ${pkgVersion}`);
      return planned;
    }
    assertNoSymlinkComponents(registryDir,pkgName,pkgVersion);
    const dir=path.join(registryDir,pkgName,pkgVersion);
    let manifest;
    try{manifest=JSON.parse(readRegularFile(path.join(dir,"manifest.json")));}
    catch(e){
      if(/refusing symlink/.test(e.message))throw e;
      throw new Error(`bad package manifest for ${pkgName}@${pkgVersion}`);
    }
    if(!isPlainObject(manifest))
      throw new Error(`bad package manifest for ${pkgName}@${pkgVersion}`);
    const source=readRegularFile(path.join(dir,"package.jerusalem"));
    if(manifest.name!==pkgName||manifest.version!==pkgVersion)
      throw new Error("package manifest does not match name/version");
    if(typeof manifest.hash!=="string"||sha(source)!==manifest.hash)
      throw new Error("package hash mismatch");
    const deps=validateDependencies(manifest.dependencies);
    if(!verifyPackageManifest(manifest,source))
      throw new Error("package signature invalid");
    const explicitlyTrusted=
      assertTrustedKey(trustedKeys,pkgName,manifest.publicKey);
    assertKeyContinuity({registryDir,name:pkgName,
      publicKey:manifest.publicKey,explicitlyTrusted});
    // Pin against a previously installed manifest sidecar, if present.
    const sidecar=path.join(installDir,`${pkgName}.manifest.json`);
    if(isRegularFile(sidecar)){
      try{
        const prev=JSON.parse(fs.readFileSync(sidecar,"utf8"));
        const prevKey=isPlainObject(prev)&&prev.name===pkgName
          ?canonicalPublicKey(prev.publicKey):null;
        if(prevKey&&prevKey!==canonicalPublicKey(manifest.publicKey)&&
           !explicitlyTrusted)
          throw new Error(
            `package ${pkgName} key does not match installed pinned key`);
      }catch(e){
        if(/pinned key/.test(e.message))throw e;
        // Unreadable sidecar is not a pin; registry pin still applies.
      }
    }
    // Detention law is re-checked at install: a signed package that
    // acts (however it was produced or fetched) is still detained.
    assertPackageCannotAct(source);
    const entry={name:pkgName,version:pkgVersion,hash:manifest.hash,
      source,manifest,deps:[]};
    plan.set(pkgName,entry);
    stack.push(pkgName);
    try{
      for(const[dep,range]of Object.entries(deps)){
        if(!isValidPackageName(dep))
          throw new Error(`bad package name ${dep}`);
        if(typeof range!=="string"||!isValidRange(range))
          throw new Error(`bad dependency range for ${dep}`);
        if(stack.includes(dep))
          throw new Error(
            `package dependency cycle: ${[...stack,dep].join(" -> ")}`);
        let versions;
        try{
          versions=fs.readdirSync(path.join(registryDir,dep),
            {withFileTypes:true})
            .filter(ent=>ent.isDirectory()&&
              isValidPackageVersion(ent.name)&&satisfies(ent.name,range))
            .map(ent=>ent.name).sort(compareVersions);
        }catch(e){
          if(e.code==="ENOENT")versions=[];
          else throw e;
        }
        if(!versions.length)
          throw new Error(`no version of ${dep} satisfies ${range}`);
        entry.deps.push(resolve(dep,versions[versions.length-1]).name);
      }
    }finally{stack.pop();}
    return entry;
  };
  const root=resolve(name,version);
  // Commit: snapshot every target first so any write failure rolls back.
  fs.mkdirSync(installDir,{recursive:true});
  const targets=[];
  for(const entry of plan.values()){
    for(const[file,text]of [
      [`${entry.name}.jerusalem`,entry.source],
      [`${entry.name}.manifest.json`,
        JSON.stringify(entry.manifest,null,2)]]){
      const target=path.join(installDir,file);
      assertRegularOrAbsent(target);
      targets.push({target,text,
        before:isRegularFile(target)?fs.readFileSync(target,"utf8"):null});
    }
  }
  try{
    for(const t of targets)writeFileNoFollow(t.target,t.text);
  }catch(e){
    for(const t of targets){
      try{
        if(t.before===null)fs.rmSync(t.target,{force:true});
        else writeFileNoFollow(t.target,t.before);
      }catch{}
    }
    throw e;
  }
  // Result is linear in installed packages: the first occurrence of
  // each package expands fully; later occurrences of a shared
  // (diamond) dependency are {shared:true, dependencies:[]} stubs
  // instead of re-expanding the subtree exponentially.
  const expanded=new Set();
  const build=entry=>{
    if(expanded.has(entry.name))
      return {name:entry.name,version:entry.version,hash:entry.hash,
        installed:true,shared:true,dependencies:[]};
    expanded.add(entry.name);
    return {name:entry.name,version:entry.version,hash:entry.hash,
      installed:true,
      dependencies:entry.deps.map(d=>build(plan.get(d)))};};
  return build(root);
}

const parts=v=>String(v).split(".").map(Number);
export function compareVersions(a,b){
  if(!isValidPackageVersion(a)||!isValidPackageVersion(b))
    throw new Error(`bad version comparison ${a} vs ${b}`);
  const x=parts(a),y=parts(b);
  for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];
  return 0;
}
function parsePartial(s){
  // "1", "1.2", "1.2.3", with x/* wildcards allowed in trailing slots.
  const m=/^(0|[1-9]\d*|x|X|\*)(?:\.(0|[1-9]\d*|x|X|\*))?(?:\.(0|[1-9]\d*|x|X|\*))?$/
    .exec(s);
  if(!m)return null;
  const seg=[m[1],m[2],m[3]].map(v=>
    v===undefined||/^[xX*]$/.test(v)?null:Number(v));
  // A wildcard may only be followed by wildcards/absent segments.
  let wild=false;
  for(const v of seg){if(v===null)wild=true;else if(wild)return null;}
  return seg;
}
export function isValidRange(range){
  if(typeof range!=="string"||!range.trim())return false;
  const r=range.trim();
  if(r==="*"||r==="x"||r==="X")return true;
  const m=/^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(r);
  if(!m)return false;
  const seg=parsePartial(m[2].trim());
  if(!seg||seg[0]===null)return false;
  // Comparison operators need a full version; ^/~ accept partials.
  if([">=","<=",">","<","="].includes(m[1])&&seg.some(v=>v===null))
    return false;
  return true;
}
export function satisfies(version,range){
  if(!isValidPackageVersion(version)||!isValidRange(range))return false;
  const r=range.trim();
  if(r==="*"||r==="x"||r==="X")return true;
  const m=/^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(r);
  const op=m[1]||"=";
  const seg=parsePartial(m[2].trim());
  const base=[seg[0]??0,seg[1]??0,seg[2]??0].join(".");
  const cmp=compareVersions(version,base);
  if(op==="="){
    if(seg[1]===null)return parts(version)[0]===seg[0];
    if(seg[2]===null)
      return parts(version)[0]===seg[0]&&parts(version)[1]===seg[1];
    return cmp===0;
  }
  if(op===">=")return cmp>=0;
  if(op==="<=")return cmp<=0;
  if(op===">")return cmp>0;
  if(op==="<")return cmp<0;
  if(cmp<0)return false;
  const v=parts(version);
  if(op==="~"){
    // ~1.2.3 / ~1.2 := <1.3.0 ; ~1 := <2.0.0
    if(seg[1]===null)return v[0]===seg[0];
    return v[0]===seg[0]&&v[1]===seg[1];
  }
  // Caret: leftmost non-zero component is pinned.
  // ^1.2.3 := <2.0.0 ; ^0.2.3 := <0.3.0 ; ^0.0.3 := <0.0.4 (exact patch).
  // Partial forms: ^1 / ^1.2 pin major (minor free for ^1);
  // ^0 / ^0.2 pin minor for 0.x.
  if(seg[0]>0)return v[0]===seg[0];
  if(seg[1]===null)return v[0]===0;
  if(seg[1]>0)return v[0]===0&&v[1]===seg[1];
  if(seg[2]===null)return v[0]===0&&v[1]===0;
  return cmp===0;
}
