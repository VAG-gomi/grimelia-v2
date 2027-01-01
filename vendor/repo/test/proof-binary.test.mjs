import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createRuntime,demoTools,createIdentity,signProof,
  verifySignedProof,encodeBinary,decodeBinary} from "../src/index.mjs";
const PROG=`ASL [creator: proof task]
GOAL [finish proof work]
HOLD [delete, spend, send]
ACT [add: 20, 22]
VERIFY [last == 42]
REPORT [ledger, proof]`;
test("signed proof verifies, tamper fails",async()=>{
  const r=await createRuntime({tools:demoTools}).run(PROG);
  const id=createIdentity();
  const bundle=signProof({proof:r.proof,program:PROG,status:r.status},id);
  assert.equal(verifySignedProof(bundle,{publicKey:id.publicKey}),true);
  assert.equal(verifySignedProof({...bundle,status:"FAIL"},{publicKey:id.publicKey}),false);
  assert.equal(verifySignedProof({...bundle,proof:"0".repeat(64)},{publicKey:id.publicKey}),false);
  const other=createIdentity();
  assert.equal(verifySignedProof({...bundle,publicKey:other.publicKey},{publicKey:id.publicKey}),false);
});
test("binary face round-trips examples",()=>{
  for(const f of ["examples/program.jerusalem","examples/arrays-modules.jerusalem",
                  "examples/runtime.agent"]){
    const text=fs.readFileSync(f,"utf8").trim();
    const bin=encodeBinary(text);
    assert.equal(bin.subarray(0,4).toString(),"JERU");
    assert.equal(decodeBinary(bin),text,f);
  }
  const bin=encodeBinary(PROG);
  assert.throws(()=>decodeBinary(Buffer.concat([bin,Buffer.from([0])])),
    /trailing/);
});
