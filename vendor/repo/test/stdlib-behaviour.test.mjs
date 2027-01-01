import test from "node:test";import assert from "node:assert";
import {createRuntime,demoTools} from "../src/runtime.mjs";
const cases=[
["math","PRINT [math.clamp(120, 0, 100)]\nPRINT [math.gcd(48, 36)]",[100,12]],
["lists","LIST [xs = 70, 85, 92]\nPRINT [lists.count_above(xs, 80)]",[2]],
["text",'PRINT [text.shout("hi")]',["HI!"]],
["data","LIST [xs = 1, 2, 3, 4]\nPRINT [data.count_even(xs)]\nPRINT [data.spread(xs)]",[2,3]],
["reason","PRINT [reason.verdict(reason.confidence(9, 10))]",["strong"]],
["time","PRINT [time.minutes(2)]\nPRINT [time.seconds(3)]",[120,180]],
["stats","LIST [xs = 70, 85, 92, 60, 88]\nPRINT [stats.range(xs)]",[32]],
["geometry","PRINT [geometry.rect_area(6, 7)]\nPRINT [geometry.hypotenuse(3, 4)]",[42,5]],
["finance","PRINT [finance.discount(200, 25)]",[150]],
["convert","PRINT [convert.c_to_f(100)]",[212]],
["logic","PRINT [logic.both(1, 1)]\nPRINT [logic.clamp01(5)]",[1,1]],
["words",'PRINT [words.shout2("hi")]',["HI!!"]],
["sets","LIST [xs = 5, 5, 9]\nPRINT [sets.count_target(xs, 5)]",[2]],
["queue","LIST [xs = 10, 20, 30]\nPRINT [queue.front(xs)]\nPRINT [queue.back(xs)]",[10,30]],
["validate","PRINT [validate.in_range(50, 0, 100)]",[1]],
["format","PRINT [format.percent(25, 200)]",[12.5]],
["stack","LIST [xs = 1, 2, 9]\nPRINT [stack.top(xs)]",[9]],
["compare","PRINT [compare.bigger(7, 12)]",[12]],
["grade","PRINT [grade.honor(95)]",[1]],
["health","PRINT [health.water_ml(60)]",[2100]]];
test("stdlib behaviour expected outputs",async()=>{
  for(const [m,body,expected] of cases){
    const p=`ASL [creator: stdlib behaviour]\nGOAL [${m}]\nHOLD [delete]\nIMPORT [${m}]\n${body}\nREPORT [ledger, proof]`;
    const r=await createRuntime({tools:demoTools}).run(p);
    assert.equal(r.status,"DONE",m+" "+r.reason);
    assert.deepEqual(r.output,expected,m);}});
