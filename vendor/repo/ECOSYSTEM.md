# Jerusalem ecosystem — v0.50.0

Inside ecosystem (shipped, tested):
- Language core + std 110 modules (STD_INDEX.md)
- Start: `jerusalem init <dir>` scaffold (main.jerusalem,
  jerusalem.json, README, packages/), refuses non-empty dirs
- Learn: tutorials/ six runnable lessons (`jerusalem --tutorials`),
  examples/cookbook/ verified programs (`jerusalem --examples`),
  TUTORIAL.md / ADVANCED_TUTORIAL.md
- Packages: signed publish/install/registry, dependency ranges,
  cannot-act detention (PACKAGES.md); first-party sources in
  packages/greet and packages/shopmath, publish->install->IMPORT
  proven by test
- Native: `jerusalem --native main.jerusalem -o app` (C subset,
  trusted host, overwrite refused without --force);
  full native runtime v0.47: `jerusalem --build-runtime -o
  jerusalem-native` (own executable, no Node) and
  `jerusalem --native-full main.jerusalem -o app` standalone
  embedded program+imports; native compiler v0.48:
  `jerusalem --build-compiler -o jerusalem-compiler`
  (Jerusalem-written compiler, bootstrap byte-identical,
  NATIVE.md)
- Host: HTTPS/accounts, file DB/SQL-like, UI escaping, ML
  tree/forest/MLP/metrics, real shop app, MCP client/server,
  browser build, editor syntax, LSP core, formatter/linter/REPL/
  debugger/doctor
- Speed: cache/predict ~50-100ns hits, native-batch, parallel

Outside ecosystem (cannot be faked, UNKNOWN until real):
outside users, third-party packages, hosted registry at scale,
production trust, jobs. First step: FIRST_USER.md.
