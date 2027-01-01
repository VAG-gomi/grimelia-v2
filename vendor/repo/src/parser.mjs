import {HEADS} from "./grammar.mjs";
export class ParseError extends Error {}
const LINE = /^([A-Z]+)(?:\s+([!?>~&]))?(?:\s+@([NKSJ]))?(?:\s*\[(.*)\])?$/;
export function parse(text){
  const lines=[];
  String(text).split(/\r?\n/).forEach((raw,i)=>{
    const s=raw.trim();
    if(!s||s.startsWith("#"))return;
    const m=s.match(LINE);
    if(!m)throw new ParseError(`line ${i+1}: bad form: ${s}`);
    const [,head,operator,depth,frame]=m;
    if(!HEADS.includes(head))throw new ParseError(`line ${i+1}: unknown head ${head}`);
    if(frame===undefined&&!["END","ELSE"].includes(head))throw new ParseError(`line ${i+1}: missing frame`);
    // ELSE/END take no frame: extra parts are never silently ignored.
    if(frame!==undefined&&["END","ELSE"].includes(head))throw new ParseError(`line ${i+1}: ${head} takes no frame`);
    const frameText=frame??"";
    if(frame!==undefined&&!frame.trim())throw new ParseError(`line ${i+1}: empty frame`);
    if(frameText.includes("[")||frameText.includes("]"))throw new ParseError(`line ${i+1}: nested frame not allowed in v0.1`);
    lines.push({head,operator:operator||null,depth:depth||null,frame:frameText.trim(),
      items:frameText.split(",").map(x=>x.trim()).filter(Boolean),line:i+1});
  });
  if(!lines.length)throw new ParseError("empty program");
  return {type:"program",lines};
}
export function format(ast){
  return ast.lines.map(l=>`${l.head}${l.operator?" "+l.operator:""}${l.depth?" @"+l.depth:""}${l.frame?` [${l.frame}]`:""}`).join("\n");
}
