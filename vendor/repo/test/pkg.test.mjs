import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createIdentity,publishPackage,installPackage,listPackages,
  createRuntime,compileToJs} from "../src/index.mjs";
const SRC=`MODULE [geometry]
FN [area w h]
RETURN [w * h]
END
END
`;
test("publish, install, import installed package",async()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-pkg-"));
  const registryDir=path.join(base,"registry");
  const installDir=path.join(base,"packages");
  const id=createIdentity();
  const m=publishPackage({name:"geometry",version:"1.0.0",source:SRC,
    registryDir,identity:id});
  assert.equal(m.name,"geometry");
  assert.deepEqual(listPackages(registryDir),
    [{name:"geometry",version:"1.0.0"}]);
  installPackage({name:"geometry",version:"1.0.0",registryDir,installDir});
  const prog=`ASL [creator: pkg proof]
GOAL [use installed package]
HOLD [delete, spend, send]
IMPORT [geometry]
PRINT [geometry.area(6, 7)]
REPORT [ledger, proof]`;
  const r=await createRuntime({importDir:installDir}).run(prog);
  assert.deepEqual(r.output,[42]);
  assert.deepEqual(compileToJs(prog,{importDir:installDir}).run().output,[42]);
});
test("tampered package refused, acting package detained",()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-pkg-"));
  const registryDir=path.join(base,"registry");
  const id=createIdentity();
  publishPackage({name:"geometry",version:"1.0.0",source:SRC,
    registryDir,identity:id});
  fs.writeFileSync(path.join(registryDir,"geometry","1.0.0",
    "package.jerusalem"),SRC.replace("w * h","w + h"));
  assert.throws(()=>installPackage({name:"geometry",version:"1.0.0",
    registryDir,installDir:path.join(base,"packages")}),/hash mismatch/);
  assert.throws(()=>publishPackage({name:"evil",version:"1.0.0",
    source:"MODULE [evil]\nFN [x n]\nRETURN [n]\nEND\nEND\nACT [delete: files]\n",
    registryDir,identity:id}),/cannot act/);
});
