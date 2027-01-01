import test from "node:test";import assert from "node:assert";
import {createFacts} from "../src/index.mjs";
test("eve-inspired reactive facts",()=>{
 const f=createFacts();let total=0;
 f.rule(s=>{total=(s.price||0)*(s.qty||0)});
 f.set("price",120);f.set("qty",2);assert.equal(total,240);
 f.set("qty",3);assert.equal(total,360);
 assert.ok(f.commit().proof);
});
