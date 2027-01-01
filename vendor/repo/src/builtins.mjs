// Jerusalem standard builtins: one definition, interpreter and
// codegen must agree. BUILTIN_JS is the same table as JS source.
// Builtins are initial bindings in the single namespace: a user
// FN/SET with the same name shadows the builtin (later definition
// wins), and calling a shadowed non-function fails. Arity is exact
// everywhere (BUILTIN_ARITY); extra/missing args never silently drop.
// Numeric builtins coerce with Number() (sum of strings is NaN, the
// established B-06 semantics); list builtins require a list.
const needList = (list, name) => {
  if (!Array.isArray(list)) throw new Error(`${name} needs a list`);
  return list;
};
// A1: string builtins coerce scalars only. A FN/list/record must never
// stringify to host source (which differs per backend) or "[object
// Object]"; reject with one canonical message on every backend.
const typeName = v => v === null ? "null" : Array.isArray(v) ? "list" : typeof v;
const needStr = (v, name) => {
  if (["string", "number", "boolean"].includes(typeof v)) return String(v);
  throw new Error(`${name} needs a string, got ${typeName(v)}`);
};
const toJson = x => {
  let out;
  try {
    out = JSON.stringify(x, (k, v) => {
      if (typeof v === "function")
        throw new Error("tojson needs a JSON value, got function");
      return v;
    });
  } catch (e) {
    if (e.message.startsWith("tojson")) throw e;
    throw new Error("tojson needs a JSON-serializable value");
  }
  if (out === undefined) throw new Error("tojson needs a JSON value, got undefined");
  return out;
};
export const BUILTINS = {
  get: (arr, idx) => {
    needList(arr, "get");
    if (!Number.isInteger(idx) || idx < 0 || idx >= arr.length)
      throw new Error(`index ${idx} out of bounds len ${arr.length}`);
    return arr[idx];
  },
  len: arr => needList(arr, "len").length,
  sum: arr => needList(arr, "sum").reduce((a, x) => a + Number(x), 0),
  getf: (obj, field) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj))
      throw new Error("getf needs a record");
    if (!Object.prototype.hasOwnProperty.call(obj, field))
      throw new Error(`no field ${field}`);
    return obj[field];
  },
  abs: x => Math.abs(Number(x)),
  min: (a, b) => Math.min(Number(a), Number(b)),
  max: (a, b) => Math.max(Number(a), Number(b)),
  sqrt: x => { if (Number(x) < 0) throw new Error("sqrt of negative"); return Math.sqrt(Number(x)); },
  floor: x => Math.floor(Number(x)),
  ceil: x => Math.ceil(Number(x)),
  round: x => Math.round(Number(x)),
  pow: (a, b) => Math.pow(Number(a), Number(b)),
  upper: s => needStr(s, "upper").toUpperCase(),
  lower: s => needStr(s, "lower").toLowerCase(),
  trim: s => needStr(s, "trim").trim(),
  tlen: s => needStr(s, "tlen").length,
  contains: (s, part) => needStr(s, "contains").includes(needStr(part, "contains")),
  starts: (s, part) => needStr(s, "starts").startsWith(needStr(part, "starts")),
  ends: (s, part) => needStr(s, "ends").endsWith(needStr(part, "ends")),
  split: (s, sep) => needStr(s, "split").split(needStr(sep, "split")),
  join: (list, sep) => needList(list, "join").map(x => needStr(x, "join")).join(needStr(sep, "join")),
  reverse: list => [...needList(list, "reverse")].reverse(),
  sort: list => [...needList(list, "sort")].sort((a, b) => Number(a) - Number(b)),
  avg: list => needList(list, "avg").reduce((a, x) => a + Number(x), 0) / list.length,
  maxlist: list => Math.max(...needList(list, "maxlist").map(Number)),
  minlist: list => Math.min(...needList(list, "minlist").map(Number)),
  tojson: x => toJson(x),
  fromjson: s => JSON.parse(needStr(s, "fromjson")),
  substr: (s, a, b) => needStr(s, "substr").slice(a, b),
  indexof: (s, part) => needStr(s, "indexof").indexOf(needStr(part, "indexof")),
  charat: (s, i) => needStr(s, "charat").charAt(i),
  chr: n => String.fromCharCode(n),
  codeat: (s, i) => needStr(s, "codeat").charCodeAt(i),
};
export const BUILTIN_ARITY = Object.fromEntries(
  Object.entries(BUILTINS).map(([k, f]) => [k, f.length]));
export const BUILTIN_JS_PRELUDE = `const __needList=(l,n)=>{if(!Array.isArray(l))throw new Error(n+" needs a list");return l;};
const __tn2=v=>v===null?"null":Array.isArray(v)?"list":typeof v;
const __str=(v,n)=>{if(["string","number","boolean"].includes(typeof v))return String(v);throw new Error(n+" needs a string, got "+__tn2(v));};
const __tojson=x=>{let o;try{o=JSON.stringify(x,(k,v)=>{if(typeof v==="function")throw new Error("tojson needs a JSON value, got function");return v;});}catch(e){if(e.message.startsWith("tojson"))throw e;throw new Error("tojson needs a JSON-serializable value");}if(o===undefined)throw new Error("tojson needs a JSON value, got undefined");return o;};`;
// Per-builtin JS source so codegen can emit only the builtins a
// program actually references (cold compile cost); BUILTIN_JS is
// the full table composed from the same entries, never divergent.
export const BUILTIN_JS_ENTRIES = {
get:`(a,i)=>{__needList(a,"get");if(!Number.isInteger(i)||i<0||i>=a.length)throw new Error("index "+i+" out of bounds len "+a.length);return a[i];}`,
len:`a=>__needList(a,"len").length`,
sum:`a=>__needList(a,"sum").reduce((x,y)=>x+Number(y),0)`,
getf:`(o,f)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("getf needs a record");if(!Object.prototype.hasOwnProperty.call(o,f))throw new Error("no field "+f);return o[f];}`,
abs:`x=>Math.abs(Number(x))`,min:`(a,b)=>Math.min(Number(a),Number(b))`,
max:`(a,b)=>Math.max(Number(a),Number(b))`,
sqrt:`x=>{if(Number(x)<0)throw new Error("sqrt of negative");return Math.sqrt(Number(x));}`,
floor:`x=>Math.floor(Number(x))`,ceil:`x=>Math.ceil(Number(x))`,
round:`x=>Math.round(Number(x))`,pow:`(a,b)=>Math.pow(Number(a),Number(b))`,
upper:`s=>__str(s,"upper").toUpperCase()`,lower:`s=>__str(s,"lower").toLowerCase()`,
trim:`s=>__str(s,"trim").trim()`,tlen:`s=>__str(s,"tlen").length`,
contains:`(s,p)=>__str(s,"contains").includes(__str(p,"contains"))`,
starts:`(s,p)=>__str(s,"starts").startsWith(__str(p,"starts"))`,
ends:`(s,p)=>__str(s,"ends").endsWith(__str(p,"ends"))`,
split:`(s,sep)=>__str(s,"split").split(__str(sep,"split"))`,
join:`(l,sep)=>__needList(l,"join").map(x=>__str(x,"join")).join(__str(sep,"join"))`,
reverse:`l=>[...__needList(l,"reverse")].reverse()`,
sort:`l=>[...__needList(l,"sort")].sort((a,b)=>Number(a)-Number(b))`,
substr:`(s,a,b)=>__str(s,"substr").slice(a,b)`,indexof:`(s,p)=>__str(s,"indexof").indexOf(__str(p,"indexof"))`,
charat:`(s,i)=>__str(s,"charat").charAt(i)`,chr:`n=>String.fromCharCode(n)`,
codeat:`(s,i)=>__str(s,"codeat").charCodeAt(i)`,
avg:`l=>__needList(l,"avg").reduce((a,x)=>a+Number(x),0)/l.length`,
maxlist:`l=>Math.max(...__needList(l,"maxlist").map(Number))`,
minlist:`l=>Math.min(...__needList(l,"minlist").map(Number))`,
tojson:`x=>__tojson(x)`,fromjson:`s=>JSON.parse(__str(s,"fromjson"))`};
export const BUILTIN_JS = BUILTIN_JS_PRELUDE + "\nconst __b={\n" +
  Object.entries(BUILTIN_JS_ENTRIES).map(([k,v])=>k+":"+v).join(",\n") + "};";
