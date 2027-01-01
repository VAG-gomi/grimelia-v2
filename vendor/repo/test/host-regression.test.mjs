import test from "node:test";import assert from "node:assert";
import {createHttpHost,renderUi,signAuthToken,verifyAuthToken} from "../src/index.mjs";

// H-01: investigator auth-malformed — extra token segments verified.
test("H-01 auth token extra/malformed segments rejected",async()=>{
  const token=signAuthToken("shariya","s3cret");
  const [payload,sig]=token.split(".");
  assert.equal(verifyAuthToken(token,"s3cret").sub,"shariya");
  for(const bad of [token+".extra",payload+"."+sig+"."+sig,token+".",
      "."+sig,payload,payload+".","",token.replace(".",""),
      payload+"!."+sig,payload+"."+sig+"="])
    assert.equal(verifyAuthToken(bad,"s3cret"),null,JSON.stringify(bad));
  const prog="ASL [creator: h01]\nGOAL [x]\nHOLD [delete, spend, send]\n"+
    "PRINT [42]\nREPORT [ledger, proof]";
  const host=createHttpHost({routes:{"/answer":prog},authSecret:"s3cret"});
  const port=await host.listen();
  try{
    const extra=await fetch(`http://127.0.0.1:${port}/answer`,
      {headers:{authorization:`Bearer ${token}.extra`}});
    assert.equal(extra.status,401);
    const ok=await fetch(`http://127.0.0.1:${port}/answer`,
      {headers:{authorization:`Bearer ${token}`}});
    assert.equal(ok.status,200);
  }finally{await host.close();}
});

// H-02: investigator ui-attr — attribute-name injection via spaces.
test("H-02 renderUi attribute-name injection dropped, valid attrs kept",()=>{
  for(const name of ["x onload","x onclick","x href","x style","x formaction",
      'x" onload="evil',"x=evil","x/evil"," onload","1id",""])
    assert.equal(renderUi({tag:"div",attrs:{[name]:"evil"},text:"hi"}),
      "<div>hi</div>",JSON.stringify(name));
  // Event-handler attributes are code, not data: dropped even when well-formed.
  assert.equal(renderUi({tag:"div",attrs:{onload:"evil",OnClick:"evil"},text:"hi"}),
    "<div>hi</div>");
  assert.equal(
    renderUi({tag:"div",attrs:{id:"ok",class:"a b","data-x":"1","aria-label":'a"b'},text:"<hi>"}),
    '<div id="ok" class="a b" data-x="1" aria-label="a&quot;b">&lt;hi&gt;</div>');
});
