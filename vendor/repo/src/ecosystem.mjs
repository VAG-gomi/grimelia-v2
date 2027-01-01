// Ecosystem completeness (v0.46): project scaffold, native build
// to a named file, and the shipped learning/package map. Inside
// ecosystem only: outside users/packages/jobs cannot be faked and
// stay UNKNOWN until real people arrive.
import fs from "node:fs";
import path from "node:path";
import {compileNative} from "./physics.mjs";

export const ECOSYSTEM={
  tutorials:"tutorials/",cookbook:"examples/cookbook/",
  packages:"packages/",firstUser:"FIRST_USER.md",
  map:"ECOSYSTEM.md",
  bound:"inside ecosystem complete; outside users, third-party "+
    "packages, hosted registry at scale and production trust "+
    "remain UNKNOWN until real outside use"};

const NAME=/^[a-z][a-z0-9-]{0,63}$/;
export function initProject(dir,{name}={}){
  if(typeof dir!=="string"||!dir)throw new TypeError("init needs a directory");
  const projectName=name??path.basename(path.resolve(dir));
  if(!NAME.test(projectName))
    throw new Error(`bad project name ${projectName} (lowercase letters, digits, -)`);
  let st=null;
  try{st=fs.lstatSync(dir);}
  catch(e){
    if(e.code==="ENOTDIR")
      throw new Error(`init parent is not a directory: ${dir}`);
    if(e.code!=="ENOENT")throw e;
  }
  if(st){
    if(st.isSymbolicLink()||!st.isDirectory())
      throw new Error(`refusing init into non-directory ${dir}`);
    if(fs.readdirSync(dir).length)
      throw new Error(`refusing init into non-empty directory ${dir}`);
  }else fs.mkdirSync(dir,{recursive:true});
  const files={
    "main.jerusalem":
`ASL [creator: ${projectName}]
GOAL [first Jerusalem program]
HOLD [delete, spend, send]
SHK @S [new project, not yet proven]
PRINT ["hello from ${projectName}"]
SET [total = 0]
LOOP [i from 1 to 10]
SET [total = total + i]
END
PRINT [total]
VERIFY [total == 55]
REPORT [ledger, proof]
`,
    "jerusalem.json":JSON.stringify({name:projectName,version:"0.1.0",
      main:"main.jerusalem",dependencies:{}},null,2)+"\n",
    "README.md":
`# ${projectName}

A Jerusalem project. JEPA foresees, Jerusalem reasons and
detains, proof judges.

Run:    jerusalem --run main.jerusalem
Check:  jerusalem --doctor main.jerusalem
Native: jerusalem --native main.jerusalem -o ${projectName}

Learn: tutorials/ and examples/cookbook/ in the
jerusalem-language package. Packages may define, never act.
`,
    ".gitignore":"packages/\n*.manifest.json\n"};
  const written=[];
  for(const [file,text] of Object.entries(files)){
    fs.writeFileSync(path.join(dir,file),text,{flag:"wx"});
    written.push(file);
  }
  fs.mkdirSync(path.join(dir,"packages"));
  written.push("packages/");
  return {dir: path.resolve(dir),name:projectName,files:written,
    next:`jerusalem --run ${path.join(dir,"main.jerusalem")}`};
}

// Native build to a persistent named binary (compileNative alone
// builds in a temp dir the caller must dispose). Refuses to
// overwrite unless force, refuses symlink targets. Trusted-host
// only, C subset only: outside-subset programs throw, never
// silently fall back.
export async function buildNativeFile(text,outFile,
  {force=false,...opts}={}){
  if(typeof outFile!=="string"||!outFile)
    throw new TypeError("buildNativeFile needs outFile");
  const parent=path.dirname(path.resolve(outFile));
  let pst=null;
  try{pst=fs.lstatSync(parent);}
  catch(e){
    if(e.code==="ENOENT")
      throw new Error(`output directory does not exist: ${parent}`);
    if(e.code==="ENOTDIR")
      throw new Error(`output parent is not a directory: ${parent}`);
    throw e;
  }
  if(!pst.isDirectory())
    throw new Error(`output parent is not a directory: ${parent}`);
  let st=null;
  try{st=fs.lstatSync(outFile);}
  catch(e){
    if(e.code==="ENOTDIR")
      throw new Error(`output parent is not a directory: ${parent}`);
    if(e.code!=="ENOENT")throw e;
  }
  if(st&&st.isSymbolicLink())
    throw new Error(`refusing symlink output ${outFile}`);
  if(st&&st.isDirectory())
    throw new Error(`refusing directory output ${outFile}`);
  if(st&&!force)
    throw new Error(`refusing overwrite ${outFile} (force to replace)`);
  const n=await compileNative(text,opts);
  // Unique tmp name opened O_EXCL (wx): a pre-planted symlink at a
  // predictable tmp path must never be followed/clobbered.
  const tmp=`${outFile}.tmp-${process.pid}-`+
    Math.random().toString(36).slice(2,10);
  try{
    const fd=fs.openSync(tmp,"wx",0o755);
    try{fs.writeFileSync(fd,fs.readFileSync(n.bin));}
    finally{fs.closeSync(fd);}
    fs.renameSync(tmp,outFile);
    return {outFile:path.resolve(outFile),compileMs:n.compileMs,
      flagsUsed:n.flagsUsed,fallback:n.fallback,route:"native-file",
      bound:"C subset only; compile paid once; trusted-host binary"};
  }catch(e){
    try{fs.rmSync(tmp,{force:true});}catch{}
    throw e;
  }finally{await n.dispose();}
}
