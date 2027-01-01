import {parse,format} from "./parser.mjs";
import {HEAD_CODES,CODE_HEADS} from "./grammar.mjs";
// Binary face: magic JERU, version, line count, then per line
// head code (uint16), operator byte, depth byte, frame length + utf8.
//
// The decoder fails closed on every corrupt byte class, not only
// bad magic/trailing bytes: an unknown operator or depth byte is an
// error, never silently dropped to "no operator/depth"; truncated
// headers/frames and invalid UTF-8 are clean Errors, never raw
// RangeErrors from Buffer internals. The encoder likewise refuses a
// frame or line count the uint16 fields cannot hold.
const OPS={"":0,"!":1,">":2,"?":3,"~":4,"&":5};
const OP_BY_BYTE=Object.fromEntries(Object.entries(OPS).map(([k,v])=>[v,k]));
const DEPTHS={"":0,N:1,K:2,S:3,J:4};
const DEPTH_BY_BYTE=Object.fromEntries(Object.entries(DEPTHS).map(([k,v])=>[v,k]));
export function encodeBinary(text){
  const {lines}=parse(text);
  if(lines.length>65535)
    throw new Error(`binary face holds at most 65535 lines, got ${lines.length}`);
  const chunks=[Buffer.from("JERU"),Buffer.from([1])];
  const count=Buffer.alloc(2);count.writeUInt16BE(lines.length);chunks.push(count);
  for(const l of lines){
    const frame=Buffer.from(l.frame,"utf8");
    if(frame.length>65535)
      throw new Error(`frame too long for binary face: ${frame.length} bytes (max 65535)`);
    const head=Buffer.alloc(4);
    head.writeUInt16BE(HEAD_CODES[l.head],0);
    head[2]=OPS[l.operator||""];head[3]=DEPTHS[l.depth||""];
    const len=Buffer.alloc(2);len.writeUInt16BE(frame.length);
    chunks.push(head,len,frame);
  }
  return Buffer.concat(chunks);
}
export function decodeBinary(buf){
  if(!(buf instanceof Uint8Array))
    throw new TypeError("decodeBinary needs a Buffer or Uint8Array");
  const bytes=Buffer.isBuffer(buf)?buf:Buffer.from(buf);
  if(bytes.length<7)throw new Error("truncated binary program");
  if(bytes.subarray(0,4).toString()!=="JERU")throw new Error("bad magic");
  if(bytes[4]!==1)throw new Error("bad version");
  const count=bytes.readUInt16BE(5);let off=7;const lines=[];
  const utf8=new TextDecoder("utf-8",{fatal:true});
  for(let i=0;i<count;i++){
    if(off+6>bytes.length)throw new Error("truncated binary program");
    const code=bytes.readUInt16BE(off);
    const head=CODE_HEADS[code];
    if(!head)throw new Error(`unknown head code ${code}`);
    const opByte=bytes[off+2],depthByte=bytes[off+3];
    if(!Object.hasOwn(OP_BY_BYTE,opByte))
      throw new Error(`unknown operator byte ${opByte}`);
    if(!Object.hasOwn(DEPTH_BY_BYTE,depthByte))
      throw new Error(`unknown depth byte ${depthByte}`);
    const operator=OP_BY_BYTE[opByte]||null;
    const depth=DEPTH_BY_BYTE[depthByte]||null;
    const len=bytes.readUInt16BE(off+4);off+=6;
    if(off+len>bytes.length)throw new Error("truncated binary program");
    let frame;
    try{frame=utf8.decode(bytes.subarray(off,off+len));}
    catch{throw new Error("binary frame is not valid UTF-8");}
    off+=len;
    if(["END","ELSE"].includes(head)&&frame)
      throw new Error(`binary ${head} line takes no frame`);
    if(!["END","ELSE"].includes(head)&&!frame.trim())
      throw new Error(`binary ${head} line is missing its frame`);
    lines.push({head,operator,depth,frame});
  }
  if(off!==bytes.length)throw new Error("trailing bytes");
  return format({lines});
}
