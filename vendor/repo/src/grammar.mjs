// GRIM Agent Language v0.1 — reference grammar.
// Roots from WWI-DSL, verbs for agent action, detention from GRIML.
export const ROOTS = ["ASL","JSD","LSN","ATH","BSM","MRK","TNQ","SHK","HRB","ILT","BRZ","HDD","BAD","NZR"];
export const VERBS = ["GOAL","PLAN","ACT","ASK","HOLD","LINK","VERIFY","REPORT","REMEMBER","DELEGATE","STOP"];
// JEPA family verbs: language resembles JEPA architecture itself.
export const JEPA_VERBS = ["CONTEXT","TARGET","PREDICT","ENERGY","ROLLOUT","COST"];
// Programming core: usable language, not only agent lines.
export const PROG_VERBS = ["SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF","IMPORT","INTERFACE"];
export const HEADS = [...ROOTS, ...VERBS, ...JEPA_VERBS, ...PROG_VERBS];
export const OPERATORS = {">":"activates","!":"overrides","?":"tests","&":"holds together",":":"expressed through","~":"trace"};
export const DEPTHS = {N:"surface",K:"self-revealing",S:"context",J:"gathered whole"};
export const SOURCES = ["creator","system","agent","external"];
// One-token head codes (model face), ids 2000+; UCS codes keep 1000-1079.
export const HEAD_CODES = Object.fromEntries(HEADS.map((h,i)=>[h,2000+i]));
export const CODE_HEADS = Object.fromEntries(HEADS.map((h,i)=>[2000+i,h]));
