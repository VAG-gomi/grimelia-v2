// Frozen self-host corpus: fixed programs + expected output.
// Changing any entry changes FROZEN_CORPUS_SHA256; update deliberately.
const wrap = body => `ASL [creator: frozen corpus]\nGOAL [self host parity]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
export const FROZEN_CORPUS = [
  {name:"arith-string", expected:[42,"n=42",3.5],
   source:wrap(`SET [x = 6 * 7]\nPRINT [x]\nPRINT ["n=" + x]\nPRINT [7 / 2]\nVERIFY [x == 42]`)},
  {name:"loops-nested", expected:[55,60,11],
   source:wrap(`SET [total = 0]\nLOOP [i from 1 to 10]\nSET [total = total + i]\nEND\nPRINT [total]\nSET [grid = 0]\nLOOP [r from 1 to 4]\nLOOP [c from 1 to 3]\nSET [grid = grid + r * c]\nEND\nEND\nPRINT [grid]\nPRINT [i]`)},
  {name:"when-while", expected:["big",81],
   source:wrap(`SET [n = 3]\nLOOP [while n < 50]\nSET [n = n * 3]\nEND\nWHEN [n > 50]\nPRINT ["big"]\nELSE\nPRINT ["small"]\nEND\nPRINT [n]`)},
  {name:"fn-recursion", expected:[720,610],
   source:wrap(`FN [fact n]\nWHEN [n < 2]\nRETURN [1]\nEND\nSET [r = n * fact(n - 1)]\nRETURN [r]\nEND\nFN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nPRINT [fact(6)]\nPRINT [fib(15)]`)},
  {name:"list-ops", expected:[61,4,9,"1-4-7-9"],
   source:wrap(`LIST [xs = 3, 1, 4]\nPUSH [xs, 7]\nSETAT [xs, 0, 9]\nPRINT [sum(xs) + len(xs) * 10]\nPRINT [len(xs)]\nPRINT [maxlist(xs)]\nPRINT [join(sort(xs), "-")]`)},
  {name:"record-ops", expected:["shop",567],
   source:wrap(`RECORD [item = name: "shop", price: 500, qty: 1]\nSETF [item, qty, 1]\nPRINT [getf(item, "name")]\nPRINT [getf(item, "price") + 67]`)},
  {name:"string-builtins", expected:["JERU",4,"A",65,true],
   source:wrap(`SET [s = "jerusalem"]\nPRINT [upper(substr(s, 0, 4))]\nPRINT [indexof(s, "sal")]\nPRINT [chr(65)]\nPRINT [codeat("A", 0)]\nPRINT [contains(s, "usa") && starts(s, "jer")]`)},
  {name:"logic-compare", expected:[true,false,2,-5],
   source:wrap(`PRINT [3 < 4 && 4 <= 4]\nPRINT [3 == 4 || 5 != 5]\nPRINT [17 % 5]\nPRINT [0 - 5]\nVERIFY [17 % 5 == 2]`)},
];
export const FROZEN_CORPUS_SHA256 =
  "0ad0d0f5bfd5280cd96388208ac28e0f3e2cf7cefc1115193699e4956e9e47bb";
