# Packages and native

Signed packages define, never act: publishPackage/installPackage (PACKAGES.md), first-party sources in packages/. Native: jerusalem --native main.jerusalem -o app (C subset, trusted host). This lesson program is native-subset safe.

Run: `jerusalem --run tutorials/06-packages-native.jerusalem`

```text
ASL [creator: tutorial]
GOAL [native subset]
HOLD [delete, spend, send]
SET [total = 0]
LOOP [i from 1 to 100]
SET [total = total + i]
END
PRINT [total]
VERIFY [total == 5050]
REPORT [ledger, proof]
```
