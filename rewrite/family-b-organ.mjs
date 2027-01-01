const stop=new Set("the a an and or of to in on at for with by from as is was were be been it its this that".split(" "));
const stem=w=>w.replace(/(ing|edly|ed|es|s)$/,"");
const toks=s=>new Set((s.toLowerCase().match(/[a-z]+/g)||[]).filter(w=>w.length>3&&!stop.has(w)).map(stem));
export function familyB({word,context,sense}){
  if(!word||!context||!sense) return "hold";
  const c=toks(context), s=toks(sense);
  const overlap=[...s].filter(w=>c.has(w)&&w!==stem(word.toLowerCase())).length;
  const uncertain=/\b(maybe|perhaps|unknown|unclear|either|or)\b/i.test(context);
  if(uncertain) return "hold";
  return overlap>=1?"decide":"hold";
}
export function agreeFamilyAB(a,b){return a==="decide"&&b==="decide"?"decide":"hold";}
