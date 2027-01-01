import {parse,format} from "./parser.mjs";
import {HEAD_CODES,CODE_HEADS} from "./grammar.mjs";
// Compact model form: every head is ONE token (its head code),
// common frame words are one token each from a fixed dictionary,
// numbers and unknown words stay literal. This is the form a
// JEPA model reads/writes; humans read the text form. Same meaning.
//
// Token grammar (unambiguous, round-trip exact on canonical text):
//   line      := headCode [operator] [depth] frameToken*
//   operator  := ">" | "!" | "?" | "&" | "~"   (only right after head)
//   depth     := "@N" | "@K" | "@S" | "@J"     (only after head/operator)
//   frameToken:= wordCode | phraseCode | literalString | [token, suffix]
// A frame word that would look like an operator/depth in structural
// position is escaped as [word, ""] so the decoder never reinterprets
// frame content as structure. Literal strings stay strings: "3000" is
// a literal, the number 3000 is the word code for "creator" — the
// decoder distinguishes by type, never by key coercion. Quoted
// strings are single frame tokens, spaces inside them included.
// Whitespace between frame words canonicalises to single spaces.
export const WORD_CODES={};
const WORDS=["creator","system","agent","external","task","code","math",
"os","memory","research","writing","data","security","planning",
"translation","testing","design","history","business","science",
"social","health","finance","robotics","language","add","numbers",
"delete","spend","send","ledger","proof","last","contains","echo",
"upper","count","compile","same","answer","unknown","explicit",
"fate","locked","result","file","files","read","write","run","test",
"fix","build","check","report","goal","work","done","true","false"];
WORDS.forEach((w,i)=>WORD_CODES[w]=3000+i);
export const CODE_WORDS=Object.fromEntries(
  Object.entries(WORD_CODES).map(([w,c])=>[c,w]));
// Phrase codes: whole common frames are ONE token. This is dictionary
// compression, same meaning, round-trip exact. Gate 2 road.
export const PHRASE_CODES={};
const PHRASES=["delete, spend, send","ledger, proof","add numbers",
"creator: math task","creator: code task","evidence over surface",
"unknowns stay explicit","finish code work","same answer",
"creator: first user","begin global road","global use not yet proven"];
PHRASES.forEach((p,i)=>PHRASE_CODES[p]=4000+i);
export const CODE_PHRASES=Object.fromEntries(
  Object.entries(PHRASE_CODES).map(([p,c])=>[c,p]));
const OPERATORS=new Set([">","!","?","&","~"]);
const DEPTH_TOKEN=/^@[NKSJ]$/;
// Split a frame into words on whitespace, keeping a quoted string
// (single or double quotes, backslash escapes) inside one word even
// when it contains spaces: PRINT ["meet @N noon"] is one frame word,
// so its contents can never be read back as depth/operator structure.
// A quote only opens a string where an expression could start one
// (start of word or after =(:,+-*/<>!&|), so prose apostrophes
// (GOAL [don't stop]) do not swallow the rest of the frame.
function frameWords(frame){
  const words=[];let cur="",quote=null;
  for(let i=0;i<frame.length;i++){
    const c=frame[i];
    if(quote){
      cur+=c;
      if(c==="\\"&&i+1<frame.length)cur+=frame[++i];
      else if(c===quote)quote=null;
      continue;
    }
    if((c==='"'||c==="'")&&
       (cur===""||"=(:,+-*/<>!&|".includes(cur.at(-1)))){
      quote=c;cur+=c;continue;
    }
    if(/\s/.test(c)){if(cur){words.push(cur);cur="";}continue;}
    cur+=c;
  }
  if(cur)words.push(cur);
  return words;
}
export function encodeCompact(text){
  const {lines}=parse(text);const tokens=[];
  for(const l of lines){
    tokens.push(HEAD_CODES[l.head]);
    if(l.operator)tokens.push(l.operator);
    if(l.depth)tokens.push("@"+l.depth);
    if(!l.frame)continue;
    if(PHRASE_CODES[l.frame]!==undefined){tokens.push(PHRASE_CODES[l.frame]);continue;}
    for(const w of frameWords(l.frame)){
      // Frame content that looks like structure is escaped, wherever
      // it sits: [">", ""] can only be read back as the literal word.
      if(OPERATORS.has(w)||DEPTH_TOKEN.test(w)){tokens.push([w,""]);continue;}
      const clean=w.replace(/[:,]$/,"");
      const suffix=w.slice(clean.length);
      const code=Object.hasOwn(WORD_CODES,clean)?WORD_CODES[clean]:clean;
      tokens.push(suffix?[code,suffix]:code);
    }
  }
  return tokens;
}
export function decodeCompact(tokens){
  if(!Array.isArray(tokens)||tokens.length===0)
    throw new Error("compact tokens must be a non-empty array");
  const lines=[];let cur=null;
  // Structural position: operator/depth are only read immediately
  // after a head code (operator first, then depth). Everywhere else
  // a string token is literal frame content.
  let stage="head"; // head -> operatorOrDepth -> depthOrFrame -> frame
  const wordOf=(t)=>{
    if(typeof t==="number"){
      if(Object.hasOwn(CODE_PHRASES,t))return CODE_PHRASES[t];
      if(Object.hasOwn(CODE_WORDS,t))return CODE_WORDS[t];
      throw new Error(`unknown compact code ${t}`);
    }
    if(typeof t==="string")return t;
    if(Array.isArray(t)){
      if(t.length!==2||typeof t[1]!=="string"||
         !["",":",","," =="].includes(t[1]))
        throw new Error("bad compact word token");
      // " ==" suffix is accepted only to read pre-fix streams, where
      // a word before == was merged with it; the encoder no longer
      // merges, so a leading == can no longer eat the previous line.
      if(typeof t[0]==="number"){
        if(!Object.hasOwn(CODE_WORDS,t[0]))
          throw new Error(`unknown compact code ${t[0]}`);
        return CODE_WORDS[t[0]]+t[1];
      }
      if(typeof t[0]==="string")return t[0]+t[1];
      throw new Error("bad compact word token");
    }
    throw new Error(`bad compact token ${t===null?"null":typeof t}`);
  };
  for(const t of tokens){
    if(typeof t==="number"&&Object.hasOwn(CODE_HEADS,t)){
      if(cur)lines.push(cur);
      cur={head:CODE_HEADS[t],operator:null,depth:null,words:[]};
      stage="operatorOrDepth";continue;
    }
    if(!cur)throw new Error("compact token outside line");
    if(stage==="operatorOrDepth"&&typeof t==="string"&&OPERATORS.has(t)){
      cur.operator=t;stage="depthOrFrame";continue;
    }
    if((stage==="operatorOrDepth"||stage==="depthOrFrame")&&
       typeof t==="string"&&DEPTH_TOKEN.test(t)){
      cur.depth=t[1];stage="frame";continue;
    }
    stage="frame";
    cur.words.push(wordOf(t));
  }
  if(cur)lines.push(cur);
  for(const l of lines){
    const frame=l.words.join(" ");
    if(["END","ELSE"].includes(l.head)&&frame)
      throw new Error(`compact ${l.head} line takes no frame`);
    if(!["END","ELSE"].includes(l.head)&&!frame)
      throw new Error(`compact ${l.head} line is missing its frame`);
  }
  return format({lines:lines.map((l,i)=>({line:i+1,head:l.head,
    operator:l.operator,depth:l.depth,frame:l.words.join(" ")}))});
}
export function compactTokenCount(text){return encodeCompact(text).length;}
