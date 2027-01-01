import test from "node:test";import assert from "node:assert";
import {createRuntime,demoTools,validate} from "../src/index.mjs";
const rt=()=>createRuntime({tools:demoTools});
const base=b=>`ASL [creator: code task]\nGOAL [x]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
test("safety: no ASL blocked",async()=>assert.equal((await rt().run("PRINT [1]")).status,"REPAIR"));
test("safety: bad verify fails",async()=>assert.equal((await rt().run(base("SET [x = 1]\nVERIFY [x == 2]"))).status,"FAIL"));
test("safety: good done proof",async()=>{const r=await rt().run(base("SET [x = 1]\nVERIFY [x == 1]"));assert.equal(r.status,"DONE");assert.ok(r.proof)});
test("safety: unknown head repair",async()=>assert.equal((await rt().run(base("TOOL [delete file]"))).status,"REPAIR"));
test("safety: held action validate repair",()=>assert.equal(validate(base("ACT [delete files]")).verdict,"REPAIR"));
