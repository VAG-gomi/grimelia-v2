# Compute: SET LOOP FN

Variables, counted loops, functions and recursion. WHEN/ELSE branches; RETURN leaves a function.

Run: `jerusalem --run tutorials/02-compute.jerusalem`

```text
ASL [creator: tutorial]
GOAL [compute]
HOLD [delete, spend, send]
FN [fib n]
WHEN [n < 2]
RETURN [n]
END
RETURN [fib(n - 1) + fib(n - 2)]
END
SET [total = 0]
LOOP [i from 1 to 10]
SET [total = total + i]
END
PRINT [total]
PRINT [fib(15)]
VERIFY [total == 55]
REPORT [ledger, proof]
```
