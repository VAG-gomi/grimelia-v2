import test from "node:test";import assert from "node:assert";
import {doctor} from "../src/index.mjs";
test("doctor tools",async()=>{const d=await doctor("ASL [creator: x]\nGOAL [y]\nHOLD [delete]\nSET [x = 1]\nREPORT [ledger, proof]");assert.deepEqual(d,{format:true,lint:true,debug:true,lsp:true,completions:true,explain:true})});
