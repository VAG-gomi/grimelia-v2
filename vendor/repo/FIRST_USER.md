# First user kit — Jerusalem v0.50.0

10 minutes, no help first try. Report where you got stuck.

1. Install: `npm install jerusalem-language`
2. Run: `npx jerusalem --run node_modules/jerusalem-language/examples/first-user.jerusalem`
3. Learn: `npx jerusalem --tutorials` then run lesson 01 and 02
4. Start: `npx jerusalem init my-app` then
   `npx jerusalem --run my-app/main.jerusalem`
5. Change one number in my-app/main.jerusalem, run again.
6. Optional native: `npx jerusalem --native my-app/main.jerusalem -o my-app/app`
   then `./my-app/app` (C subset, needs a C compiler)
7. Optional full native runtime (no Node): `npx jerusalem
   --native-full my-app/main.jerusalem -o my-app/app-full`
   then `./my-app/app-full` (NATIVE.md)

GitHub clone instead: `node src/cli.mjs --run examples/first-user.jerusalem`

Stuck report: exact command, exact output, what you expected,
your OS + Node version. That report is the ecosystem's next fix.
