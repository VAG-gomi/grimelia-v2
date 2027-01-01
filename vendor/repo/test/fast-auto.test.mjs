import test from "node:test";import assert from "node:assert";
import {runAuto} from "../src/index.mjs";
const p=b=>`ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
test("runAuto fast compute",async()=>{const r=await runAuto(p("SET [t = 0]\nLOOP [i from 1 to 100]\nSET [t = t + i]\nEND\nPRINT [t]"));assert.equal(r.route,"fast");assert.deepEqual(r.output,[5050])});
test("runAuto fallback agent",async()=>{const r=await runAuto(p("SET [x = 1]\nVERIFY [x == 1]"));assert.ok(["fast","runtime"].includes(r.route))});
