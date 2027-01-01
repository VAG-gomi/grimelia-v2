# Jerusalem as a usable programming language

Create and do programming in Jerusalem itself:
  SET [x = 20 + 22]              variables + safe expressions
  PRINT [x]                      output
  WHEN [x > 40] ... ELSE ... END conditional
  LOOP [i from 1 to 10] ... END  counted loop
  LOOP [while n < 100] ... END   while loop
  FN [fib n] ... RETURN [n] END  functions, recursion, lexical scope
Expressions: + - * / %, comparisons, && || !, strings, calls. No eval,
no host access; unknown variable and division by zero fail closed.
Step cap stops infinite loops. Detention/JEPA/agent lines share the same
program: compute, predict, act, verify, prove in one grammar.

Example: examples/program.jerusalem
Run: node src/cli.mjs --run examples/program.jerusalem
Proof output: sum and fib correct / 55 / 610, trace valid.

Arrays v0.9: LIST [scores = 10, 20, 30], PUSH, SETAT, get/len/sum,
bounds checked in interpreter and codegen.
Modules v0.9: MODULE [math] ... FN ... END, call math.square(9);
same function name can live in two modules.
Example: examples/arrays-modules.jerusalem (95, 4, 20, 81, 27)
Objects v0.12: RECORD [person = name: "Aure", age: 30], SETF, getf.
File imports v0.12: IMPORT [mathlib] loads mathlib.jerusalem from a
detention-safe importDir; imported code cannot ACT/DELEGATE/ASK,
cycles refused. Example examples/objects-imports.jerusalem.
Honest limits: codegen covers programming
core, interpreter remains truth for agent/JEPA lines.
