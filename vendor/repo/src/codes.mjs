import {HEAD_CODES,CODE_HEADS} from "./grammar.mjs";
// Model face: each head is one token id. Frames stay text in v0.1 (honest limit).
export function encodeHeads(ast){return ast.lines.map(l=>HEAD_CODES[l.head]);}
export function decodeHeads(ids){return ids.map(id=>{
  const h=CODE_HEADS[id]; if(!h)throw new Error(`unknown head code ${id}`); return h;});}
