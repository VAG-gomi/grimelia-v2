import test from "node:test";import assert from "node:assert";
import {runFast,createRuntime,demoTools,formatProgram,lintProgram,diagnostics} from "../src/index.mjs";
const prog=b=>`ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
test("fast route loop",()=>{assert.deepEqual(runFast(prog("SET [t = 0]\nLOOP [i from 1 to 100]\nSET [t = t + i]\nEND\nPRINT [t]")).output,["5050"])});
test("safety invalid blocked",async()=>{const r=await createRuntime({tools:demoTools}).run("PRINT [1]");assert.equal(r.status,"REPAIR")});
test("tools respond",()=>{assert.ok(formatProgram(prog("SET [x = 1]")));assert.ok(Array.isArray(lintProgram(prog("SET [x = 1]"))));assert.ok(Array.isArray(diagnostics(prog("SET [x = 1]"))))});
