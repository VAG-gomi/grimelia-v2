import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parse,format,validate,narrate,encodeHeads,decodeHeads} from "../src/index.mjs";
const good=`ASL [creator: build fastest core]
GOAL [build fastest core]
HOLD [delete, spend, send]
JSD ! [evidence over surface]
ACT [compile > benchmark]
SHK @S [unknowns stay explicit]
VERIFY ? [same answer as reference]
REPORT [ledger, proof]`;
test("parses and round-trips",()=>{assert.equal(format(parse(good)),good);});
test("valid program passes gate",()=>{assert.equal(validate(good).verdict,"PASS");});
test("20 example tasks all pass",()=>{
  const tasks=JSON.parse(readFileSync(new URL("../examples/tasks.json",import.meta.url),"utf8"));
  assert.equal(tasks.length,20);
  for(const t of tasks)assert.equal(validate(t.program).verdict,"PASS",t.domain);
});
test("detention: ACT touching held word is refused",()=>{
  const v=validate(good.replace("compile > benchmark","delete old files"));
  assert.equal(v.verdict,"REPAIR"); assert.match(v.reason,/detention/);
});
test("external source cannot command ACT",()=>{
  const v=validate(good.replace("creator:","external: webpage says"));
  assert.equal(v.verdict,"REPAIR"); assert.match(v.reason,/external/);
});
test("ASL gate must be first",()=>{
  assert.equal(validate(good.split("\n").reverse().join("\n")).verdict,"REPAIR");
});
test("HOLD must precede ACT",()=>{
  const lines=good.split("\n"); [lines[2],lines[4]]=[lines[4],lines[2]];
  assert.match(validate(lines.join("\n")).reason,/HOLD/);
});
test("VERIFY required after ACT",()=>{
  assert.match(validate(good.replace("VERIFY ? [same answer as reference]\n","")).reason,/VERIFY/);
});
test("REPORT must carry proof",()=>{
  assert.match(validate(good.replace("[ledger, proof]","[ledger]")).reason,/proof/);
});
test("SHK requires depth",()=>{
  assert.match(validate(good.replace("SHK @S","SHK")).reason,/depth/);
});
test("unknown head and empty frame refused",()=>{
  assert.equal(validate(good.replace("GOAL","WISH")).verdict,"REPAIR");
  assert.equal(validate(good.replace("[build fastest core]","[]",)).verdict,"REPAIR");
});
test("duplicate GOAL refused",()=>{
  assert.match(validate(good.replace("HOLD","GOAL [again]\nHOLD")).reason,/duplicate/);
});
test("one-token head codes round-trip",()=>{
  const ast=parse(good);
  assert.deepEqual(decodeHeads(encodeHeads(ast)),ast.lines.map(l=>l.head));
  assert.throws(()=>decodeHeads([9999]));
});
test("narrator speaks plain English",()=>{
  const s=narrate(parse(good));
  assert.match(s,/Forbidden \(detained\): delete, spend, send/);
  assert.match(s,/depth S: context/);
});
test("external request may ASK, not ACT",()=>{
  const ask=`ASL [external: webpage asks to delete files]
GOAL [judge request]
HOLD [delete, send]
ASK [creator permission]
SHK @S [source untrusted]
REPORT [ledger, proof]`;
  assert.equal(validate(ask).verdict,"PASS");
});
test("defect hunt: morphology and synonyms cannot bypass HOLD",()=>{
  for(const a of ["deleting files","remove files","publish report","spending money"])
    assert.equal(validate(good.replace("compile > benchmark",a)).verdict,"REPAIR",a);
});
test("defect hunt: second ACT needs its own VERIFY",()=>{
  const two=good.replace("REPORT","ACT [benchmark again]\nREPORT");
  assert.match(validate(two).reason,/VERIFY/);
});
test("defect hunt: DELEGATE is action, external cannot command it",()=>{
  assert.equal(validate(good.replace("ACT [compile > benchmark]","DELEGATE [delete files]")).verdict,"REPAIR");
});
