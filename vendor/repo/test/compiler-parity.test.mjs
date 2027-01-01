import test from "node:test";import assert from "node:assert";
import fs from "node:fs";import {execFileSync} from "node:child_process";
import {createRuntime,demoTools,compileToJs,compileToC} from "../src/index.mjs";
const wrap=b=>`ASL [creator: parity]\nGOAL [parity]\nHOLD [delete]\n${b}\nREPORT [ledger, proof]`;
const programs=[
 wrap("SET [t = 0]\nLOOP [i from 1 to 50]\nSET [t = t + i]\nEND\nPRINT [t]"),
 wrap("FN [sq n]\nRETURN [n * n]\nEND\nPRINT [sq(12)]"),
 wrap("SET [n = 3]\nLOOP [while n < 100]\nSET [n = n * 3]\nEND\nPRINT [n]")];
test("compiler parity interpreter JS C new programs",async()=>{
  for(const [idx,p] of programs.entries()){
    const r=await createRuntime({tools:demoTools}).run(p);
    assert.deepEqual(compileToJs(p).run().output,r.output);
    fs.writeFileSync(`/tmp/parity${idx}.c`,compileToC(p));
    execFileSync("cc",["-O2",`/tmp/parity${idx}.c`,"-o",`/tmp/parity${idx}`]);
    assert.equal(execFileSync(`/tmp/parity${idx}`).toString().trim(),String(r.output[0]));}});
