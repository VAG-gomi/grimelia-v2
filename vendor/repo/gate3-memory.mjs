const store=new Map();
for(let i=0;i<1000000;i++)store.set("unit"+i,"value"+i);
let ok=0;for(let i=0;i<1000000;i++)if(store.get("unit"+i)==="value"+i)ok++;
console.log(`memory recall ${ok}/1000000 = ${ok/10000}%`);
