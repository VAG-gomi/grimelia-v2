import {parse} from "./parser.mjs";
import {parseExpr} from "./expr.mjs";
// Bounded static type checker: infers literal/variable types, flags
// arithmetic on non-numbers and type-changing reassignment, plus
// generics/classes-lite annotations checked statically:
//   SET [x: number = 1]  LIST [xs: number = 1, 2]  PUSH [xs, "s"] (error)
//   RECORD [p = age: 30]  SETF [p, age, "old"] (error, fixed shape)
//   INTERFACE [Shape = area: number, name: string]
//   INTERFACE [Named extends Shape = label: string]  (extends merges fields)
//   RECORD [p: Shape = area: 30, name: "x"]  (conformance checked)
// Checker-level only: no runtime classes/methods/full inference —
// unknown stays unknown.
// A11: expression types come from the real expression AST, not
// regexes: exponent/.5 literals are numbers, string concatenation
// ("a" + 1) is a string, identifiers inside string literals are
// not variables, and arithmetic on known non-numbers is flagged.
const BUILTIN_RETURN={len:"number",sum:"number",abs:"number",min:"number",
  max:"number",sqrt:"number",floor:"number",ceil:"number",round:"number",
  pow:"number",upper:"string",lower:"string",trim:"string",tlen:"number",
  contains:"bool",starts:"bool",ends:"bool",split:"list",join:"string",
  reverse:"list",sort:"list",avg:"number",maxlist:"number",
  minlist:"number",tojson:"string",substr:"string",indexof:"number",
  charat:"string",chr:"string",codeat:"number"};
const splitTop=s=>{const out=[];let d=0,cur="",q=null;
  for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
    if(c==='"'||c==="'"){q=c;cur+=c;continue;}
    if(c==="(")d++;if(c===")")d--;
    if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
  out.push(cur.trim());return out;};
export function checkTypes(text){
  const errors=[],interfaces={};
  let types={},elem={},shapes={};
  let lines; try{lines=parse(text).lines;}catch(e){return {ok:false,types,errors:[e.message]};}
  // A11: FN bodies are scoped. SET/LIST/RECORD inside a FN declare
  // locals (interpreter frame-local writes) and must not pollute
  // or be checked against global types; PUSH/SETF mutate captured
  // values, so inherited elem/shape checks still apply there.
  const blockStack=[],fnStack=[];
  const declareLocal=name=>{
    const fn=fnStack[fnStack.length-1];
    if(fn&&!fn.locals.has(name)){
      fn.locals.add(name);
      delete types[name];delete elem[name];delete shapes[name];
    }
  };
  const typeOf=expr=>{
    let ast;try{ast=parseExpr(String(expr).trim());}catch{return "unknown";}
    const walk=n=>{
      if("lit"in n)return typeof n.lit==="boolean"?"bool":typeof n.lit;
      if(n.var)return types[n.var]||"unknown";
      if(n.field){
        if(n.field.var&&shapes[n.field.var]?.[n.name])
          return shapes[n.field.var][n.name];
        walk(n.field);return "unknown";
      }
      if(n.call){
        const argTypes=n.args.map(walk);
        if(n.call.var&&n.name==="get"&&elem[n.call.var])return elem[n.call.var];
        if(n.name==="getf"&&n.args[0]?.var&&"lit"in (n.args[1]||{}))
          return shapes[n.args[0].var]?.[n.args[1].lit]||"unknown";
        return BUILTIN_RETURN[n.name]||"unknown";
      }
      if(n.op==="neg"){
        const t=walk(n.l);
        if(t!=="unknown"&&t!=="number")
          errors.push(`${t} used in arithmetic`);
        return "number";
      }
      if(n.op==="not"){walk(n.l);return "bool";}
      if(n.op==="&&"||n.op==="||"){walk(n.l);walk(n.r);return "bool";}
      const lt=walk(n.l),rt=walk(n.r);
      if(["==","!=","<",">","<=",">="].includes(n.op))return "bool";
      if(n.op==="+"){
        // Spec: + concatenates when either side is a string and
        // the other is string/number/bool; otherwise numbers add.
        if(lt==="string"||rt==="string"){
          const other=lt==="string"?rt:lt;
          if(["list","record"].includes(other)){
            errors.push(`string + ${other} is not concatenation`);
            return "unknown";
          }
          return "string";
        }
        if(lt==="number"&&rt==="number")return "number";
        if(lt!=="unknown"&&lt!=="number")
          errors.push(`${lt} used in arithmetic`);
        if(rt!=="unknown"&&rt!=="number")
          errors.push(`${rt} used in arithmetic`);
        return lt==="unknown"||rt==="unknown"?"unknown":"number";
      }
      // - * / % : numbers only
      if(lt!=="unknown"&&lt!=="number")
        errors.push(`${lt} used in arithmetic`);
      if(rt!=="unknown"&&rt!=="number")
        errors.push(`${rt} used in arithmetic`);
      return "number";
    };
    return walk(ast);
  };
  for(const l of lines){
    if(l.head==="FN"){
      const parts=l.frame.trim().split(/\s+/);
      fnStack.push({saved:{types,elem,shapes},locals:new Set(parts.slice(1))});
      types={...types};elem={...elem};shapes={...shapes};
      for(const param of parts.slice(1)){
        delete types[param];delete elem[param];delete shapes[param];}
      blockStack.push("FN");continue;
    }
    if(["WHEN","LOOP","MODULE"].includes(l.head))blockStack.push(l.head);
    if(l.head==="END"){
      const open=blockStack.pop();
      if(open==="FN"){
        const fn=fnStack.pop();
        types=fn.saved.types;elem=fn.saved.elem;shapes=fn.saved.shapes;
      }
      continue;
    }
    if(l.head==="LOOP"){
      const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);
      if(m){declareLocal(m[1]);if(!types[m[1]])types[m[1]]="number";}
    }
    if(l.head==="SET"){const m=l.frame.match(/^(\w+)(?:\s*:\s*([\w<>]+))?\s*=\s*(.+)$/);if(!m)continue;
      const t=typeOf(m[3]);declareLocal(m[1]);
      if(m[2]){const ann=m[2].match(/^list<(.+)>$/)?"list":m[2];
        if(t!=="unknown"&&ann!==t)errors.push(`${m[1]} annotated ${m[2]}, assigned ${t}`);
        // An annotation declares the type once: re-annotating with a
        // different type is a type-changing reassignment, not a fresh
        // declaration that silently overwrites the old type.
        if(types[m[1]]&&types[m[1]]!==ann){
          errors.push(`${m[1]} changes type ${types[m[1]]} -> ${ann}`);
          continue;}
        const g=m[2].match(/^list<(.+)>$/);
        if(g&&elem[m[1]]&&elem[m[1]]!==g[1]){
          errors.push(`${m[1]} changes type list<${elem[m[1]]}> -> list<${g[1]}>`);
          continue;}
        if(g)elem[m[1]]=g[1];
        types[m[1]]=ann;continue;}
      if(types[m[1]]&&t!=="unknown"&&types[m[1]]!==t)
        errors.push(`${m[1]} changes type ${types[m[1]]} -> ${t}`);
      else if(t!=="unknown")types[m[1]]=t;}
    if(l.head==="LIST"){const m=l.frame.match(/^(\w+)(?:\s*:\s*(\w+))?\s*=\s*(.*)$/);
      if(m){
        const items=m[3].trim()?splitTop(m[3]):[];
        const itemTypes=items.map(v=>typeOf(v));
        declareLocal(m[1]);
        if(types[m[1]]&&types[m[1]]!=="list")
          errors.push(`${m[1]} changes type ${types[m[1]]} -> list`);
        else types[m[1]]="list";
        if(m[2]&&elem[m[1]]&&elem[m[1]]!==m[2])
          errors.push(`${m[1]} changes type list<${elem[m[1]]}> -> list<${m[2]}>`);
        else if(m[2])elem[m[1]]=m[2];
        const want=elem[m[1]];
        if(want)items.forEach((v,i)=>{const t=itemTypes[i];
          if(t!=="unknown"&&t!==want)
            errors.push(`${m[1]} is list<${want}>, element ${v} is ${t}`);});}}
    if(l.head==="PUSH"){const m=l.frame.match(/^(\w+)\s*,\s*(.+)$/);
      if(m&&elem[m[1]]){const t=typeOf(m[2]);
        if(t!=="unknown"&&t!==elem[m[1]])errors.push(`push ${t} into list<${elem[m[1]]}> ${m[1]}`);}}
    if(l.head==="INTERFACE"){const m=l.frame.match(/^(\w+)(?:\s+extends\s+(\w+))?\s*=\s*(.+)$/);
      if(!m)errors.push(`bad INTERFACE declaration: ${l.frame}`);
      else{interfaces[m[1]]={};
        if(m[2]){if(!interfaces[m[2]])errors.push(`${m[1]} extends unknown interface ${m[2]}`);
          else Object.assign(interfaces[m[1]],interfaces[m[2]]);}
        for(const f of m[3].split(",")){const fm=f.match(/^\s*(\w+)\s*:\s*(\w+)\s*$/);
          if(fm)interfaces[m[1]][fm[1]]=fm[2];
          else errors.push(`bad interface field: ${f.trim()}`);}}}
    if(l.head==="RECORD"){const m=l.frame.match(/^(\w+)(?:\s*:\s*(\w+))?\s*=\s*(.*)$/);
      if(m){
        const shape={};
        for(const f of m[3].trim()?splitTop(m[3]):[]){
          const fm=f.match(/^\s*(\w+)\s*:\s*(.+)$/);
          if(fm)shape[fm[1]]=typeOf(fm[2]);}
        declareLocal(m[1]);
        if(types[m[1]]&&types[m[1]]!=="record")
          errors.push(`${m[1]} changes type ${types[m[1]]} -> record`);
        else types[m[1]]="record";
        let finalShape=shape;
        if(m[2]){const want=interfaces[m[2]];
          if(!want)errors.push(`${m[1]} annotated unknown interface ${m[2]}`);
          else{
            for(const [field,t] of Object.entries(want)){
              if(!(field in shape))errors.push(`${m[1]} missing ${m[2]}.${field}`);
              else if(shape[field]!=="unknown"&&shape[field]!==t)
                errors.push(`${m[1]}.${field} is ${shape[field]}, interface ${m[2]} wants ${t}`);}
            for(const field of Object.keys(shape))
              if(!(field in want))errors.push(`${m[1]}.${field} not in interface ${m[2]}`);
            finalShape={...want};}}
        // Fixed shape: redeclaring with a different shape is an error,
        // and the original shape stays in force for later SETF checks.
        const prev=shapes[m[1]];
        if(prev&&(Object.keys(prev).length!==Object.keys(finalShape).length||
            Object.entries(finalShape).some(([f,t])=>prev[f]&&t!=="unknown"&&prev[f]!==t)))
          errors.push(`${m[1]} changes record shape`);
        else shapes[m[1]]=finalShape;}}
    if(l.head==="SETF"){const m=l.frame.match(/^(\w+)\s*,\s*(\w+)\s*,\s*(.+)$/);
      if(m&&shapes[m[1]]){const want=shapes[m[1]][m[2]];
        if(!want)errors.push(`${m[1]} has no field ${m[2]} (fixed shape)`);
        else{const t=typeOf(m[3]);if(t!=="unknown"&&t!==want)
          errors.push(`${m[1]}.${m[2]} is ${want}, assigned ${t}`);}}}
    if(l.head==="VERIFY")typeOf(l.frame);
  }
  return {ok:errors.length===0,types,elem,shapes,interfaces,errors};
}
