# Standard library

IMPORT std modules written in Jerusalem itself (110 modules, STD_INDEX.md). Imported code may define, never act.

Run: `jerusalem --run tutorials/04-stdlib.jerusalem`

```text
ASL [creator: tutorial]
GOAL [stdlib]
HOLD [delete, spend, send]
IMPORT [math]
IMPORT [lists]
LIST [scores = 70, 85, 92, 60]
PRINT [math.gcd(48, 36)]
PRINT [lists.count_above(scores, 80)]
VERIFY [math.gcd(48, 36) == 12]
REPORT [ledger, proof]
```
