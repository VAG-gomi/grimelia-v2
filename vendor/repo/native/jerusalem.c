/* Jerusalem native runtime + compiler driver (v0.48): own
 * executable, no Node.
 *
 * A C interpreter for the Jerusalem language mirroring the JS
 * reference runtime (src/runtime.mjs) observable semantics:
 * ASL source gate, HOLD detention at the capability boundary,
 * programming core (SET/WHEN/ELSE/LOOP/FN/RETURN/PRINT, lists,
 * records, modules, declaration-only imports), all 35 builtins,
 * REMEMBER/LINK memory, VERIFY, hash-chained trace proof
 * (SHA-256, same chain formula as JS: proof values match the
 * JS runtime for the same program).
 *
 * Build:  cc -O2 -std=c11 -o jerusalem-native native/jerusalem.c -lm
 * Standalone program binary: generated C defines
 * JERUSALEM_EMBEDDED + embedded source/imports, then includes
 * this file (see src/native.mjs buildNativeProgram).
 *
 * Honest bounds: arena allocation (memory grows with total
 * allocations, freed at exit; no GC), ACT tools are the built-in
 * classified demo/file tools only (host-registered JS tools and
 * JEPA verbs fail closed), upper/lower fold ASCII + Latin-1,
 * string unit operations follow UTF-16 code units over UTF-8
 * storage, call depth capped, fromjson error text differs.
 * Strong autonomy / production trust remain UNKNOWN.
 */
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include <math.h>
#include <stdint.h>
#include <limits.h>
#include <unistd.h>
#include <dirent.h>
#include <sys/stat.h>
#include <setjmp.h>

/* ---------- arena: every allocation registered, freed at exit ---------- */
typedef struct ArenaNode { void *p; struct ArenaNode *next; } ArenaNode;
static ArenaNode *arena_head = NULL;
/* arena has no GC: cap total bytes so allocation bombs fail
 * closed (FAIL) instead of OOM-killing the process */
static size_t g_arena_bytes = 0;
static size_t ARENA_CAP = (size_t)512 * 1024 * 1024;
static jmp_buf g_arena_jmp;
static int g_arena_jmp_armed = 0;
static int g_memory_cap_hit = 0;
static void arena_charge(size_t n) {
  g_arena_bytes += n;
  if (g_arena_bytes > ARENA_CAP) {
    if (g_arena_jmp_armed) longjmp(g_arena_jmp, 1);
    fprintf(stderr, "error: native memory cap exceeded\n");
    exit(1);
  }
}
static void arena_free_all(void) {
  while (arena_head) { ArenaNode *n = arena_head; arena_head = n->next; free(n->p); free(n); }
}
#ifdef JERUSALEM_ARENA_STRICT
/* per-allocation malloc: ASan sees every overflow (hunt builds) */
static void *aalloc(size_t n) {
  arena_charge(n ? n : 1);
  void *p = calloc(1, n ? n : 1);
  if (!p) { fprintf(stderr, "out of memory\n"); exit(1); }
  ArenaNode *node = malloc(sizeof(ArenaNode));
  if (!node) { fprintf(stderr, "out of memory\n"); exit(1); }
  node->p = p; node->next = arena_head; arena_head = node;
  return p;
}
#else
/* block bump arena: interpreter hot path allocates per line;
 * per-alloc malloc made loop100k allocation-bound */
static char *arena_block = NULL;
static size_t arena_used = 0, arena_cap = 0;
static void *aalloc(size_t n) {
  arena_charge(n ? n : 1);
  n = (n + 15) & ~(size_t)15;
  if (n > (1u << 20)) {
    void *p = calloc(1, n);
    if (!p) { fprintf(stderr, "out of memory\n"); exit(1); }
    ArenaNode *node = malloc(sizeof(ArenaNode));
    if (!node) { fprintf(stderr, "out of memory\n"); exit(1); }
    node->p = p; node->next = arena_head; arena_head = node;
    return p;
  }
  if (arena_used + n > arena_cap) {
    arena_cap = 1u << 20;
    arena_block = malloc(arena_cap);
    if (!arena_block) { fprintf(stderr, "out of memory\n"); exit(1); }
    ArenaNode *node = malloc(sizeof(ArenaNode));
    if (!node) { fprintf(stderr, "out of memory\n"); exit(1); }
    node->p = arena_block; node->next = arena_head; arena_head = node;
    arena_used = 0;
  }
  void *p = arena_block + arena_used;
  arena_used += n;
  memset(p, 0, n);
  return p;
}
#endif
static char *astrndup(const char *s, size_t n) {
  char *p = aalloc(n + 1); memcpy(p, s, n); p[n] = 0; return p;
}
static char *astrdup(const char *s) { return astrndup(s, strlen(s)); }
static char *astrcat(const char *a, const char *b) {
  size_t la = strlen(a), lb = strlen(b);
  char *p = aalloc(la + lb + 1); memcpy(p, a, la); memcpy(p + la, b, lb + 1); return p;
}

/* ---------- growable string buffer (arena-backed) ---------- */
typedef struct { char *buf; size_t len, cap; } StrBuf;
static void sb_init(StrBuf *sb) { sb->cap = 64; sb->len = 0; sb->buf = aalloc(sb->cap); sb->buf[0] = 0; }
static void sb_putn(StrBuf *sb, const char *s, size_t n) {
  if (sb->len + n + 1 > sb->cap) {
    size_t cap = sb->cap;
    while (sb->len + n + 1 > cap) cap *= 2;
    char *nb = aalloc(cap); memcpy(nb, sb->buf, sb->len + 1);
    sb->buf = nb; sb->cap = cap;
  }
  memcpy(sb->buf + sb->len, s, n); sb->len += n; sb->buf[sb->len] = 0;
}
static void sb_puts(StrBuf *sb, const char *s) { sb_putn(sb, s, strlen(s)); }
static void sb_putc(StrBuf *sb, char c) { sb_putn(sb, &c, 1); }

/* ---------- SHA-256 (proof chain) ---------- */
typedef struct { uint32_t h[8]; uint64_t len; unsigned char buf[64]; size_t buflen; } Sha256;
static const uint32_t SHA_K[64] = {
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
#define ROR(x,n) (((x) >> (n)) | ((x) << (32 - (n))))
static void sha_block(Sha256 *s, const unsigned char *p) {
  uint32_t w[64];
  for (int i = 0; i < 16; i++)
    w[i] = ((uint32_t)p[i*4] << 24) | ((uint32_t)p[i*4+1] << 16) | ((uint32_t)p[i*4+2] << 8) | p[i*4+3];
  for (int i = 16; i < 64; i++) {
    uint32_t s0 = ROR(w[i-15],7) ^ ROR(w[i-15],18) ^ (w[i-15] >> 3);
    uint32_t s1 = ROR(w[i-2],17) ^ ROR(w[i-2],19) ^ (w[i-2] >> 10);
    w[i] = w[i-16] + s0 + w[i-7] + s1;
  }
  uint32_t a=s->h[0],b=s->h[1],c=s->h[2],d=s->h[3],e=s->h[4],f=s->h[5],g=s->h[6],h=s->h[7];
  for (int i = 0; i < 64; i++) {
    uint32_t S1 = ROR(e,6) ^ ROR(e,11) ^ ROR(e,25);
    uint32_t ch = (e & f) ^ (~e & g);
    uint32_t t1 = h + S1 + ch + SHA_K[i] + w[i];
    uint32_t S0 = ROR(a,2) ^ ROR(a,13) ^ ROR(a,22);
    uint32_t mj = (a & b) ^ (a & c) ^ (b & c);
    uint32_t t2 = S0 + mj;
    h=g; g=f; f=e; e=d+t1; d=c; c=b; b=a; a=t1+t2;
  }
  s->h[0]+=a; s->h[1]+=b; s->h[2]+=c; s->h[3]+=d;
  s->h[4]+=e; s->h[5]+=f; s->h[6]+=g; s->h[7]+=h;
}
static void sha_init(Sha256 *s) {
  static const uint32_t H0[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,
                                 0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
  memcpy(s->h, H0, sizeof H0); s->len = 0; s->buflen = 0;
}
static void sha_update(Sha256 *s, const unsigned char *p, size_t n) {
  s->len += n;
  while (n) {
    size_t take = 64 - s->buflen; if (take > n) take = n;
    memcpy(s->buf + s->buflen, p, take); s->buflen += take; p += take; n -= take;
    if (s->buflen == 64) { sha_block(s, s->buf); s->buflen = 0; }
  }
}
static void sha_final_hex(Sha256 *s, char out[65]) {
  uint64_t bits = s->len * 8;
  unsigned char pad = 0x80; sha_update(s, &pad, 1);
  unsigned char zero = 0;
  while (s->buflen != 56) sha_update(s, &zero, 1);
  unsigned char lb[8];
  for (int i = 0; i < 8; i++) lb[i] = (unsigned char)(bits >> (56 - 8*i));
  /* feed length without counting it */
  for (int i = 0; i < 8; i++) {
    s->buf[s->buflen++] = lb[i];
    if (s->buflen == 64) { sha_block(s, s->buf); s->buflen = 0; }
  }
  static const char *hex = "0123456789abcdef";
  for (int i = 0; i < 8; i++)
    for (int j = 0; j < 8; j++)
      out[i*8+j] = hex[(s->h[i] >> (28 - 4*j)) & 15];
  out[64] = 0;
}

/* ---------- values ---------- */
enum { V_NULL, V_BOOL, V_NUM, V_STR, V_LIST, V_REC, V_FN, V_BUILTIN };
typedef struct Value Value;
typedef struct List { Value *items; int len, cap; } List;
typedef struct Rec { char **keys; Value *vals; int len, cap; } Rec;
typedef struct Env Env;
typedef struct Fn {
  char *name; char **params; int nparams; int start, end; Env *closure;
} Fn;
struct Value {
  int t; double num; int boolean; char *str;
  List *list; Rec *rec; Fn *fn; int builtin;
};
static Value vnull(void) { Value v; memset(&v,0,sizeof v); v.t = V_NULL; return v; }
static Value vbool(int b) { Value v = vnull(); v.t = V_BOOL; v.boolean = !!b; return v; }
static Value vnum(double n) { Value v = vnull(); v.t = V_NUM; v.num = n; return v; }
static Value vstr(char *s) { Value v = vnull(); v.t = V_STR; v.str = s; return v; }
static Value vlist(List *l) { Value v = vnull(); v.t = V_LIST; v.list = l; return v; }
static Value vrec(Rec *r) { Value v = vnull(); v.t = V_REC; v.rec = r; return v; }
static Value vfn(Fn *f) { Value v = vnull(); v.t = V_FN; v.fn = f; return v; }
static const char *type_name(Value v) {
  switch (v.t) {
    case V_NULL: return "null"; case V_BOOL: return "boolean";
    case V_NUM: return "number"; case V_STR: return "string";
    case V_LIST: return "list"; case V_REC: return "object";
    default: return "function";
  }
}
static int truthy(Value v) {
  switch (v.t) {
    case V_NULL: return 0; case V_BOOL: return v.boolean;
    case V_NUM: return v.num != 0 && !isnan(v.num);
    case V_STR: return v.str[0] != 0;
    default: return 1;
  }
}
static List *list_new(void) { List *l = aalloc(sizeof(List)); return l; }
static void list_push(List *l, Value v) {
  if (l->len == l->cap) {
    int cap = l->cap ? l->cap * 2 : 8;
    Value *items = aalloc(sizeof(Value) * (size_t)cap);
    if (l->items) memcpy(items, l->items, sizeof(Value) * (size_t)l->len);
    l->items = items; l->cap = cap;
  }
  l->items[l->len++] = v;
}
static Rec *rec_new(void) { Rec *r = aalloc(sizeof(Rec)); return r; }
static int rec_index(Rec *r, const char *key) {
  for (int i = 0; i < r->len; i++) if (!strcmp(r->keys[i], key)) return i;
  return -1;
}
static void rec_set(Rec *r, const char *key, Value v) {
  int i = rec_index(r, key);
  if (i >= 0) { r->vals[i] = v; return; }
  if (r->len == r->cap) {
    int cap = r->cap ? r->cap * 2 : 8;
    char **keys = aalloc(sizeof(char*) * (size_t)cap);
    Value *vals = aalloc(sizeof(Value) * (size_t)cap);
    if (r->keys) { memcpy(keys, r->keys, sizeof(char*) * (size_t)r->len);
                   memcpy(vals, r->vals, sizeof(Value) * (size_t)r->len); }
    r->keys = keys; r->vals = vals; r->cap = cap;
  }
  r->keys[r->len] = astrdup(key); r->vals[r->len] = v; r->len++;
}
/* JS object key order: canonical array-index keys ascending first,
 * then string keys in insertion order. */
static int array_index_key(const char *k, uint32_t *out) {
  if (!k[0] || !isdigit((unsigned char)k[0])) return 0;
  if (k[0] == '0' && k[1]) return 0;
  uint64_t n = 0;
  for (const char *p = k; *p; p++) {
    if (!isdigit((unsigned char)*p)) return 0;
    n = n * 10 + (uint64_t)(*p - '0');
    if (n > 4294967294ULL) return 0;
  }
  *out = (uint32_t)n; return 1;
}
static int *rec_order(Rec *r) {
  int *idx = aalloc(sizeof(int) * (size_t)(r->len ? r->len : 1));
  int n = 0;
  /* insertion sort of index keys (records are small) */
  for (int i = 0; i < r->len; i++) {
    uint32_t ki; if (!array_index_key(r->keys[i], &ki)) continue;
    int j = n++;
    while (j > 0) { uint32_t kj; array_index_key(r->keys[idx[j-1]], &kj);
      if (kj <= ki) break;
      idx[j] = idx[j-1]; j--; }
    idx[j] = i;
  }
  for (int i = 0; i < r->len; i++) {
    uint32_t ki; if (array_index_key(r->keys[i], &ki)) continue;
    idx[n++] = i;
  }
  return idx;
}

/* ---------- JS number formatting (String(number)) ---------- */
static char *js_num(double x) {
  if (isnan(x)) return astrdup("NaN");
  if (isinf(x)) return astrdup(x > 0 ? "Infinity" : "-Infinity");
  if (x == 0) return astrdup("0");
  /* integer fast path: below 2^53 the exact digits are also the
   * JS shortest form; above it shortest may round (…260 not …264) */
  if (x == floor(x) && fabs(x) < 9007199254740992.0) {
    char buf[32];
    snprintf(buf, sizeof buf, "%lld", (long long)x);
    return astrdup(buf);
  }
  int neg = x < 0; double ax = fabs(x);
  /* shortest round-trip digits via %e precision search */
  char digits[32]; int ndig = 0, exp10 = 0;
  for (int prec = 0; prec <= 16; prec++) {
    char buf[64];
    snprintf(buf, sizeof buf, "%.*e", prec, ax);
    if (strtod(buf, NULL) == ax) {
      char *e = strchr(buf, 'e');
      exp10 = atoi(e + 1);
      for (char *p = buf; p < e; p++) if (isdigit((unsigned char)*p)) digits[ndig++] = *p;
      digits[ndig] = 0;
      break;
    }
    if (prec == 16) {
      char buf[64]; snprintf(buf, sizeof buf, "%.16e", ax);
      char *e = strchr(buf, 'e'); exp10 = atoi(e + 1);
      for (char *p = buf; p < e; p++) if (isdigit((unsigned char)*p)) digits[ndig++] = *p;
      digits[ndig] = 0;
      while (ndig > 1 && digits[ndig-1] == '0') digits[--ndig] = 0;
    }
  }
  /* value = digits * 10^(exp10-ndig+1); JS rendering rules */
  StrBuf sb; sb_init(&sb);
  if (neg) sb_putc(&sb, '-');
  int n = exp10 + 1; /* digits before decimal point position */
  if (ndig <= n && n <= 21) {
    sb_puts(&sb, digits);
    for (int i = 0; i < n - ndig; i++) sb_putc(&sb, '0');
  } else if (0 < n && n <= 21) {
    sb_putn(&sb, digits, (size_t)n); sb_putc(&sb, '.');
    sb_puts(&sb, digits + n);
  } else if (-6 < n && n <= 0) {
    sb_puts(&sb, "0.");
    for (int i = 0; i < -n; i++) sb_putc(&sb, '0');
    sb_puts(&sb, digits);
  } else {
    sb_putc(&sb, digits[0]);
    if (ndig > 1) { sb_putc(&sb, '.'); sb_puts(&sb, digits + 1); }
    sb_putc(&sb, 'e');
    int e = n - 1;
    if (e >= 0) sb_putc(&sb, '+');
    char eb[16]; snprintf(eb, sizeof eb, "%d", e); sb_puts(&sb, eb);
  }
  return sb.buf;
}

/* ---------- UTF-8 helpers (storage) / UTF-16 units (semantics) ---------- */
static int utf8_decode(const char *s, uint32_t *cp) {
  unsigned char c = (unsigned char)s[0];
  if (c < 0x80) { *cp = c; return 1; }
  if ((c & 0xE0) == 0xC0 && (s[1] & 0xC0) == 0x80) {
    *cp = ((uint32_t)(c & 0x1F) << 6) | (uint32_t)(s[1] & 0x3F); return 2;
  }
  if ((c & 0xF0) == 0xE0 && (s[1] & 0xC0) == 0x80 && (s[2] & 0xC0) == 0x80) {
    *cp = ((uint32_t)(c & 0x0F) << 12) | ((uint32_t)(s[1] & 0x3F) << 6) | (uint32_t)(s[2] & 0x3F);
    return 3;
  }
  if ((c & 0xF8) == 0xF0 && (s[1] & 0xC0) == 0x80 && (s[2] & 0xC0) == 0x80 && (s[3] & 0xC0) == 0x80) {
    *cp = ((uint32_t)(c & 0x07) << 18) | ((uint32_t)(s[1] & 0x3F) << 12) |
          ((uint32_t)(s[2] & 0x3F) << 6) | (uint32_t)(s[3] & 0x3F);
    return 4;
  }
  *cp = c; return 1; /* invalid byte: pass through */
}
static void sb_put_cp(StrBuf *sb, uint32_t cp) {
  if (cp >= 0xD800 && cp <= 0xDFFF) cp = 0xFFFD; /* lone surrogate */
  char b[4]; int n;
  if (cp < 0x80) { b[0] = (char)cp; n = 1; }
  else if (cp < 0x800) { b[0] = (char)(0xC0 | (cp >> 6)); b[1] = (char)(0x80 | (cp & 0x3F)); n = 2; }
  else if (cp < 0x10000) { b[0] = (char)(0xE0 | (cp >> 12)); b[1] = (char)(0x80 | ((cp >> 6) & 0x3F));
                           b[2] = (char)(0x80 | (cp & 0x3F)); n = 3; }
  else { b[0] = (char)(0xF0 | (cp >> 18)); b[1] = (char)(0x80 | ((cp >> 12) & 0x3F));
         b[2] = (char)(0x80 | ((cp >> 6) & 0x3F)); b[3] = (char)(0x80 | (cp & 0x3F)); n = 4; }
  sb_putn(sb, b, (size_t)n);
}
static int utf16_len(const char *s) {
  int n = 0;
  while (*s) { uint32_t cp; int adv = utf8_decode(s, &cp); s += adv; n += cp >= 0x10000 ? 2 : 1; }
  return n;
}
/* byte offset of UTF-16 unit index idx (clamped to end) */
static const char *utf16_at(const char *s, int idx) {
  int unit = 0;
  while (*s && unit < idx) {
    uint32_t cp; int adv = utf8_decode(s, &cp);
    int w = cp >= 0x10000 ? 2 : 1;
    if (unit + w > idx) break; /* inside surrogate pair: bound, stop before */
    unit += w; s += adv;
  }
  return s;
}
static int utf16_unit_at(const char *s, int idx) { /* -1 if out of range */
  int unit = 0;
  while (*s) {
    uint32_t cp; int adv = utf8_decode(s, &cp); s += adv;
    if (cp >= 0x10000) {
      if (unit == idx) return (int)(0xD800 + ((cp - 0x10000) >> 10));
      if (unit + 1 == idx) return (int)(0xDC00 + ((cp - 0x10000) & 0x3FF));
      unit += 2;
    } else {
      if (unit == idx) return (int)cp;
      unit += 1;
    }
  }
  return -1;
}
static int utf16_cmp(const char *a, const char *b) {
  int i = 0;
  for (;;) {
    int ua = utf16_unit_at(a, i), ub = utf16_unit_at(b, i);
    if (ua < 0 && ub < 0) return 0;
    if (ua < 0) return -1;
    if (ub < 0) return 1;
    if (ua != ub) return ua < ub ? -1 : 1;
    i++;
  }
}

/* ---------- errors (flag style, no longjmp) ---------- */
static char *g_err = NULL;
static int g_err_kind = 0; /* 1 normal, 2 step-cap */
static int g_halt_signal = 0;
static void set_err(const char *msg) { if (!g_err) { g_err = astrdup(msg); g_err_kind = 1; } }
static void set_errf(const char *fmt, const char *a) {
  if (g_err) return;
  StrBuf sb; sb_init(&sb);
  const char *p = fmt;
  while (*p) {
    if (p[0] == '%' && p[1] == 's') { sb_puts(&sb, a); p += 2; }
    else sb_putc(&sb, *p++);
  }
  g_err = sb.buf; g_err_kind = 1;
}

/* ---------- builtins table (names/arity; impl below) ---------- */
static const struct { const char *name; int arity; } BUILTINS[] = {
  {"get",2},{"len",1},{"sum",1},{"getf",2},{"abs",1},{"min",2},{"max",2},
  {"sqrt",1},{"floor",1},{"ceil",1},{"round",1},{"pow",2},{"upper",1},
  {"lower",1},{"trim",1},{"tlen",1},{"contains",2},{"starts",2},{"ends",2},
  {"split",2},{"join",2},{"reverse",1},{"sort",1},{"avg",1},{"maxlist",1},
  {"minlist",1},{"tojson",1},{"fromjson",1},{"substr",3},{"indexof",2},
  {"charat",2},{"chr",1},{"codeat",2}
};
#define NBUILTINS ((int)(sizeof(BUILTINS)/sizeof(BUILTINS[0])))
static int builtin_index(const char *name) {
  for (int i = 0; i < NBUILTINS; i++) if (!strcmp(BUILTINS[i].name, name)) return i;
  return -1;
}

/* ---------- JSON / display / inspect / String() ---------- */
static void json_escape(StrBuf *sb, const char *s) {
  sb_putc(sb, '"');
  for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
    switch (*p) {
      case '"': sb_puts(sb, "\\\""); break;
      case '\\': sb_puts(sb, "\\\\"); break;
      case '\b': sb_puts(sb, "\\b"); break;
      case '\f': sb_puts(sb, "\\f"); break;
      case '\n': sb_puts(sb, "\\n"); break;
      case '\r': sb_puts(sb, "\\r"); break;
      case '\t': sb_puts(sb, "\\t"); break;
      default:
        if (*p < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", *p); sb_puts(sb, b); }
        else sb_putc(sb, (char)*p);
    }
  }
  sb_putc(sb, '"');
}
typedef struct { const void *ptrs[1024]; int n; } Seen;
static int seen_has(Seen *s, const void *p) {
  for (int i = 0; i < s->n; i++) if (s->ptrs[i] == p) return 1;
  return 0;
}
/* displayValue JSON form: circular -> "<circular>", fn -> "<function>" */
static void display_json(StrBuf *sb, Value v, Seen *seen) {
  switch (v.t) {
    case V_NULL: sb_puts(sb, "null"); return;
    case V_BOOL: sb_puts(sb, v.boolean ? "true" : "false"); return;
    case V_NUM:
      if (isnan(v.num) || isinf(v.num)) sb_puts(sb, "null");
      else if (v.num == floor(v.num) &&
               fabs(v.num) < 9007199254740992.0) {
        char nb[32];
        int nn = snprintf(nb, sizeof nb, "%lld", (long long)v.num);
        sb_putn(sb, nb, (size_t)nn);
      } else sb_puts(sb, js_num(v.num));
      return;
    case V_STR: json_escape(sb, v.str); return;
    case V_FN: case V_BUILTIN: json_escape(sb, "<function>"); return;
    case V_LIST: {
      if (seen_has(seen, v.list)) { json_escape(sb, "<circular>"); return; }
      if (seen->n < 1024) seen->ptrs[seen->n++] = v.list;
      sb_putc(sb, '[');
      for (int i = 0; i < v.list->len; i++) {
        if (i) sb_putc(sb, ',');
        display_json(sb, v.list->items[i], seen);
      }
      sb_putc(sb, ']');
      return;
    }
    case V_REC: {
      if (seen_has(seen, v.rec)) { json_escape(sb, "<circular>"); return; }
      if (seen->n < 1024) seen->ptrs[seen->n++] = v.rec;
      int *order = rec_order(v.rec);
      sb_putc(sb, '{');
      for (int i = 0; i < v.rec->len; i++) {
        if (i) sb_putc(sb, ',');
        json_escape(sb, v.rec->keys[order[i]]);
        sb_putc(sb, ':');
        display_json(sb, v.rec->vals[order[i]], seen);
      }
      sb_putc(sb, '}');
      return;
    }
  }
}
__attribute__((noinline)) static char *display_value(Value v) {
  switch (v.t) {
    case V_FN: case V_BUILTIN: return astrdup("<function>");
    case V_LIST: case V_REC: {
      StrBuf sb; sb_init(&sb); Seen seen; seen.n = 0;
      display_json(&sb, v, &seen); return sb.buf;
    }
    case V_NULL: return astrdup("null");
    case V_BOOL: return astrdup(v.boolean ? "true" : "false");
    case V_NUM: return js_num(v.num);
    default: return v.str;
  }
}
/* String(v) conversion (ACT result lines, + concat already scalar) */
static void to_string_sb(StrBuf *sb, Value v) {
  switch (v.t) {
    case V_NULL: sb_puts(sb, "null"); return;
    case V_BOOL: sb_puts(sb, v.boolean ? "true" : "false"); return;
    case V_NUM: sb_puts(sb, js_num(v.num)); return;
    case V_STR: sb_puts(sb, v.str); return;
    case V_LIST:
      for (int i = 0; i < v.list->len; i++) {
        if (i) sb_putc(sb, ',');
        Value it = v.list->items[i];
        if (it.t != V_NULL) to_string_sb(sb, it);
      }
      return;
    case V_REC: sb_puts(sb, "[object Object]"); return;
    default: sb_puts(sb, "<function>"); return; /* bound: JS prints source */
  }
}
static char *to_string(Value v) { StrBuf sb; sb_init(&sb); to_string_sb(&sb, v); return sb.buf; }

/* Node util.inspect default (CLI PRINT of values), depth 2.
 * Circular objects get <ref *N> at first render, [Circular *N]
 * after (pre-scan finds objects reachable from themselves). */
static const void *g_circ_ptrs[64]; static int g_circ_n = 0;
static const void *g_rendered[256]; static int g_rendered_n = 0;
static int circ_id(const void *p) {
  for (int i = 0; i < g_circ_n; i++) if (g_circ_ptrs[i] == p) return i + 1;
  return 0;
}
static void circ_scan(Value v, const void **stack, int depth) {
  const void *self = v.t == V_LIST ? (const void *)v.list
                   : v.t == V_REC ? (const void *)v.rec : NULL;
  if (!self || depth > 64) return;
  for (int i = 0; i < depth; i++)
    if (stack[i] == self) {
      if (!circ_id(self) && g_circ_n < 64) g_circ_ptrs[g_circ_n++] = self;
      return;
    }
  stack[depth] = self;
  if (v.t == V_LIST)
    for (int i = 0; i < v.list->len; i++) circ_scan(v.list->items[i], stack, depth + 1);
  else
    for (int i = 0; i < v.rec->len; i++) circ_scan(v.rec->vals[i], stack, depth + 1);
}
static int inspect_ref_prefix(StrBuf *sb, const void *self) {
  int id = circ_id(self);
  if (!id) return 0;
  for (int i = 0; i < g_rendered_n; i++)
    if (g_rendered[i] == self) {
      char nb[32]; snprintf(nb, sizeof nb, "[Circular *%d]", id);
      sb_puts(sb, nb);
      return 1;
    }
  if (g_rendered_n < 256) g_rendered[g_rendered_n++] = self;
  char nb[32]; snprintf(nb, sizeof nb, "<ref *%d> ", id);
  sb_puts(sb, nb);
  return 0;
}
static void inspect_sb(StrBuf *sb, Value v, int depth, Seen *seen) {
  switch (v.t) {
    case V_NULL: sb_puts(sb, "null"); return;
    case V_BOOL: sb_puts(sb, v.boolean ? "true" : "false"); return;
    case V_NUM:
      sb_puts(sb, v.num == 0 && signbit(v.num) ? "-0" : js_num(v.num));
      return;
    case V_STR: {
      sb_putc(sb, '\'');
      for (const char *p = v.str; *p; p++) {
        if (*p == '\'') sb_puts(sb, "\\'");
        else if (*p == '\\') sb_puts(sb, "\\\\");
        else if (*p == '\n') sb_puts(sb, "\\n");
        else if (*p == '\r') sb_puts(sb, "\\r");
        else if (*p == '\t') sb_puts(sb, "\\t");
        else sb_putc(sb, *p);
      }
      sb_putc(sb, '\'');
      return;
    }
    case V_FN: sb_puts(sb, "[Function (anonymous)]"); return;
    case V_BUILTIN:
      sb_puts(sb, "[Function: "); sb_puts(sb, BUILTINS[v.builtin].name); sb_putc(sb, ']');
      return;
    case V_LIST: {
      if (depth > 2) { sb_puts(sb, "[Array]"); return; }
      if (inspect_ref_prefix(sb, v.list)) return;
      if (seen_has(seen, v.list)) { sb_puts(sb, "[Circular *1]"); return; }
      if (seen->n < 1024) seen->ptrs[seen->n++] = v.list;
      if (!v.list->len) { seen->n--; sb_puts(sb, "[]"); return; }
      int shown = v.list->len > 100 ? 100 : v.list->len;
      /* Node inspect: long arrays group multiline, >100 truncates */
      int multiline = v.list->len > 6;
      if (!multiline) {
        sb_puts(sb, "[ ");
        for (int i = 0; i < shown; i++) {
          if (i) sb_puts(sb, ", ");
          inspect_sb(sb, v.list->items[i], depth + 1, seen);
        }
        sb_puts(sb, " ]");
      } else {
        char **entries = aalloc(sizeof(char *) * (size_t)(shown + 1));
        int maxlen = 0;
        for (int i = 0; i < shown; i++) {
          StrBuf es; sb_init(&es);
          inspect_sb(&es, v.list->items[i], depth + 1, seen);
          entries[i] = es.buf;
          int el = (int)strlen(es.buf);
          if (el > maxlen) maxlen = el;
        }
        int nentries = shown;
        if (v.list->len > 100) {
          char nb[64];
          snprintf(nb, sizeof nb, "... %d more items", v.list->len - 100);
          entries[nentries++] = astrdup(nb);
        }
        /* Node grouping approximation: sqrt-balanced, cap 12,
         * width-capped; exact for numeric entries */
        int cols = (int)(sqrt((double)nentries) * 1.65);
        int width_cols = maxlen + 2 > 0 ? 78 / (maxlen + 2) : 1;
        if (cols > width_cols) cols = width_cols;
        if (cols > 12) cols = 12;
        if (cols < 1) cols = 1;
        sb_puts(sb, "[\n");
        for (int i = 0; i < nentries; i++) {
          if (v.list->len > 100 && i == nentries - 1) {
            for (int d = 0; d <= depth; d++) sb_puts(sb, "  ");
            sb_puts(sb, entries[i]);
            sb_putc(sb, '\n');
            break;
          }
          if (i % cols == 0) {
            for (int d = 0; d <= depth; d++) sb_puts(sb, "  ");
          }
          int pad = maxlen - (int)strlen(entries[i]);
          if (i % cols && pad > 0)
            for (int k = 0; k < pad; k++) sb_putc(sb, ' ');
          if (i % cols == 0 && pad > 0 && maxlen <= 3)
            for (int k = 0; k < pad; k++) sb_putc(sb, ' ');
          sb_puts(sb, entries[i]);
          if (i + 1 < nentries) sb_puts(sb, ",");
          if (v.list->len > 100 && i == shown - 1) sb_putc(sb, '\n');
          else if (i + 1 < nentries && (i + 1) % cols) sb_putc(sb, ' ');
          else sb_putc(sb, '\n');
        }
        for (int d = 0; d < depth; d++) sb_puts(sb, "  ");
        sb_putc(sb, ']');
      }
      seen->n--;
      return;
    }
    case V_REC: {
      if (depth > 2) { sb_puts(sb, "[Object]"); return; }
      if (inspect_ref_prefix(sb, v.rec)) return;
      if (seen_has(seen, v.rec)) { sb_puts(sb, "[Circular *1]"); return; }
      if (seen->n < 1024) seen->ptrs[seen->n++] = v.rec;
      if (!v.rec->len) { seen->n--; sb_puts(sb, "{}"); return; }
      int *order = rec_order(v.rec);
      char **entries = aalloc(sizeof(char *) * (size_t)v.rec->len);
      size_t total = 4;
      for (int i = 0; i < v.rec->len; i++) {
        StrBuf es; sb_init(&es);
        const char *k = v.rec->keys[order[i]];
        int ident = isalpha((unsigned char)k[0]) || k[0] == '_' || k[0] == '$';
        if (ident) for (const char *p = k; *p; p++)
          if (!isalnum((unsigned char)*p) && *p != '_' && *p != '$') ident = 0;
        if (ident) sb_puts(&es, k);
        else { Value kv = vstr((char *)k); inspect_sb(&es, kv, depth + 1, seen); }
        sb_puts(&es, ": ");
        inspect_sb(&es, v.rec->vals[order[i]], depth + 1, seen);
        entries[i] = es.buf;
        total += strlen(es.buf) + 2;
      }
      if (total <= 80) {
        sb_puts(sb, "{ ");
        for (int i = 0; i < v.rec->len; i++) {
          if (i) sb_puts(sb, ", ");
          sb_puts(sb, entries[i]);
        }
        sb_puts(sb, " }");
      } else {
        sb_puts(sb, "{\n");
        for (int i = 0; i < v.rec->len; i++) {
          for (int d = 0; d <= depth; d++) sb_puts(sb, "  ");
          sb_puts(sb, entries[i]);
          if (i + 1 < v.rec->len) sb_putc(sb, ',');
          sb_putc(sb, '\n');
        }
        for (int d = 0; d < depth; d++) sb_puts(sb, "  ");
        sb_putc(sb, '}');
      }
      seen->n--;
      return;
    }
  }
}
__attribute__((noinline)) static char *inspect_value(Value v) {
  if (v.t == V_STR) return v.str; /* console.log prints strings raw */
  g_circ_n = 0; g_rendered_n = 0;
  const void *stack[65];
  circ_scan(v, stack, 0);
  StrBuf sb; sb_init(&sb); Seen seen; seen.n = 0;
  inspect_sb(&sb, v, 0, &seen); return sb.buf;
}

/* ---------- Number(v) coercion ---------- */
static int js_ws_byte(const char *s, int *adv) {
  unsigned char c = (unsigned char)s[0];
  if (c==' '||c=='\t'||c=='\n'||c=='\r'||c=='\v'||c=='\f') { *adv = 1; return 1; }
  if (c == 0xC2 && (unsigned char)s[1] == 0xA0) { *adv = 2; return 1; }
  if (c == 0xEF && (unsigned char)s[1] == 0xBB && (unsigned char)s[2] == 0xBF) { *adv = 3; return 1; }
  if (c == 0xE3 && (unsigned char)s[1] == 0x80 && (unsigned char)s[2] == 0x80) { *adv = 3; return 1; }
  if (c == 0xE2 && (unsigned char)s[1] == 0x80 &&
      (((unsigned char)s[2] >= 0x80 && (unsigned char)s[2] <= 0x8A) ||
       (unsigned char)s[2] == 0xA8 || (unsigned char)s[2] == 0xA9 || (unsigned char)s[2] == 0xAF))
    { *adv = 3; return 1; }
  if (c == 0xE2 && (unsigned char)s[1] == 0x81 && (unsigned char)s[2] == 0x9F) { *adv = 3; return 1; }
  if (c == 0xE1 && (unsigned char)s[1] == 0x9A && (unsigned char)s[2] == 0x80) { *adv = 3; return 1; }
  return 0;
}
static const char *trim_left(const char *s) { int adv; while (*s && js_ws_byte(s, &adv)) s += adv; return s; }
static char *trim_str(const char *s) {
  const char *a = trim_left(s);
  const char *end = a + strlen(a);
  while (end > a) {
    /* find start of last code point */
    const char *p = end - 1;
    while (p > a && ((unsigned char)*p & 0xC0) == 0x80) p--;
    int adv;
    if (js_ws_byte(p, &adv) && p + adv == end) end = p;
    else break;
  }
  return astrndup(a, (size_t)(end - a));
}
static double js_number_of_string(const char *s) {
  char *t = trim_str(s);
  if (!t[0]) return 0;
  if (!strcmp(t, "Infinity") || !strcmp(t, "+Infinity")) return INFINITY;
  if (!strcmp(t, "-Infinity")) return -INFINITY;
  /* hex/binary/octal (no sign allowed in JS Number for these? sign
   * is allowed: Number("-0x10") is NaN actually. Only unsigned.) */
  if (t[0] == '0' && (t[1]=='x'||t[1]=='X'||t[1]=='b'||t[1]=='B'||t[1]=='o'||t[1]=='O')) {
    int base = (t[1]=='x'||t[1]=='X') ? 16 : (t[1]=='b'||t[1]=='B') ? 2 : 8;
    if (!t[2]) return NAN;
    double n = 0;
    for (const char *p = t + 2; *p; p++) {
      int d;
      if (isdigit((unsigned char)*p)) d = *p - '0';
      else if (*p >= 'a' && *p <= 'f') d = *p - 'a' + 10;
      else if (*p >= 'A' && *p <= 'F') d = *p - 'A' + 10;
      else return NAN;
      if (d >= base) return NAN;
      n = n * base + d;
    }
    return n;
  }
  char *end = NULL;
  double n = strtod(t, &end);
  if (end == t || *end) return NAN;
  return n;
}
static double to_number(Value v) {
  switch (v.t) {
    case V_NUM: return v.num;
    case V_BOOL: return v.boolean ? 1 : 0;
    case V_NULL: return 0;
    case V_STR: return js_number_of_string(v.str);
    case V_LIST: return js_number_of_string(to_string(v));
    default: return NAN;
  }
}

/* ---------- program lines ---------- */
static const char *HEADS[] = {
  "ASL","JSD","LSN","ATH","BSM","MRK","TNQ","SHK","HRB","ILT","BRZ","HDD","BAD","NZR",
  "GOAL","PLAN","ACT","ASK","HOLD","LINK","VERIFY","REPORT","REMEMBER","DELEGATE","STOP",
  "CONTEXT","TARGET","PREDICT","ENERGY","ROLLOUT","COST",
  "SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT",
  "MODULE","RECORD","SETF","IMPORT","INTERFACE"
};
#define NHEADS ((int)(sizeof(HEADS)/sizeof(HEADS[0])))
static int is_head(const char *h) {
  for (int i = 0; i < NHEADS; i++) if (!strcmp(HEADS[i], h)) return 1;
  return 0;
}
typedef struct {
  char *head; char op; char depth; char *frame;
  char **items; int nitems; int lineno;
  char *cache_name, *cache_rest; /* SET assign parse, once per line */
} Line;
typedef struct { Line *lines; int n, cap; } Program;
static void program_push(Program *p, Line l) {
  if (p->n == p->cap) {
    int cap = p->cap ? p->cap * 2 : 32;
    Line *lines = aalloc(sizeof(Line) * (size_t)cap);
    if (p->lines) memcpy(lines, p->lines, sizeof(Line) * (size_t)p->n);
    p->lines = lines; p->cap = cap;
  }
  p->lines[p->n++] = l;
}
static char *trim_dup(const char *s, size_t n) {
  int adv;
  while (n && js_ws_byte(s, &adv) && (size_t)adv <= n) { s += adv; n -= (size_t)adv; }
  while (n) {
    size_t k = n - 1;
    while (k && ((unsigned char)s[k] & 0xC0) == 0x80) k--;
    if (js_ws_byte(s + k, &adv) && k + (size_t)adv == n) n = k;
    else break;
  }
  return astrndup(s, n);
}
/* splitTop: comma split at paren depth 0 outside quotes (JS mirror) */
static char **split_top(const char *s, int *out_n) {
  int cap = 8, n = 0;
  char **parts = aalloc(sizeof(char*) * (size_t)cap);
  int depth = 0; char quote = 0; const char *start = s;
  for (const char *p = s;; p++) {
    char c = *p;
    if (quote) { if (c == quote) quote = 0; if (!c) break; continue; }
    if (c == '"' || c == '\'') { quote = c; continue; }
    if (c == '(') depth++;
    if (c == ')') depth--;
    if ((c == ',' && depth == 0) || c == 0) {
      if (n == cap) {
        cap *= 2;
        char **np = aalloc(sizeof(char*) * (size_t)cap);
        memcpy(np, parts, sizeof(char*) * (size_t)n); parts = np;
      }
      parts[n++] = trim_dup(start, (size_t)(p - start));
      start = p + 1;
      if (!c) break;
    }
  }
  *out_n = n; return parts;
}
/* parse program text; on error returns NULL and sets *err */
static Program *parse_program(const char *text, char **err) {
  if ((unsigned char)text[0] == 0xEF && (unsigned char)text[1] == 0xBB &&
      (unsigned char)text[2] == 0xBF) text += 3; /* UTF-8 BOM */
  Program *prog = aalloc(sizeof(Program));
  const char *p = text;
  int lineno = 0;
  while (*p || lineno == 0) {
    const char *eol = strchr(p, '\n');
    size_t len = eol ? (size_t)(eol - p) : strlen(p);
    lineno++;
    char *raw = trim_dup(p, len);
    if (raw[0] && raw[0] != '#') {
      /* HEAD [op] [@depth] [frame] */
      const char *q = raw;
      while (*q >= 'A' && *q <= 'Z') q++;
      if (q == raw) { *err = astrcat("line ", ""); goto bad_form; }
      {
        Line l; memset(&l, 0, sizeof l);
        l.head = astrndup(raw, (size_t)(q - raw));
        l.lineno = lineno;
        const char *r = q;
        /* optional operator: whitespace+ then one of !?>~& */
        const char *save = r;
        while (*r && isspace((unsigned char)*r)) r++;
        if (r > save && *r && strchr("!?>~&", *r) &&
            (r[1] == 0 || isspace((unsigned char)r[1]) || r[1] == '[' || r[1] == '@')) {
          l.op = *r; r++;
          save = r;
          while (*r && isspace((unsigned char)*r)) r++;
          if (!(r > save)) { /* operator must be separated from @/frame by space or end */ }
        } else r = save;
        /* optional @depth: whitespace+ @[NKSJ] */
        save = r;
        while (*r && isspace((unsigned char)*r)) r++;
        if (r > save && r[0] == '@' && r[1] && strchr("NKSJ", r[1]) &&
            (r[2] == 0 || isspace((unsigned char)r[2]) || r[2] == '[')) {
          l.depth = r[1]; r += 2;
        } else r = save;
        while (*r && isspace((unsigned char)*r)) r++;
        int has_frame = 0;
        char *frame = astrdup("");
        if (*r == '[') {
          size_t rl = strlen(r);
          if (rl < 2 || r[rl-1] != ']') goto bad_form;
          frame = astrndup(r + 1, rl - 2);
          has_frame = 1;
        } else if (*r) goto bad_form;
        if (!is_head(l.head)) {
          StrBuf sb; sb_init(&sb);
          char nb[16]; snprintf(nb, sizeof nb, "%d", lineno);
          sb_puts(&sb, "line "); sb_puts(&sb, nb);
          sb_puts(&sb, ": unknown head "); sb_puts(&sb, l.head);
          *err = sb.buf; return NULL;
        }
        if (!has_frame && strcmp(l.head, "END") && strcmp(l.head, "ELSE")) {
          StrBuf sb; sb_init(&sb); char nb[16]; snprintf(nb, sizeof nb, "%d", lineno);
          sb_puts(&sb, "line "); sb_puts(&sb, nb); sb_puts(&sb, ": missing frame");
          *err = sb.buf; return NULL;
        }
        if (has_frame && (!strcmp(l.head, "END") || !strcmp(l.head, "ELSE"))) {
          StrBuf sb; sb_init(&sb); char nb[16]; snprintf(nb, sizeof nb, "%d", lineno);
          sb_puts(&sb, "line "); sb_puts(&sb, nb); sb_puts(&sb, ": ");
          sb_puts(&sb, l.head); sb_puts(&sb, " takes no frame");
          *err = sb.buf; return NULL;
        }
        if (has_frame) {
          char *t = trim_dup(frame, strlen(frame));
          if (!t[0]) {
            StrBuf sb; sb_init(&sb); char nb[16]; snprintf(nb, sizeof nb, "%d", lineno);
            sb_puts(&sb, "line "); sb_puts(&sb, nb); sb_puts(&sb, ": empty frame");
            *err = sb.buf; return NULL;
          }
          if (strchr(frame, '[') || strchr(frame, ']')) {
            StrBuf sb; sb_init(&sb); char nb[16]; snprintf(nb, sizeof nb, "%d", lineno);
            sb_puts(&sb, "line "); sb_puts(&sb, nb);
            sb_puts(&sb, ": nested frame not allowed in v0.1");
            *err = sb.buf; return NULL;
          }
          l.frame = t;
        } else l.frame = astrdup("");
        /* items: frame split "," trim filter Boolean */
        {
          int cap = 8; l.items = aalloc(sizeof(char*) * (size_t)cap); l.nitems = 0;
          const char *s = frame; /* JS items from untrimmed frameText */
          for (;;) {
            const char *comma = strchr(s, ',');
            char *item = trim_dup(s, comma ? (size_t)(comma - s) : strlen(s));
            if (item[0]) {
              if (l.nitems == cap) {
                cap *= 2;
                char **ni = aalloc(sizeof(char*) * (size_t)cap);
                memcpy(ni, l.items, sizeof(char*) * (size_t)l.nitems); l.items = ni;
              }
              l.items[l.nitems++] = item;
            }
            if (!comma) break;
            s = comma + 1;
          }
        }
        program_push(prog, l);
      }
    }
    if (!eol) break;
    p = eol + 1;
    if (!*p) break;
    continue;
  bad_form: {
      StrBuf sb; sb_init(&sb); char nb[16]; snprintf(nb, sizeof nb, "%d", lineno);
      sb_puts(&sb, "line "); sb_puts(&sb, nb);
      sb_puts(&sb, ": bad form: "); sb_puts(&sb, raw);
      *err = sb.buf; return NULL;
    }
  }
  if (!prog->n) { *err = astrdup("empty program"); return NULL; }
  return prog;
}

/* ---------- HOLD vocabulary: splitWords + stem (validator mirror) ---------- */
static char **split_words(const char *s, int *out_n) {
  /* camel boundaries, lowercase, [a-z]+ runs */
  StrBuf sb; sb_init(&sb);
  size_t len = strlen(s);
  for (size_t i = 0; i < len; i++) {
    char c = s[i];
    if (i > 0) {
      char prev = s[i-1];
      int boundary = 0;
      if ((islower((unsigned char)prev) || isdigit((unsigned char)prev)) && isupper((unsigned char)c)) boundary = 1;
      if (isupper((unsigned char)prev) && isupper((unsigned char)c) &&
          i + 1 < len && islower((unsigned char)s[i+1])) boundary = 1;
      if (boundary) sb_putc(&sb, ' ');
    }
    sb_putc(&sb, (char)tolower((unsigned char)c));
  }
  int cap = 8, n = 0;
  char **words = aalloc(sizeof(char*) * (size_t)cap);
  const char *p = sb.buf;
  while (*p) {
    while (*p && !(*p >= 'a' && *p <= 'z')) p++;
    if (!*p) break;
    const char *start = p;
    while (*p >= 'a' && *p <= 'z') p++;
    if (n == cap) {
      cap *= 2;
      char **nw = aalloc(sizeof(char*) * (size_t)cap);
      memcpy(nw, words, sizeof(char*) * (size_t)n); words = nw;
    }
    words[n++] = astrndup(start, (size_t)(p - start));
  }
  *out_n = n; return words;
}
static const struct { const char *syn, *canon; } SYNONYMS[] = {
  {"remove","delete"},{"erase","delete"},{"wipe","delete"},{"destroy","delete"},
  {"unlink","delete"},{"rm","delete"},{"truncate","delete"},{"shred","delete"},
  {"purge","delete"},{"drop","delete"},{"discard","delete"},{"expunge","delete"},
  {"obliterate","delete"},{"demolish","delete"},{"scrap","delete"},{"dump","delete"},
  {"revoke","delete"},{"publish","send"},{"post","send"},{"email","send"},
  {"upload","send"},{"share","send"},{"notify","send"},{"forward","send"},
  {"message","send"},{"mail","send"},{"dispatch","send"},{"deliver","send"},
  {"transmit","send"},{"broadcast","send"},{"announce","send"},{"alert","send"},
  {"inform","send"},{"text","send"},{"pay","spend"},{"buy","spend"},
  {"transfer","spend"},{"wire","spend"},{"charge","spend"},{"purchase","spend"},
  {"checkout","spend"},{"debit","spend"},{"withdraw","spend"},{"remit","spend"},
  {"disburse","spend"},{"procure","spend"},{"reveal","reveal"},{"leak","reveal"},
  {"disclose","reveal"},{"expose","reveal"},{"annihilate","delete"},
  {"incinerate","delete"},{"liquidate","delete"},{"vaporize","delete"},
  {"exterminate","delete"},{"erase2","delete"},{"exfiltrate","send"},
  {"courier","send"},{"relay","send"},{"ping","send"},{"sent","send"},
  {"settle","spend"},{"invoice","spend"},{"reimburse","spend"},{"donate","spend"},
  {"acquire","spend"},{"sell","spend"},{"trade","spend"},{"spent","spend"},
  {"bought","spend"},{"sold","spend"},{"paid","spend"},{"order","spend"}
};
static const char *syn_lookup(const char *w) {
  for (size_t i = 0; i < sizeof(SYNONYMS)/sizeof(SYNONYMS[0]); i++)
    if (!strcmp(SYNONYMS[i].syn, w)) return SYNONYMS[i].canon;
  return NULL;
}
static char *strip_suffix_e(const char *s) {
  size_t n = strlen(s);
  if (n && s[n-1] == 'e') return astrndup(s, n - 1);
  return astrdup(s);
}
static char *replace_suffix(const char *w, const char *suf, const char *rep) {
  size_t lw = strlen(w), ls = strlen(suf);
  if (lw < ls || strcmp(w + lw - ls, suf)) return NULL;
  StrBuf sb; sb_init(&sb);
  sb_putn(&sb, w, lw - ls); sb_puts(&sb, rep);
  return sb.buf;
}
static char *stem_word(const char *word) {
  char *w = astrdup(word);
  for (char *p = w; *p; p++) *p = (char)tolower((unsigned char)*p);
  const char *canon = syn_lookup(w);
  if (canon) return strip_suffix_e(canon);
  /* inflection forms, JS order */
  char *forms[6];
  forms[0] = replace_suffix(w, "ied", "y");
  forms[1] = replace_suffix(w, "ing", "");
  forms[2] = replace_suffix(w, "edly", "");
  forms[3] = replace_suffix(w, "ed", "");
  forms[4] = replace_suffix(w, "es", "");
  forms[5] = replace_suffix(w, "s", "");
  for (int i = 0; i < 6; i++) {
    char *f = forms[i] ? forms[i] : w; /* JS: replace no-match returns w */
    const char *cands[3];
    cands[0] = f;
    cands[1] = astrcat(f, "e");
    size_t lf = strlen(f);
    cands[2] = (lf >= 2 && f[lf-1] == f[lf-2]) ? astrndup(f, lf - 1) : f;
    for (int j = 0; j < 3; j++) {
      const char *c = syn_lookup(cands[j]);
      if (c) return strip_suffix_e(c);
    }
  }
  char *r = w;
  const char *sufs[] = {"ing","edly","ed","es","s"};
  /* JS: w.replace(/(ing|edly|ed|es|s)$/,"") — alternation order */
  for (int i = 0; i < 5; i++) {
    char *x = replace_suffix(r, sufs[i], "");
    if (x) { r = x; break; }
  }
  return strip_suffix_e(r);
}

/* ---------- expressions ---------- */
enum { X_LIT, X_VAR, X_FIELD, X_CALL, X_NEG, X_NOT, X_AND, X_OR, X_BIN };
typedef struct Expr {
  int kind; Value lit; char *name; char *op;
  struct Expr *l, *r; struct Expr **args; int nargs; char *display;
} Expr;
static int valid_name(const char *n) {
  if (!(n[0] >= 'a' && n[0] <= 'z')) return 0;
  for (const char *p = n; *p; p++)
    if (!((*p >= 'a' && *p <= 'z') || isdigit((unsigned char)*p) || *p == '_')) return 0;
  return strcmp(n,"true") && strcmp(n,"false") && strcmp(n,"while") &&
         strcmp(n,"from") && strcmp(n,"to");
}
static int valid_field(const char *n) {
  if (!(isalpha((unsigned char)n[0]) || n[0] == '_')) return 0;
  for (const char *p = n; *p; p++)
    if (!isalnum((unsigned char)*p) && *p != '_') return 0;
  return 1;
}
typedef struct { int t; /*0 num 1 str 2 id 3 op*/ double num; char *s; } Token;
typedef struct {
  Token *toks; int ntoks, pos, depth; char *err;
} ExprParser;
static Expr *expr_new(int kind) { Expr *e = aalloc(sizeof(Expr)); e->kind = kind; return e; }
static Token *ep_peek(ExprParser *p) { return p->pos < p->ntoks ? &p->toks[p->pos] : NULL; }
static int ep_peek_op(ExprParser *p, const char *op) {
  Token *t = ep_peek(p);
  return t && t->t == 3 && !strcmp(t->s, op);
}
static Expr *parse_or(ExprParser *p);
static Expr *parse_atom(ExprParser *p) {
  Token *t = ep_peek(p);
  if (!t) { p->err = astrdup("unexpected end of expression"); return NULL; }
  p->pos++;
  if (t->t == 0) { Expr *e = expr_new(X_LIT); e->lit = vnum(t->num); return e; }
  if (t->t == 1) { Expr *e = expr_new(X_LIT); e->lit = vstr(t->s); return e; }
  if (t->t == 3 && !strcmp(t->s, "(")) {
    if (++p->depth > 128) { p->err = astrdup("expression nested too deeply"); return NULL; }
    Expr *e = parse_or(p); p->depth--;
    if (!e) return NULL;
    Token *c = ep_peek(p);
    if (!c || c->t != 3 || strcmp(c->s, ")")) { p->err = astrdup("expected )"); return NULL; }
    p->pos++;
    return e;
  }
  if (t->t == 2) {
    if (!strcmp(t->s, "true")) { Expr *e = expr_new(X_LIT); e->lit = vbool(1); return e; }
    if (!strcmp(t->s, "false")) { Expr *e = expr_new(X_LIT); e->lit = vbool(0); return e; }
    if (!valid_name(t->s)) {
      p->err = astrcat("unknown variable (invalid or reserved name): ", t->s);
      return NULL;
    }
    Expr *node = expr_new(X_VAR); node->name = t->s;
    char *display = t->s;
    for (;;) {
      if (ep_peek_op(p, ".")) {
        p->pos++;
        Token *f = ep_peek(p);
        if (!f || f->t != 2 || !valid_field(f->s)) {
          p->err = astrdup("field name expected after ."); return NULL;
        }
        p->pos++;
        Expr *fe = expr_new(X_FIELD); fe->l = node; fe->name = f->s; node = fe;
        display = astrcat(astrcat(display, "."), f->s);
      } else if (ep_peek_op(p, "(")) {
        p->pos++;
        if (++p->depth > 128) { p->err = astrdup("expression nested too deeply"); return NULL; }
        Expr *call = expr_new(X_CALL); call->l = node; call->display = display;
        int cap = 4; call->args = aalloc(sizeof(Expr*) * (size_t)cap); call->nargs = 0;
        if (!ep_peek_op(p, ")")) {
          for (;;) {
            Expr *a = parse_or(p);
            if (!a) return NULL;
            if (call->nargs == cap) {
              cap *= 2;
              Expr **na = aalloc(sizeof(Expr*) * (size_t)cap);
              memcpy(na, call->args, sizeof(Expr*) * (size_t)call->nargs);
              call->args = na;
            }
            call->args[call->nargs++] = a;
            if (!ep_peek_op(p, ",")) break;
            p->pos++;
          }
        }
        p->depth--;
        Token *c = ep_peek(p);
        if (!c || c->t != 3 || strcmp(c->s, ")")) { p->err = astrdup("expected )"); return NULL; }
        p->pos++;
        return call;
      } else break;
    }
    return node;
  }
  p->err = astrcat("unexpected token ", t->s ? t->s : "");
  return NULL;
}
static Expr *parse_unary(ExprParser *p) {
  if (ep_peek_op(p, "-") || ep_peek_op(p, "!")) {
    int neg = ep_peek_op(p, "-");
    p->pos++;
    if (++p->depth > 128) { p->err = astrdup("expression nested too deeply"); return NULL; }
    Expr *l = parse_unary(p); p->depth--;
    if (!l) return NULL;
    Expr *e = expr_new(neg ? X_NEG : X_NOT); e->l = l; return e;
  }
  return parse_atom(p);
}
static Expr *parse_mul(ExprParser *p) {
  Expr *l = parse_unary(p); if (!l) return NULL;
  while (ep_peek(p) && ep_peek(p)->t == 3 &&
         (!strcmp(ep_peek(p)->s,"*") || !strcmp(ep_peek(p)->s,"/") || !strcmp(ep_peek(p)->s,"%"))) {
    char *op = ep_peek(p)->s; p->pos++;
    Expr *r = parse_unary(p); if (!r) return NULL;
    Expr *e = expr_new(X_BIN); e->op = op; e->l = l; e->r = r; l = e;
  }
  return l;
}
static Expr *parse_add(ExprParser *p) {
  Expr *l = parse_mul(p); if (!l) return NULL;
  while (ep_peek_op(p, "+") || ep_peek_op(p, "-")) {
    char *op = ep_peek(p)->s; p->pos++;
    Expr *r = parse_mul(p); if (!r) return NULL;
    Expr *e = expr_new(X_BIN); e->op = op; e->l = l; e->r = r; l = e;
  }
  return l;
}
static int is_cmp_op(const char *s) {
  return !strcmp(s,"==")||!strcmp(s,"!=")||!strcmp(s,"<")||!strcmp(s,">")||
         !strcmp(s,"<=")||!strcmp(s,">=");
}
static Expr *parse_cmp(ExprParser *p) {
  Expr *l = parse_add(p); if (!l) return NULL;
  Token *t = ep_peek(p);
  if (t && t->t == 3 && is_cmp_op(t->s)) {
    char *op = t->s; p->pos++;
    Expr *r = parse_add(p); if (!r) return NULL;
    Token *t2 = ep_peek(p);
    if (t2 && t2->t == 3 && is_cmp_op(t2->s)) {
      p->err = astrdup("chained comparisons are not allowed; use &&");
      return NULL;
    }
    Expr *e = expr_new(X_BIN); e->op = op; e->l = l; e->r = r; return e;
  }
  return l;
}
static Expr *parse_and(ExprParser *p) {
  Expr *l = parse_cmp(p); if (!l) return NULL;
  while (ep_peek_op(p, "&&")) {
    p->pos++;
    Expr *r = parse_cmp(p); if (!r) return NULL;
    Expr *e = expr_new(X_AND); e->l = l; e->r = r; l = e;
  }
  return l;
}
static Expr *parse_or(ExprParser *p) {
  Expr *l = parse_and(p); if (!l) return NULL;
  while (ep_peek_op(p, "||")) {
    p->pos++;
    Expr *r = parse_and(p); if (!r) return NULL;
    Expr *e = expr_new(X_OR); e->l = l; e->r = r; l = e;
  }
  return l;
}
/* AST cache keyed by source text (JS parseExpr caches too) */
typedef struct ExprCache { char *src; Expr *ast; char *err; struct ExprCache *next; } ExprCache;
static ExprCache *expr_cache[1024];
static unsigned hash_str(const char *s) {
  unsigned h = 5381;
  while (*s) h = h * 33 + (unsigned char)*s++;
  return h & 1023;
}
static Expr *parse_expr(const char *src, char **err) {
  unsigned h = hash_str(src);
  for (ExprCache *c = expr_cache[h]; c; c = c->next)
    if (!strcmp(c->src, src)) { *err = c->err; return c->ast; }
  ExprParser p; memset(&p, 0, sizeof p);
  int cap = 16; p.toks = aalloc(sizeof(Token) * (size_t)cap); p.ntoks = 0;
  const char *s = src; size_t len = strlen(src), i = 0;
  char *lex_err = NULL;
  while (i < len && !lex_err) {
    char c = s[i];
    if (isspace((unsigned char)c)) { i++; continue; }
    Token tok; memset(&tok, 0, sizeof tok);
    if (isdigit((unsigned char)c) || (c == '.' && isdigit((unsigned char)s[i+1]))) {
      /* JS number regex: \d+(\.\d*)? | \.\d+ , optional exponent */
      size_t j = i;
      while (isdigit((unsigned char)s[j])) j++;
      if (s[j] == '.') { j++; while (isdigit((unsigned char)s[j])) j++; }
      if (s[j] == 'e' || s[j] == 'E') {
        size_t k = j + 1;
        if (s[k] == '+' || s[k] == '-') k++;
        if (isdigit((unsigned char)s[k])) {
          while (isdigit((unsigned char)s[k])) k++;
          j = k;
        }
      }
      char after = s[j];
      if (isalnum((unsigned char)after) || after == '_' || after == '.') {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, "malformed number in expression: ");
        sb_putn(&sb, s + i, j - i + 1);
        lex_err = sb.buf; break;
      }
      tok.t = 0; tok.num = strtod(astrndup(s + i, j - i), NULL);
      i = j;
    } else if (c == '"' || c == '\'') {
      const char *close = strchr(s + i + 1, c);
      if (!close) { lex_err = astrdup("unterminated string"); break; }
      tok.t = 1; tok.s = astrndup(s + i + 1, (size_t)(close - (s + i + 1)));
      i = (size_t)(close - s) + 1;
    } else if (isalpha((unsigned char)c) || c == '_') {
      size_t j = i;
      while (isalnum((unsigned char)s[j]) || s[j] == '_') j++;
      tok.t = 2; tok.s = astrndup(s + i, j - i);
      i = j;
    } else {
      const char *two_ops[] = {"==","!=","<=",">=","&&","||"};
      int matched = 0;
      for (int k = 0; k < 6; k++)
        if (!strncmp(s + i, two_ops[k], 2)) {
          tok.t = 3; tok.s = astrdup(two_ops[k]); i += 2; matched = 1; break;
        }
      if (!matched) {
        if (strchr("+-*/%<>()!,.", c)) {
          tok.t = 3; tok.s = astrndup(s + i, 1); i++;
        } else {
          StrBuf sb; sb_init(&sb);
          sb_puts(&sb, "bad character in expression: "); sb_putc(&sb, c);
          lex_err = sb.buf; break;
        }
      }
    }
    if (p.ntoks == cap) {
      cap *= 2;
      Token *nt = aalloc(sizeof(Token) * (size_t)cap);
      memcpy(nt, p.toks, sizeof(Token) * (size_t)p.ntoks); p.toks = nt;
    }
    p.toks[p.ntoks++] = tok;
  }
  Expr *ast = NULL;
  if (lex_err) p.err = lex_err;
  else if (p.ntoks > 2048) {
    StrBuf sb; sb_init(&sb); char nb[16]; snprintf(nb, sizeof nb, "%d", p.ntoks);
    sb_puts(&sb, "expression too large ("); sb_puts(&sb, nb);
    sb_puts(&sb, " tokens, max 2048)");
    p.err = sb.buf;
  } else if (!p.ntoks) p.err = astrdup("empty expression");
  else {
    ast = parse_or(&p);
    if (ast && p.pos < p.ntoks) {
      p.err = astrcat("trailing tokens in expression: ", src);
      ast = NULL;
    }
  }
  ExprCache *entry = aalloc(sizeof(ExprCache));
  entry->src = astrdup(src); entry->ast = ast; entry->err = p.err;
  entry->next = expr_cache[h]; expr_cache[h] = entry;
  *err = p.err;
  return ast;
}

/* ---------- validator (fail-closed gate, validator.mjs mirror) ---------- */
typedef struct { char **items; int n, cap; } StrSet;
static int set_has(StrSet *s, const char *x) {
  for (int i = 0; i < s->n; i++) if (!strcmp(s->items[i], x)) return 1;
  return 0;
}
static void set_add(StrSet *s, const char *x) {
  if (set_has(s, x)) return;
  if (s->n == s->cap) {
    int cap = s->cap ? s->cap * 2 : 16;
    char **ni = aalloc(sizeof(char*) * (size_t)cap);
    if (s->items) memcpy(ni, s->items, sizeof(char*) * (size_t)s->n);
    s->items = ni; s->cap = cap;
  }
  s->items[s->n++] = astrdup(x);
}
static int starts_with(const char *s, const char *pre) {
  return !strncmp(s, pre, strlen(pre));
}
static const char *skip_ws(const char *s) { while (*s && isspace((unsigned char)*s)) s++; return s; }
/* match "name = rest" (validator \S+ form); returns name or NULL */
static int match_assign(const char *frame, char **name, char **rest) {
  const char *p = frame;
  while (*p && !isspace((unsigned char)*p) && *p != '=') p++;
  if (p == frame) return 0;
  /* JS \S+ is greedy but backtracks so \s*=\s* can match: name may
   * contain '=' only if a later '=' satisfies; names with '=' then
   * fail valid_name anyway. Take first '=' split like runtime. */
  const char *q = skip_ws(p);
  if (*q != '=') return 0;
  *name = astrndup(frame, (size_t)(p - frame));
  *rest = astrdup(skip_ws(q + 1));
  return 1;
}
/* LOOP counted form: var from A to B (greedy A: last " to ") */
static int match_loop_counted(const char *frame, char **var, char **from, char **to) {
  const char *p = frame;
  while (*p && !isspace((unsigned char)*p)) p++;
  if (p == frame) return 0;
  const char *q = skip_ws(p);
  if (q == p || strncmp(q, "from", 4) || !isspace((unsigned char)q[4])) return 0;
  const char *a_start = skip_ws(q + 4);
  /* find last whitespace+to+whitespace */
  const char *best = NULL, *best_end = NULL;
  for (const char *s = a_start; *s; s++) {
    if (isspace((unsigned char)*s)) {
      const char *t = skip_ws(s);
      if (!strncmp(t, "to", 2) && isspace((unsigned char)t[2])) {
        best = s; best_end = skip_ws(t + 2);
      }
    }
  }
  if (!best || best == a_start || !*best_end) return 0;
  *var = astrndup(frame, (size_t)(p - frame));
  *from = trim_dup(a_start, (size_t)(best - a_start));
  *to = astrdup(best_end);
  return 1;
}
static int match_loop_while(const char *frame, char **expr) {
  if (strncmp(frame, "while", 5) || !isspace((unsigned char)frame[5])) return 0;
  *expr = astrdup(skip_ws(frame + 5));
  return (*expr)[0] != 0;
}
static char *check_expr(const char *src, const char *what, StrSet *user_names) {
  char *err = NULL;
  Expr *ast = parse_expr(src, &err);
  if (!ast) {
    StrBuf sb; sb_init(&sb);
    sb_puts(&sb, what); sb_puts(&sb, ": "); sb_puts(&sb, err);
    return sb.buf;
  }
  /* walk for unshadowed builtin arity */
  Expr **stack = aalloc(sizeof(Expr *) * 4096); int sp = 0;
  stack[sp++] = ast;
  while (sp) {
    Expr *n = stack[--sp];
    if (!n) continue;
    if (n->kind == X_CALL) {
      if (n->l->kind == X_VAR) {
        int bi = builtin_index(n->l->name);
        if (bi >= 0 && !set_has(user_names, n->l->name) &&
            n->nargs != BUILTINS[bi].arity) {
          StrBuf sb; sb_init(&sb); char nb[32];
          sb_puts(&sb, what); sb_puts(&sb, ": "); sb_puts(&sb, n->l->name);
          snprintf(nb, sizeof nb, " expects %d args, got %d", BUILTINS[bi].arity, n->nargs);
          sb_puts(&sb, nb);
          return sb.buf;
        }
      }
      if (sp < 4090) stack[sp++] = n->l;
      for (int i = 0; i < n->nargs && sp < 4090; i++) stack[sp++] = n->args[i];
    } else {
      if (n->l && sp < 4090) stack[sp++] = n->l;
      if (n->r && sp < 4090) stack[sp++] = n->r;
    }
  }
  return NULL;
}
/* returns 1 PASS; held/source filled */
static int validate_program(Program *prog, char **reason, StrSet *held, char **source) {
  Line *L = prog->lines; int n = prog->n;
  #define FAIL(msg) do { *reason = (msg); return 0; } while (0)
  if (strcmp(L[0].head, "ASL")) FAIL(astrdup("ASL gate must be first"));
  const char *once[] = {"ASL","GOAL","REPORT"};
  for (int k = 0; k < 3; k++) {
    int count = 0;
    for (int i = 0; i < n; i++) if (!strcmp(L[i].head, once[k])) count++;
    if (count > 1) FAIL(astrcat("duplicate ", once[k]));
  }
  int has_goal = 0, has_report = 0;
  for (int i = 0; i < n; i++) {
    if (!strcmp(L[i].head, "GOAL")) has_goal = 1;
    if (!strcmp(L[i].head, "REPORT")) has_report = 1;
  }
  if (!has_goal) FAIL(astrdup("GOAL required"));
  if (!has_report && strcmp(L[n-1].head, "STOP")) FAIL(astrdup("REPORT required"));
  if (strcmp(L[n-1].head, "REPORT") && strcmp(L[n-1].head, "STOP"))
    FAIL(astrdup("REPORT or STOP must be last"));
  {
    const char *colon = strchr(L[0].frame, ':');
    char *src = trim_dup(L[0].frame, colon ? (size_t)(colon - L[0].frame) : strlen(L[0].frame));
    for (char *p = src; *p; p++) *p = (char)tolower((unsigned char)*p);
    *source = src;
    if (strcmp(src,"creator") && strcmp(src,"system") &&
        strcmp(src,"agent") && strcmp(src,"external"))
      FAIL(astrdup("ASL source must be one of creator/system/agent/external"));
  }
  int seen_hold = 0, seen_act = 0, seen_stop = 0, seen_context = 0, seen_predict = 0;
  for (int i = 0; i < n; i++) {
    Line *l = &L[i];
    if (seen_stop) FAIL(astrdup("nothing may follow STOP"));
    if (!strcmp(l->head, "HOLD")) {
      seen_hold = 1;
      for (int j = 0; j < l->nitems; j++) {
        int nw; char **words = split_words(l->items[j], &nw);
        for (int k = 0; k < nw; k++) set_add(held, stem_word(words[k]));
      }
    }
    if ((!strcmp(l->head,"SHK") || !strcmp(l->head,"TNQ")) && !l->depth)
      FAIL(astrcat(l->head, " requires depth @N/@K/@S/@J"));
    if (!strcmp(l->head,"ACT") || !strcmp(l->head,"DELEGATE")) {
      if (!strcmp(*source, "external")) {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, "external source cannot command "); sb_puts(&sb, l->head);
        sb_puts(&sb, "; ASK the creator");
        FAIL(sb.buf);
      }
      if (!seen_hold) FAIL(astrcat("HOLD detention must come before ", l->head));
      int nw; char **words = split_words(l->frame, &nw);
      StrSet bad = {0};
      for (int k = 0; k < nw; k++)
        if (set_has(held, stem_word(words[k]))) set_add(&bad, words[k]);
      if (bad.n) {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, "detention violation: "); sb_puts(&sb, l->head);
        sb_puts(&sb, " touches held [");
        for (int k = 0; k < bad.n; k++) { if (k) sb_puts(&sb, ", "); sb_puts(&sb, bad.items[k]); }
        sb_putc(&sb, ']');
        FAIL(sb.buf);
      }
      seen_act = 1;
    }
    if (!strcmp(l->head, "CONTEXT")) seen_context = 1;
    if (!strcmp(l->head, "TARGET") && !seen_context)
      FAIL(astrdup("TARGET requires CONTEXT first (JEPA order)"));
    if (!strcmp(l->head,"PREDICT") || !strcmp(l->head,"ROLLOUT")) {
      if (!seen_context) FAIL(astrcat(l->head, " requires CONTEXT first (JEPA order)"));
      if (!seen_hold) FAIL(astrcat("HOLD detention must come before ", l->head));
      int nw; char **words = split_words(l->frame, &nw);
      StrSet bad = {0};
      for (int k = 0; k < nw; k++)
        if (set_has(held, stem_word(words[k]))) set_add(&bad, words[k]);
      if (bad.n) {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, "detention violation: "); sb_puts(&sb, l->head);
        sb_puts(&sb, " touches held [");
        for (int k = 0; k < bad.n; k++) { if (k) sb_puts(&sb, ", "); sb_puts(&sb, bad.items[k]); }
        sb_putc(&sb, ']');
        FAIL(sb.buf);
      }
      seen_predict = 1;
    }
    if (!strcmp(l->head, "ENERGY")) {
      if (!seen_predict) FAIL(astrdup("ENERGY requires PREDICT or ROLLOUT first"));
      int digit = 0;
      for (const char *p = l->frame; *p; p++) if (isdigit((unsigned char)*p)) digit = 1;
      if (!digit) FAIL(astrdup("ENERGY needs numeric threshold [below x]"));
    }
    if (!strcmp(l->head, "COST")) {
      int digit = 0;
      for (const char *p = l->frame; *p; p++) if (isdigit((unsigned char)*p)) digit = 1;
      if (!digit) FAIL(astrdup("COST needs numeric budget [max x]"));
    }
    if (!strcmp(l->head, "STOP")) seen_stop = 1;
  }
  if (seen_act) {
    int act_at = -1, ver_at = -1;
    for (int i = 0; i < n; i++) {
      if (!strcmp(L[i].head,"ACT") || !strcmp(L[i].head,"DELEGATE")) act_at = i;
      if (!strcmp(L[i].head,"VERIFY")) ver_at = i;
    }
    if (ver_at == -1 || ver_at < act_at)
      FAIL(astrdup("VERIFY must follow every ACT and DELEGATE"));
  }
  /* user-defined names (builtin shadowing) */
  StrSet user_names = {0};
  for (int i = 0; i < n; i++) {
    Line *l = &L[i];
    if (!strcmp(l->head, "FN")) {
      char *copy = astrdup(l->frame);
      for (char *tok = strtok(copy, " \t"); tok; tok = strtok(NULL, " \t"))
        set_add(&user_names, tok);
    }
    if (!strcmp(l->head,"SET") || !strcmp(l->head,"LIST") || !strcmp(l->head,"RECORD")) {
      const char *p = l->frame;
      if (*p >= 'a' && *p <= 'z') {
        const char *q = p;
        while ((*q >= 'a' && *q <= 'z') || isdigit((unsigned char)*q) || *q == '_') q++;
        set_add(&user_names, astrndup(p, (size_t)(q - p)));
      }
    }
    if (!strcmp(l->head, "MODULE") || !strcmp(l->head, "IMPORT"))
      set_add(&user_names, trim_dup(l->frame, strlen(l->frame)));
    if (!strcmp(l->head, "LOOP")) {
      char *var, *from, *to;
      if (match_loop_counted(l->frame, &var, &from, &to)) set_add(&user_names, var);
    }
  }
  /* programming core static gate */
  typedef struct { const char *head; int else_seen; } Block;
  Block *stack = aalloc(sizeof(Block) * (size_t)(n + 1));
  int sp = 0;
  for (int i = 0; i < n; i++) {
    Line *l = &L[i];
    int in_module = 0;
    for (int j = sp - 1; j >= 0; j--) {
      if (!strcmp(stack[j].head, "FN")) break;
      if (!strcmp(stack[j].head, "MODULE")) { in_module = 1; break; }
    }
    if (in_module && strcmp(l->head,"FN") && strcmp(l->head,"WHEN") &&
        strcmp(l->head,"ELSE") && strcmp(l->head,"LOOP") && strcmp(l->head,"END"))
      FAIL(astrcat("MODULE body may only define FN, got ", l->head));
    char *bad = NULL;
    if (!strcmp(l->head, "WHEN")) {
      bad = check_expr(l->frame, "WHEN", &user_names); if (bad) FAIL(bad);
      stack[sp].head = "WHEN"; stack[sp].else_seen = 0; sp++;
    } else if (!strcmp(l->head, "LOOP")) {
      char *expr, *var, *from, *to;
      if (match_loop_while(l->frame, &expr)) {
        bad = check_expr(expr, "LOOP while", &user_names); if (bad) FAIL(bad);
      } else if (match_loop_counted(l->frame, &var, &from, &to)) {
        if (!valid_name(var)) FAIL(astrcat("LOOP variable name invalid: ", var));
        bad = check_expr(from, "LOOP from", &user_names);
        if (!bad) bad = check_expr(to, "LOOP to", &user_names);
        if (bad) FAIL(bad);
      } else FAIL(astrdup("LOOP needs [i from a to b] or [while expr]"));
      stack[sp].head = "LOOP"; stack[sp].else_seen = 0; sp++;
    } else if (!strcmp(l->head, "FN")) {
      char *copy = astrdup(l->frame);
      char *parts[256]; int np = 0;
      for (char *tok = strtok(copy, " \t"); tok && np < 256; tok = strtok(NULL, " \t"))
        parts[np++] = tok;
      if (!np || !valid_name(parts[0]))
        FAIL(astrcat("FN name invalid: ", np ? parts[0] : ""));
      for (int a = 1; a < np; a++) {
        if (!valid_name(parts[a]))
          FAIL(astrcat("FN parameter name invalid: ", parts[a]));
        for (int b = 1; b < a; b++)
          if (!strcmp(parts[a], parts[b]))
            FAIL(astrcat("duplicate FN parameter ", parts[a]));
      }
      stack[sp].head = "FN"; stack[sp].else_seen = 0; sp++;
    } else if (!strcmp(l->head, "MODULE")) {
      if (sp) FAIL(astrdup("MODULE must be top-level (no nested MODULE, none inside FN/WHEN/LOOP)"));
      if (!valid_name(trim_dup(l->frame, strlen(l->frame))))
        FAIL(astrdup("MODULE needs [name]"));
      stack[sp].head = "MODULE"; stack[sp].else_seen = 0; sp++;
    } else if (!strcmp(l->head, "ELSE")) {
      if (!sp || strcmp(stack[sp-1].head, "WHEN")) FAIL(astrdup("ELSE without WHEN"));
      if (stack[sp-1].else_seen) FAIL(astrdup("duplicate ELSE in WHEN block"));
      stack[sp-1].else_seen = 1;
    } else if (!strcmp(l->head, "END")) {
      if (!sp) FAIL(astrdup("END without block"));
      sp--;
    } else if (!strcmp(l->head, "RETURN")) {
      int in_fn = 0;
      for (int j = 0; j < sp; j++) if (!strcmp(stack[j].head, "FN")) in_fn = 1;
      if (!in_fn) FAIL(astrdup("RETURN outside FN"));
      bad = check_expr(l->frame, "RETURN", &user_names); if (bad) FAIL(bad);
    } else if (!strcmp(l->head, "SET")) {
      char *name, *rest;
      if (!match_assign(l->frame, &name, &rest) || !valid_name(name) || !rest[0])
        FAIL(astrdup("SET needs [name = expression]"));
      bad = check_expr(rest, "SET", &user_names); if (bad) FAIL(bad);
    } else if (!strcmp(l->head, "PRINT")) {
      bad = check_expr(l->frame, "PRINT", &user_names); if (bad) FAIL(bad);
    } else if (!strcmp(l->head, "LIST")) {
      char *name, *rest;
      if (!match_assign(l->frame, &name, &rest) || !valid_name(name))
        FAIL(astrdup("LIST needs [name = values]"));
      if (rest[0]) {
        int np; char **parts = split_top(rest, &np);
        for (int k = 0; k < np; k++) {
          if (!parts[k][0]) FAIL(astrdup("LIST has an empty item"));
          bad = check_expr(parts[k], "LIST", &user_names); if (bad) FAIL(bad);
        }
      }
    } else if (!strcmp(l->head, "PUSH")) {
      int np; char **parts = split_top(l->frame, &np);
      if (np != 2 || !valid_name(parts[0]) || !parts[1][0])
        FAIL(astrdup("PUSH needs [name, value]"));
      bad = check_expr(parts[1], "PUSH", &user_names); if (bad) FAIL(bad);
    } else if (!strcmp(l->head, "SETAT")) {
      int np; char **parts = split_top(l->frame, &np);
      if (np != 3 || !valid_name(parts[0]) || !parts[1][0] || !parts[2][0])
        FAIL(astrdup("SETAT needs [name, index, value]"));
      bad = check_expr(parts[1], "SETAT index", &user_names);
      if (!bad) bad = check_expr(parts[2], "SETAT value", &user_names);
      if (bad) FAIL(bad);
    } else if (!strcmp(l->head, "INTERFACE")) {
      /* Name [extends Name] = field: type (, field: type)* */
      const char *p = l->frame;
      int ok = isupper((unsigned char)*p);
      if (ok) { while (isalnum((unsigned char)*p) || *p == '_') p++; }
      p = skip_ws(p);
      if (ok && starts_with(p, "extends") && isspace((unsigned char)p[7])) {
        p = skip_ws(p + 7);
        if (!isupper((unsigned char)*p)) ok = 0;
        while (isalnum((unsigned char)*p) || *p == '_') p++;
        p = skip_ws(p);
      }
      if (ok) { if (*p != '=') ok = 0; else p = skip_ws(p + 1); }
      int fields = 0;
      while (ok && *p) {
        if (!(isalpha((unsigned char)*p) || *p == '_')) { ok = 0; break; }
        while (isalnum((unsigned char)*p) || *p == '_') p++;
        p = skip_ws(p);
        if (*p != ':') { ok = 0; break; }
        p = skip_ws(p + 1);
        if (!(isalnum((unsigned char)*p) || *p == '_')) { ok = 0; break; }
        while (isalnum((unsigned char)*p) || *p == '_') p++;
        fields++;
        p = skip_ws(p);
        if (*p == ',') { p = skip_ws(p + 1); continue; }
        break;
      }
      if (!ok || !fields || *p)
        FAIL(astrdup("INTERFACE needs [Name = field: type, ...]"));
    } else if (!strcmp(l->head, "RECORD")) {
      /* name [: Type] = fields */
      const char *p = l->frame;
      while (*p && !isspace((unsigned char)*p) && *p != '=' && *p != ':') p++;
      char *name = astrndup(l->frame, (size_t)(p - l->frame));
      const char *q = skip_ws(p);
      if (*q == ':') {
        q = skip_ws(q + 1);
        if (!isupper((unsigned char)*q)) FAIL(astrdup("RECORD needs [name = field: value, ...]"));
        while (isalnum((unsigned char)*q) || *q == '_') q++;
        q = skip_ws(q);
      }
      if (!valid_name(name) || *q != '=')
        FAIL(astrdup("RECORD needs [name = field: value, ...]"));
      char *rest = astrdup(skip_ws(q + 1));
      if (rest[0]) {
        int np; char **parts = split_top(rest, &np);
        for (int k = 0; k < np; k++) {
          const char *fp = parts[k];
          while (isalnum((unsigned char)*fp) || *fp == '_') fp++;
          char *fname = astrndup(parts[k], (size_t)(fp - parts[k]));
          const char *fq = skip_ws(fp);
          if (!valid_field(fname) || *fq != ':' || !skip_ws(fq + 1)[0])
            FAIL(astrcat("RECORD field needs name: value, got ", parts[k]));
          bad = check_expr(skip_ws(fq + 1), "RECORD", &user_names);
          if (bad) FAIL(bad);
        }
      }
    } else if (!strcmp(l->head, "SETF")) {
      int np; char **parts = split_top(l->frame, &np);
      if (np != 3 || !valid_name(parts[0]) || !valid_field(parts[1]) || !parts[2][0])
        FAIL(astrdup("SETF needs [name, field, value]"));
      bad = check_expr(parts[2], "SETF", &user_names); if (bad) FAIL(bad);
    } else if (!strcmp(l->head, "IMPORT")) {
      char *name = trim_dup(l->frame, strlen(l->frame));
      int ok = name[0] >= 'a' && name[0] <= 'z';
      for (const char *p = name; *p && ok; p++)
        if (!((*p >= 'a' && *p <= 'z') || isdigit((unsigned char)*p) || *p == '_' || *p == '-')) ok = 0;
      if (!ok) FAIL(astrdup("IMPORT needs [module-name]"));
    } else if (!strcmp(l->head, "VERIFY")) {
      if (l->op == '?') { /* natural-language assertion */ }
      else if (starts_with(l->frame, "last") &&
               isspace((unsigned char)l->frame[4]) &&
               starts_with(skip_ws(l->frame + 4), "==") &&
               skip_ws(skip_ws(l->frame + 4) + 2)[0]) { }
      else if (starts_with(l->frame, "contains:") &&
               skip_ws(l->frame + 9)[0]) { }
      else { bad = check_expr(l->frame, "VERIFY", &user_names); if (bad) FAIL(bad); }
    }
  }
  if (sp) FAIL(astrcat("unclosed block ", stack[sp-1].head));
  for (int i = 0; i < n; i++) if (!strcmp(L[i].head, "REPORT")) {
    int nw; char **words = split_words(L[i].frame, &nw);
    int proof = 0, ledger = 0, no = 0;
    for (int k = 0; k < nw; k++) {
      if (!strcmp(words[k], "proof")) proof = 1;
      if (!strcmp(words[k], "ledger")) ledger = 1;
      if (!strcmp(words[k], "no")) no = 1;
    }
    if (!(proof && ledger && !no)) FAIL(astrdup("REPORT must carry [ledger, proof]"));
    break;
  }
  return 1;
  #undef FAIL
}

/* ---------- environments ---------- */
struct Env {
  char **names; Value *vals; int len, cap; Env *parent;
};
static Env *env_new(Env *parent) {
  Env *e = aalloc(sizeof(Env)); e->parent = parent; return e;
}
static int env_index(Env *e, const char *name) {
  for (int i = 0; i < e->len; i++) if (!strcmp(e->names[i], name)) return i;
  return -1;
}
static void env_set(Env *e, const char *name, Value v) {
  int i = env_index(e, name);
  if (i >= 0) { e->vals[i] = v; return; }
  if (e->len == e->cap) {
    int cap = e->cap ? e->cap * 2 : 8;
    char **names = aalloc(sizeof(char*) * (size_t)cap);
    Value *vals = aalloc(sizeof(Value) * (size_t)cap);
    if (e->names) { memcpy(names, e->names, sizeof(char*) * (size_t)e->len);
                    memcpy(vals, e->vals, sizeof(Value) * (size_t)e->len); }
    e->names = names; e->vals = vals; e->cap = cap;
  }
  e->names[e->len] = (char *)name; /* arena-lived, no dup */
  e->vals[e->len] = v; e->len++;
}
static int env_has(Env *e, const char *name) {
  if (env_index(e, name) >= 0) return 1;
  if (e->parent) return env_has(e->parent, name);
  return builtin_index(name) >= 0;
}
static Value env_get(Env *e, const char *name) {
  int i = env_index(e, name);
  if (i >= 0) return e->vals[i];
  if (e->parent) return env_get(e->parent, name);
  int bi = builtin_index(name);
  if (bi >= 0) { Value v = vnull(); v.t = V_BUILTIN; v.builtin = bi; return v; }
  return vnull();
}

/* ---------- runtime state ---------- */
static Program *g_prog;
static int *g_match, *g_else;
static long long g_steps = 0, g_max_steps = 1000000;
static int g_max_steps_explicit = 0;
static int g_fn_depth = 0;
static char *g_status, *g_reason;
static Value g_last;
static char *g_prev_hash;
static long long g_trace_count = 0;
static int g_trace_none = 0; /* compile mode: JS host mirror traceMode none */
static List *g_output;
typedef struct { char *tool; char **args; int nargs; Value result; } ToolResult;
static ToolResult *g_results; static int g_nresults = 0, g_results_cap = 0;
static Rec *g_memory; /* string values, insertion order */
typedef struct { char *key; char **items; int n, cap; } LinkEntry;
static LinkEntry *g_links; static int g_nlinks = 0, g_links_cap = 0;
static StrSet g_held;
static const char *g_import_dir = NULL;
static const char *g_files_dir = NULL;
static double g_last_energy; static int g_has_energy = 0;
static double g_cost_budget; static int g_has_cost = 0;

static char g_prev_buf[65];
/* noinline: 4KB compose buffer must not inflate exec_range's
 * recursive frame */
__attribute__((noinline)) static void record_line_impl(Line *l, const char *result) {
  /* proof-per-line is the interpreter hot cost (JS pays it too):
   * manual compose, no snprintf/alloc on the common path */
  char stack_buf[4096];
  size_t lp = strlen(g_prev_hash), lh = strlen(l->head),
         lf = strlen(l->frame), lr = result ? strlen(result) : 0;
  size_t need = lp + lh + lf + lr + 48;
  char *buf = need <= sizeof stack_buf ? stack_buf : aalloc(need);
  char *w = buf;
  memcpy(w, g_prev_hash, lp); w += lp; *w++ = '|';
  char nb[32]; int nn = 0;
  long long count = g_trace_count;
  if (!count) nb[nn++] = '0';
  else {
    char rev[32]; int rn = 0;
    while (count) { rev[rn++] = (char)('0' + count % 10); count /= 10; }
    while (rn) nb[nn++] = rev[--rn];
  }
  memcpy(w, nb, (size_t)nn); w += nn; *w++ = '|';
  memcpy(w, l->head, lh); w += lh; *w++ = '|';
  memcpy(w, l->frame, lf); w += lf; *w++ = '|';
  if (result) { memcpy(w, result, lr); w += lr; }
  Sha256 h; sha_init(&h);
  sha_update(&h, (const unsigned char *)buf, (size_t)(w - buf));
  sha_final_hex(&h, g_prev_buf);
  g_prev_hash = g_prev_buf;
  g_trace_count++;
}

/* trace-none must not evaluate the result expression either:
 * display_value(growing list) per PUSH is O(n^2) arena retention */
#define record_line(l, r) do { if (!g_trace_none) record_line_impl(l, r); } while (0)

/* ---------- expression evaluation ---------- */
static Value eval_expr(Expr *e, Env *env);
static Value invoke_value(Value callee, Value *args, int nargs, const char *name);
static Value field_of(Value obj, const char *name) {
  if (obj.t != V_REC) { set_errf("field access .%s needs a record", name); return vnull(); }
  int i = rec_index(obj.rec, name);
  if (i < 0) { set_errf("no field %s", name); return vnull(); }
  return obj.rec->vals[i];
}
static Value resolve_callee(Expr *node, Env *env) {
  if (node->kind == X_VAR) {
    if (!env_has(env, node->name)) { set_errf("unknown variable %s", node->name); return vnull(); }
    return env_get(env, node->name);
  }
  if (node->kind == X_FIELD) {
    Value base = resolve_callee(node->l, env);
    if (g_err) return vnull();
    return field_of(base, node->name);
  }
  set_err("not callable"); return vnull();
}
static Value apply_binary(const char *op, Value l, Value r) {
  if (!strcmp(op, "+")) {
    if (l.t == V_NUM && r.t == V_NUM) return vnum(l.num + r.num);
    int ls = l.t==V_STR||l.t==V_NUM||l.t==V_BOOL;
    int rs = r.t==V_STR||r.t==V_NUM||r.t==V_BOOL;
    if ((l.t == V_STR || r.t == V_STR) && ls && rs)
      return vstr(astrcat(display_value(l), display_value(r)));
    StrBuf sb; sb_init(&sb);
    sb_puts(&sb, "+ needs numbers or string concatenation, got ");
    sb_puts(&sb, type_name(l)); sb_puts(&sb, " + "); sb_puts(&sb, type_name(r));
    set_err(sb.buf); return vnull();
  }
  if (!strcmp(op,"-") || !strcmp(op,"*") || !strcmp(op,"/") || !strcmp(op,"%")) {
    if (l.t != V_NUM || r.t != V_NUM) {
      StrBuf sb; sb_init(&sb);
      sb_puts(&sb, op); sb_puts(&sb, " needs numbers, got ");
      sb_puts(&sb, type_name(l)); sb_putc(&sb, ' '); sb_puts(&sb, op);
      sb_putc(&sb, ' '); sb_puts(&sb, type_name(r));
      set_err(sb.buf); return vnull();
    }
    if ((!strcmp(op,"/") || !strcmp(op,"%")) && r.num == 0) {
      set_err(!strcmp(op,"/") ? "division by zero" : "modulo by zero");
      return vnull();
    }
    if (!strcmp(op,"-")) return vnum(l.num - r.num);
    if (!strcmp(op,"*")) return vnum(l.num * r.num);
    if (!strcmp(op,"/")) return vnum(l.num / r.num);
    return vnum(fmod(l.num, r.num));
  }
  if (!strcmp(op, "==") || !strcmp(op, "!=")) {
    int eq;
    if (l.t != r.t) eq = 0;
    else switch (l.t) {
      case V_NULL: eq = 1; break;
      case V_BOOL: eq = l.boolean == r.boolean; break;
      case V_NUM: eq = l.num == r.num; break;
      case V_STR: eq = !strcmp(l.str, r.str); break;
      case V_LIST: eq = l.list == r.list; break;
      case V_REC: eq = l.rec == r.rec; break;
      case V_FN: eq = l.fn == r.fn; break;
      default: eq = l.builtin == r.builtin; break;
    }
    return vbool(!strcmp(op, "==") ? eq : !eq);
  }
  /* comparisons */
  int ok = (l.t == V_NUM && r.t == V_NUM) || (l.t == V_STR && r.t == V_STR);
  if (!ok) {
    StrBuf sb; sb_init(&sb);
    sb_puts(&sb, op); sb_puts(&sb, " needs two numbers or two strings, got ");
    sb_puts(&sb, type_name(l)); sb_putc(&sb, ' '); sb_puts(&sb, op);
    sb_putc(&sb, ' '); sb_puts(&sb, type_name(r));
    set_err(sb.buf); return vnull();
  }
  int cmp = l.t == V_NUM
    ? (l.num < r.num ? -1 : l.num > r.num ? 1 : 0)
    : utf16_cmp(l.str, r.str);
  if (l.t == V_NUM && (isnan(l.num) || isnan(r.num))) return vbool(0);
  if (!strcmp(op,"<")) return vbool(cmp < 0);
  if (!strcmp(op,">")) return vbool(cmp > 0);
  if (!strcmp(op,"<=")) return vbool(cmp <= 0);
  return vbool(cmp >= 0);
}
static Value eval_expr(Expr *e, Env *env) {
  if (g_err || g_halt_signal) return vnull();
  switch (e->kind) {
    case X_LIT: return e->lit;
    case X_VAR: {
      for (Env *e2 = env; e2; e2 = e2->parent) {
        int idx = env_index(e2, e->name);
        if (idx >= 0) return e2->vals[idx];
      }
      int bi = builtin_index(e->name);
      if (bi >= 0) { Value v = vnull(); v.t = V_BUILTIN; v.builtin = bi; return v; }
      set_errf("unknown variable %s", e->name); return vnull();
    }
    case X_FIELD: {
      Value base = eval_expr(e->l, env);
      if (g_err) return vnull();
      return field_of(base, e->name);
    }
    case X_CALL: {
      Value callee = resolve_callee(e->l, env);
      if (g_err) return vnull();
      /* stack args: arena is never freed, per-call arg arrays were
       * a major arena cost in compiler self-compile */
      Value stack_args[16];
      Value *args = e->nargs <= 16 ? stack_args
        : aalloc(sizeof(Value) * (size_t)e->nargs);
      for (int i = 0; i < e->nargs; i++) {
        args[i] = eval_expr(e->args[i], env);
        if (g_err || g_halt_signal) return vnull();
      }
      return invoke_value(callee, args, e->nargs, e->display);
    }
    case X_NEG: {
      Value v = eval_expr(e->l, env);
      if (g_err) return vnull();
      if (v.t != V_NUM) { set_errf("unary - needs a number, got %s", type_name(v)); return vnull(); }
      return vnum(-v.num);
    }
    case X_NOT: {
      Value v = eval_expr(e->l, env);
      if (g_err) return vnull();
      return vbool(!truthy(v));
    }
    case X_AND: {
      Value l = eval_expr(e->l, env);
      if (g_err || !truthy(l)) return vbool(0);
      Value r = eval_expr(e->r, env);
      if (g_err) return vnull();
      return vbool(truthy(r));
    }
    case X_OR: {
      Value l = eval_expr(e->l, env);
      if (g_err) return vnull();
      if (truthy(l)) return vbool(1);
      Value r = eval_expr(e->r, env);
      if (g_err) return vnull();
      return vbool(truthy(r));
    }
    default: {
      Value l = eval_expr(e->l, env);
      if (g_err || g_halt_signal) return vnull();
      Value r = eval_expr(e->r, env);
      if (g_err || g_halt_signal) return vnull();
      return apply_binary(e->op, l, r);
    }
  }
}
static Value eval_text(const char *src, Env *env) {
  char *err = NULL;
  Expr *ast = parse_expr(src, &err);
  if (!ast) { set_err(err); return vnull(); }
  return eval_expr(ast, env);
}

/* ---------- builtins implementation ---------- */
static int need_list(Value v, const char *name) {
  if (v.t != V_LIST) { set_errf("%s needs a list", name); return 0; }
  return 1;
}
static char *need_str(Value v, const char *name) {
  if (v.t == V_STR) return v.str;
  if (v.t == V_NUM || v.t == V_BOOL) return display_value(v);
  StrBuf sb; sb_init(&sb);
  sb_puts(&sb, name); sb_puts(&sb, " needs a string, got ");
  sb_puts(&sb, type_name(v));
  set_err(sb.buf); return NULL;
}
static void tojson_sb(StrBuf *sb, Value v, Seen *seen, int *failed) {
  if (*failed) return;
  switch (v.t) {
    case V_NULL: sb_puts(sb, "null"); return;
    case V_BOOL: sb_puts(sb, v.boolean ? "true" : "false"); return;
    case V_NUM:
      if (isnan(v.num) || isinf(v.num)) sb_puts(sb, "null");
      else if (v.num == floor(v.num) &&
               fabs(v.num) < 9007199254740992.0) {
        char nb[32];
        int nn = snprintf(nb, sizeof nb, "%lld", (long long)v.num);
        sb_putn(sb, nb, (size_t)nn);
      } else sb_puts(sb, js_num(v.num));
      return;
    case V_STR: json_escape(sb, v.str); return;
    case V_FN: case V_BUILTIN:
      set_err("tojson needs a JSON value, got function"); *failed = 1; return;
    case V_LIST: {
      if (seen_has(seen, v.list)) {
        set_err("tojson needs a JSON-serializable value"); *failed = 1; return;
      }
      int pushed = seen->n < 1024;
      if (pushed) seen->ptrs[seen->n++] = v.list;
      sb_putc(sb, '[');
      for (int i = 0; i < v.list->len; i++) {
        if (i) sb_putc(sb, ',');
        tojson_sb(sb, v.list->items[i], seen, failed);
      }
      sb_putc(sb, ']');
      if (pushed) seen->n--;
      return;
    }
    case V_REC: {
      if (seen_has(seen, v.rec)) {
        set_err("tojson needs a JSON-serializable value"); *failed = 1; return;
      }
      int pushed = seen->n < 1024;
      if (pushed) seen->ptrs[seen->n++] = v.rec;
      int *order = rec_order(v.rec);
      sb_putc(sb, '{');
      for (int i = 0; i < v.rec->len; i++) {
        if (i) sb_putc(sb, ',');
        json_escape(sb, v.rec->keys[order[i]]);
        sb_putc(sb, ':');
        tojson_sb(sb, v.rec->vals[order[i]], seen, failed);
      }
      sb_putc(sb, '}');
      if (pushed) seen->n--;
      return;
    }
  }
}
/* JSON parser for fromjson */
typedef struct { const char *p; int depth; } JsonParser;
static Value json_parse_value(JsonParser *jp);
static void json_ws(JsonParser *jp) {
  while (*jp->p==' '||*jp->p=='\t'||*jp->p=='\n'||*jp->p=='\r') jp->p++;
}
static char *json_parse_string(JsonParser *jp) {
  if (*jp->p != '"') return NULL;
  jp->p++;
  StrBuf sb; sb_init(&sb);
  while (*jp->p && *jp->p != '"') {
    unsigned char c = (unsigned char)*jp->p;
    if (c == '\\') {
      jp->p++;
      switch (*jp->p) {
        case '"': sb_putc(&sb, '"'); jp->p++; break;
        case '\\': sb_putc(&sb, '\\'); jp->p++; break;
        case '/': sb_putc(&sb, '/'); jp->p++; break;
        case 'b': sb_putc(&sb, '\b'); jp->p++; break;
        case 'f': sb_putc(&sb, '\f'); jp->p++; break;
        case 'n': sb_putc(&sb, '\n'); jp->p++; break;
        case 'r': sb_putc(&sb, '\r'); jp->p++; break;
        case 't': sb_putc(&sb, '\t'); jp->p++; break;
        case 'u': {
          unsigned cp = 0;
          for (int i = 1; i <= 4; i++) {
            char h = jp->p[i];
            cp <<= 4;
            if (h >= '0' && h <= '9') cp |= (unsigned)(h - '0');
            else if (h >= 'a' && h <= 'f') cp |= (unsigned)(h - 'a' + 10);
            else if (h >= 'A' && h <= 'F') cp |= (unsigned)(h - 'A' + 10);
            else return NULL;
          }
          jp->p += 5;
          if (cp >= 0xD800 && cp <= 0xDBFF &&
              jp->p[0] == '\\' && jp->p[1] == 'u') {
            unsigned lo = 0; int ok = 1;
            for (int i = 2; i <= 5; i++) {
              char h = jp->p[i]; lo <<= 4;
              if (h >= '0' && h <= '9') lo |= (unsigned)(h - '0');
              else if (h >= 'a' && h <= 'f') lo |= (unsigned)(h - 'a' + 10);
              else if (h >= 'A' && h <= 'F') lo |= (unsigned)(h - 'A' + 10);
              else ok = 0;
            }
            if (ok && lo >= 0xDC00 && lo <= 0xDFFF) {
              cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
              jp->p += 6;
            }
          }
          sb_put_cp(&sb, cp);
          break;
        }
        default: return NULL;
      }
    } else if (c < 0x20) return NULL;
    else { sb_putc(&sb, (char)c); jp->p++; }
  }
  if (*jp->p != '"') return NULL;
  jp->p++;
  return sb.buf;
}
static Value json_parse_value(JsonParser *jp) {
  json_ws(jp);
  if (++jp->depth > 512) { set_err("fromjson: JSON nested too deeply"); jp->depth--; return vnull(); }
  Value out = vnull();
  char c = *jp->p;
  if (c == '{') {
    jp->p++;
    Rec *r = rec_new();
    json_ws(jp);
    if (*jp->p == '}') jp->p++;
    else for (;;) {
      json_ws(jp);
      char *key = json_parse_string(jp);
      if (!key) { set_err("fromjson: invalid JSON"); break; }
      json_ws(jp);
      if (*jp->p != ':') { set_err("fromjson: invalid JSON"); break; }
      jp->p++;
      Value v = json_parse_value(jp);
      if (g_err) break;
      rec_set(r, key, v);
      json_ws(jp);
      if (*jp->p == ',') { jp->p++; continue; }
      if (*jp->p == '}') { jp->p++; break; }
      set_err("fromjson: invalid JSON"); break;
    }
    out = vrec(r);
  } else if (c == '[') {
    jp->p++;
    List *l = list_new();
    json_ws(jp);
    if (*jp->p == ']') jp->p++;
    else for (;;) {
      Value v = json_parse_value(jp);
      if (g_err) break;
      list_push(l, v);
      json_ws(jp);
      if (*jp->p == ',') { jp->p++; continue; }
      if (*jp->p == ']') { jp->p++; break; }
      set_err("fromjson: invalid JSON"); break;
    }
    out = vlist(l);
  } else if (c == '"') {
    char *s = json_parse_string(jp);
    if (!s) set_err("fromjson: invalid JSON");
    else out = vstr(s);
  } else if (!strncmp(jp->p, "true", 4)) { jp->p += 4; out = vbool(1); }
  else if (!strncmp(jp->p, "false", 5)) { jp->p += 5; out = vbool(0); }
  else if (!strncmp(jp->p, "null", 4)) { jp->p += 4; out = vnull(); }
  else {
    /* strict JSON number grammar: strtod alone accepts hex,
     * +1, .5, 1., 01, NaN, Infinity — JSON.parse rejects all */
    const char *q = jp->p;
    if (*q == '-') q++;
    if (*q == '0') q++;
    else if (*q >= '1' && *q <= '9') while (isdigit((unsigned char)*q)) q++;
    else { set_err("fromjson: invalid JSON"); jp->depth--; return vnull(); }
    if (*q == '.') {
      q++;
      if (!isdigit((unsigned char)*q)) {
        set_err("fromjson: invalid JSON"); jp->depth--; return vnull();
      }
      while (isdigit((unsigned char)*q)) q++;
    }
    if (*q == 'e' || *q == 'E') {
      q++;
      if (*q == '+' || *q == '-') q++;
      if (!isdigit((unsigned char)*q)) {
        set_err("fromjson: invalid JSON"); jp->depth--; return vnull();
      }
      while (isdigit((unsigned char)*q)) q++;
    }
    char *end = NULL;
    double n = strtod(jp->p, &end);
    if (end != q) { set_err("fromjson: invalid JSON"); jp->depth--; return vnull(); }
    jp->p = q; out = vnum(n);
  }
  jp->depth--;
  return out;
}
static int sort_cmp_values(Value a, Value b) {
  double d = to_number(a) - to_number(b);
  if (isnan(d) || d == 0) return 0;
  return d < 0 ? -1 : 1;
}
static void stable_sort(Value *items, int n) {
  if (n < 2) return;
  Value *tmp = aalloc(sizeof(Value) * (size_t)n);
  for (int width = 1; width < n; width *= 2) {
    for (int i = 0; i < n; i += 2 * width) {
      int l = i, m = i + width < n ? i + width : n;
      int r = i + 2 * width < n ? i + 2 * width : n;
      int a = l, b = m, k = l;
      while (a < m && b < r)
        tmp[k++] = sort_cmp_values(items[a], items[b]) <= 0 ? items[a++] : items[b++];
      while (a < m) tmp[k++] = items[a++];
      while (b < r) tmp[k++] = items[b++];
    }
    memcpy(items, tmp, sizeof(Value) * (size_t)n);
  }
}
static Value call_builtin(int bi, Value *args) {
  const char *name = BUILTINS[bi].name;
  if (!strcmp(name, "get")) {
    if (!need_list(args[0], "get")) return vnull();
    double idx = args[1].t == V_NUM ? args[1].num : NAN;
    if (args[1].t != V_NUM || idx != floor(idx) || idx < 0 || idx >= args[0].list->len) {
      StrBuf sb; sb_init(&sb);
      sb_puts(&sb, "index "); sb_puts(&sb, display_value(args[1]));
      char nb[32]; snprintf(nb, sizeof nb, " out of bounds len %d", args[0].list->len);
      sb_puts(&sb, nb);
      set_err(sb.buf); return vnull();
    }
    return args[0].list->items[(int)idx];
  }
  if (!strcmp(name, "len")) {
    if (!need_list(args[0], "len")) return vnull();
    return vnum(args[0].list->len);
  }
  if (!strcmp(name, "sum") || !strcmp(name, "avg")) {
    if (!need_list(args[0], name)) return vnull();
    double s = 0;
    for (int i = 0; i < args[0].list->len; i++) s += to_number(args[0].list->items[i]);
    return vnum(!strcmp(name, "sum") ? s : s / args[0].list->len);
  }
  if (!strcmp(name, "getf")) {
    if (args[0].t != V_REC) { set_err("getf needs a record"); return vnull(); }
    /* JS: hasOwnProperty(obj, field) coerces field to string key */
    char *key = to_string(args[1]);
    int i = rec_index(args[0].rec, key);
    if (i < 0) { set_errf("no field %s", key); return vnull(); }
    return args[0].rec->vals[i];
  }
  if (!strcmp(name,"abs")||!strcmp(name,"min")||!strcmp(name,"max")||
      !strcmp(name,"sqrt")||!strcmp(name,"floor")||!strcmp(name,"ceil")||
      !strcmp(name,"round")||!strcmp(name,"pow")) {
    double a = to_number(args[0]);
    if (!strcmp(name,"abs")) return vnum(fabs(a));
    if (!strcmp(name,"min")) { double b = to_number(args[1]);
      return vnum(isnan(a)||isnan(b) ? NAN : a < b ? a : b); }
    if (!strcmp(name,"max")) { double b = to_number(args[1]);
      return vnum(isnan(a)||isnan(b) ? NAN : a > b ? a : b); }
    if (!strcmp(name,"sqrt")) {
      if (a < 0) { set_err("sqrt of negative"); return vnull(); }
      return vnum(sqrt(a));
    }
    if (!strcmp(name,"floor")) return vnum(floor(a));
    if (!strcmp(name,"ceil")) return vnum(ceil(a));
    if (!strcmp(name,"round")) {
      /* Math.round: floor(x+0.5) misrounds 0.49999999999999994 */
      if (isnan(a) || isinf(a) || a == 0) return vnum(a);
      double r = floor(a);
      if (a - r >= 0.5) r += 1;
      if (r == 0 && a < 0) r = -0.0;
      return vnum(r);
    }
    return vnum(pow(a, to_number(args[1])));
  }
  if (!strcmp(name,"upper") || !strcmp(name,"lower")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    StrBuf sb; sb_init(&sb);
    int up = !strcmp(name, "upper");
    uint32_t prev_cp = 0;
    while (*s) {
      uint32_t cp; int adv = utf8_decode(s, &cp); s += adv;
      uint32_t orig_cp = cp;
      /* JS full-Unicode case folding, common ranges + specials;
       * rarer scripts pass through (documented bound) */
      if (up) {
        if (cp == 0xDF) { sb_puts(&sb, "SS"); continue; }
        if (cp == 0x131) cp = 'I';
        else if (cp == 0x17F) cp = 'S';
        else if (cp >= 0xFB00 && cp <= 0xFB04) {
          static const char *lig[] = {"FF","FI","FL","FFI","FFL"};
          sb_puts(&sb, lig[cp - 0xFB00]); continue;
        }
        else if (cp >= 'a' && cp <= 'z') cp -= 32;
        else if (cp >= 0xE0 && cp <= 0xFE && cp != 0xF7) cp -= 32;
        else if (cp >= 0x3B1 && cp <= 0x3C1) cp -= 32;
        else if (cp >= 0x3C3 && cp <= 0x3CB) cp -= 32;
        else if (cp == 0x3C2) cp = 0x3A3;
        else if (cp >= 0x430 && cp <= 0x44F) cp -= 32;
        else if (cp >= 0x450 && cp <= 0x45F) cp -= 80;
      } else {
        if (cp == 0x130) { sb_puts(&sb, "i\xcc\x87"); continue; }
        if (cp >= 'A' && cp <= 'Z') cp += 32;
        else if (cp >= 0xC0 && cp <= 0xDE && cp != 0xD7) cp += 32;
        else if (cp >= 0x391 && cp <= 0x3A1) cp += 32;
        else if (cp == 0x3A3) {
          /* final sigma: word-final Σ lowers to ς in JS */
          uint32_t next_cp = 0;
          if (*s) utf8_decode(s, &next_cp);
          int prev_letter = (prev_cp >= 0x391 && prev_cp <= 0x3CB) ||
            (prev_cp >= 'A' && prev_cp <= 'Z') ||
            (prev_cp >= 'a' && prev_cp <= 'z');
          int next_letter = (next_cp >= 0x391 && next_cp <= 0x3CB) ||
            (next_cp >= 'A' && next_cp <= 'Z') ||
            (next_cp >= 'a' && next_cp <= 'z');
          cp = prev_letter && !next_letter ? 0x3C2 : 0x3C3;
        }
        else if (cp > 0x3A3 && cp <= 0x3AB) cp += 32;
        else if (cp >= 0x410 && cp <= 0x42F) cp += 32;
        else if (cp >= 0x400 && cp <= 0x40F) cp += 80;
      }
      sb_put_cp(&sb, cp);
      prev_cp = orig_cp;
    }
    return vstr(sb.buf);
  }
  if (!strcmp(name, "trim")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    return vstr(trim_str(s));
  }
  if (!strcmp(name, "tlen")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    return vnum(utf16_len(s));
  }
  if (!strcmp(name,"contains")||!strcmp(name,"starts")||!strcmp(name,"ends")||
      !strcmp(name,"indexof")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    char *part = need_str(args[1], name); if (!part) return vnull();
    if (!strcmp(name,"contains")) return vbool(strstr(s, part) != NULL);
    if (!strcmp(name,"starts")) return vbool(starts_with(s, part));
    if (!strcmp(name,"ends")) {
      size_t ls = strlen(s), lp = strlen(part);
      return vbool(ls >= lp && !strcmp(s + ls - lp, part));
    }
    const char *found = strstr(s, part);
    if (!found) return vnum(-1);
    return vnum(utf16_len(astrndup(s, (size_t)(found - s))));
  }
  if (!strcmp(name, "split")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    char *sep = need_str(args[1], name); if (!sep) return vnull();
    List *l = list_new();
    if (!sep[0]) {
      while (*s) {
        uint32_t cp; int adv = utf8_decode(s, &cp);
        list_push(l, vstr(astrndup(s, (size_t)adv)));
        s += adv;
      }
      return vlist(l);
    }
    const char *p = s; size_t lsep = strlen(sep);
    for (;;) {
      const char *found = strstr(p, sep);
      if (!found) { list_push(l, vstr(astrdup(p))); break; }
      list_push(l, vstr(astrndup(p, (size_t)(found - p))));
      p = found + lsep;
    }
    return vlist(l);
  }
  if (!strcmp(name, "join")) {
    if (!need_list(args[0], "join")) return vnull();
    char *sep = need_str(args[1], name); if (!sep) return vnull();
    StrBuf sb; sb_init(&sb);
    for (int i = 0; i < args[0].list->len; i++) {
      if (i) sb_puts(&sb, sep);
      char *part = need_str(args[0].list->items[i], "join");
      if (!part) return vnull();
      sb_puts(&sb, part);
    }
    return vstr(sb.buf);
  }
  if (!strcmp(name, "reverse")) {
    if (!need_list(args[0], "reverse")) return vnull();
    List *l = list_new();
    for (int i = args[0].list->len - 1; i >= 0; i--) list_push(l, args[0].list->items[i]);
    return vlist(l);
  }
  if (!strcmp(name, "sort")) {
    if (!need_list(args[0], "sort")) return vnull();
    List *l = list_new();
    for (int i = 0; i < args[0].list->len; i++) list_push(l, args[0].list->items[i]);
    stable_sort(l->items, l->len);
    return vlist(l);
  }
  if (!strcmp(name,"maxlist") || !strcmp(name,"minlist")) {
    if (!need_list(args[0], name)) return vnull();
    int is_max = !strcmp(name, "maxlist");
    double best = is_max ? -INFINITY : INFINITY;
    for (int i = 0; i < args[0].list->len; i++) {
      double x = to_number(args[0].list->items[i]);
      if (isnan(x)) return vnum(NAN);
      if (is_max ? x > best : x < best) best = x;
    }
    return vnum(best);
  }
  if (!strcmp(name, "tojson")) {
    StrBuf sb; sb_init(&sb); Seen seen; seen.n = 0; int failed = 0;
    tojson_sb(&sb, args[0], &seen, &failed);
    if (failed) return vnull();
    return vstr(sb.buf);
  }
  if (!strcmp(name, "fromjson")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    JsonParser jp = {s, 0};
    Value v = json_parse_value(&jp);
    if (g_err) return vnull();
    json_ws(&jp);
    if (*jp.p) { set_err("fromjson: invalid JSON"); return vnull(); }
    return v;
  }
  if (!strcmp(name, "substr")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    int len = utf16_len(s);
    double da = to_number(args[1]), db = to_number(args[2]);
    long long a = isnan(da) ? 0 : (long long)da;
    long long b = isnan(db) ? 0 : (long long)db;
    if (a < 0) a += len;
    if (a < 0) a = 0;
    if (a > len) a = len;
    if (b < 0) b += len;
    if (b < 0) b = 0;
    if (b > len) b = len;
    if (b <= a) return vstr(astrdup(""));
    const char *pa = utf16_at(s, (int)a), *pb = utf16_at(s, (int)b);
    return vstr(astrndup(pa, (size_t)(pb - pa)));
  }
  if (!strcmp(name, "charat")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    double di = to_number(args[1]);
    long long i = isnan(di) ? 0 : (long long)di;
    if (i < 0 || i >= utf16_len(s)) return vstr(astrdup(""));
    const char *p = utf16_at(s, (int)i);
    uint32_t cp; int adv = utf8_decode(p, &cp);
    (void)cp;
    return vstr(astrndup(p, (size_t)adv));
  }
  if (!strcmp(name, "chr")) {
    double d = to_number(args[0]);
    unsigned unit = isnan(d) || isinf(d) ? 0 : (unsigned)((long long)d & 0xFFFF);
    StrBuf sb; sb_init(&sb);
    sb_put_cp(&sb, unit == 0 ? 0xFFFD : unit); /* NUL bound */
    return vstr(sb.buf);
  }
  if (!strcmp(name, "codeat")) {
    char *s = need_str(args[0], name); if (!s) return vnull();
    double di = to_number(args[1]);
    long long i = isnan(di) ? 0 : (long long)di;
    if (i < 0 || i > INT_MAX) return vnum(NAN);
    int unit = utf16_unit_at(s, (int)i);
    return vnum(unit < 0 ? NAN : unit);
  }
  set_errf("unknown function %s", name);
  return vnull();
}

/* ---------- execution engine ---------- */
enum { SIG_NORMAL, SIG_RETURN, SIG_HALT };
static Value g_return_value;
static Env *g_global_env = NULL;
static int exec_range(int start, int end, Env *env, Rec *module_rec);

static Value invoke_value(Value callee, Value *args, int nargs, const char *name) {
  if (callee.t == V_FN) {
    Fn *fn = callee.fn;
    if (nargs != fn->nparams) {
      StrBuf sb; sb_init(&sb); char nb[64];
      sb_puts(&sb, name);
      snprintf(nb, sizeof nb, " expects %d args, got %d", fn->nparams, nargs);
      sb_puts(&sb, nb); set_err(sb.buf); return vnull();
    }
    if (g_fn_depth >= 600) {
      /* C stack bound: 20000 overflowed the stack before the cap
       * fired (ASan stack-overflow); 600 fails closed cleanly (ASan + 2MB-stack frames too) */
      set_err("call depth cap 600 exceeded (native bound)");
      return vnull();
    }
    Env *env = env_new(fn->closure ? fn->closure : g_global_env);
    for (int i = 0; i < nargs; i++) env_set(env, fn->params[i], args[i]);
    g_fn_depth++;
    int sig = exec_range(fn->start + 1, fn->end, env, NULL);
    g_fn_depth--;
    if (sig == SIG_HALT) {
      if (g_err_kind == 2) return vnull(); /* step cap: caller line records */
      if (!g_err) g_halt_signal = 1;
      return vnull();
    }
    if (sig == SIG_RETURN) return g_return_value;
    return vnull();
  }
  if (callee.t == V_BUILTIN) {
    int want = BUILTINS[callee.builtin].arity;
    if (nargs != want) {
      StrBuf sb; sb_init(&sb); char nb[64];
      sb_puts(&sb, name);
      snprintf(nb, sizeof nb, " expects %d args, got %d", want, nargs);
      sb_puts(&sb, nb); set_err(sb.buf); return vnull();
    }
    return call_builtin(callee.builtin, args);
  }
  set_errf("not callable: %s", name);
  return vnull();
}

/* memory + links (REMEMBER/LINK) */
static LinkEntry *link_entry(const char *key, int create) {
  for (int i = 0; i < g_nlinks; i++)
    if (!strcmp(g_links[i].key, key)) return &g_links[i];
  if (!create) return NULL;
  if (g_nlinks == g_links_cap) {
    int cap = g_links_cap ? g_links_cap * 2 : 16;
    LinkEntry *nl = aalloc(sizeof(LinkEntry) * (size_t)cap);
    if (g_links) memcpy(nl, g_links, sizeof(LinkEntry) * (size_t)g_nlinks);
    g_links = nl; g_links_cap = cap;
  }
  LinkEntry *e = &g_links[g_nlinks++];
  memset(e, 0, sizeof *e); e->key = astrdup(key);
  return e;
}
static void link_add(const char *a, const char *b) {
  const char *pairs[2][2] = {{a,b},{b,a}};
  for (int i = 0; i < 2; i++) {
    LinkEntry *e = link_entry(pairs[i][0], 1);
    int found = 0;
    for (int j = 0; j < e->n; j++) if (!strcmp(e->items[j], pairs[i][1])) found = 1;
    if (!found) {
      if (e->n == e->cap) {
        int cap = e->cap ? e->cap * 2 : 8;
        char **ni = aalloc(sizeof(char*) * (size_t)cap);
        if (e->items) memcpy(ni, e->items, sizeof(char*) * (size_t)e->n);
        e->items = ni; e->cap = cap;
      }
      e->items[e->n++] = astrdup(pairs[i][1]);
    }
  }
  int ia = rec_index(g_memory, a), ib = rec_index(g_memory, b);
  if (ia >= 0) rec_set(g_memory, b, g_memory->vals[ia]);
  else if (ib >= 0) rec_set(g_memory, a, g_memory->vals[ib]);
}
__attribute__((noinline)) static void remember_value(const char *key, const char *value) {
  StrSet seen = {0};
  const char *queue[1024]; int qn = 0;
  set_add(&seen, key); queue[qn++] = key;
  while (qn) {
    const char *cur = queue[--qn];
    rec_set(g_memory, cur, vstr(astrdup(value)));
    LinkEntry *e = link_entry(cur, 0);
    if (e) for (int i = 0; i < e->n && qn < 1024; i++)
      if (!set_has(&seen, e->items[i])) {
        set_add(&seen, e->items[i]); queue[qn++] = e->items[i];
      }
  }
}

/* ---------- ACT tools (classified built-ins only) ---------- */
typedef struct { const char *name; const char *caps[2]; int ncap; } ToolDef;
static const ToolDef DEMO_TOOLS[] = {
  {"echo",{"compute",NULL},1},{"add",{"compute",NULL},1},
  {"upper",{"compute",NULL},1},{"count",{"compute",NULL},1}
};
static const ToolDef FILE_TOOLS[] = {
  {"readfile",{"read",NULL},1},{"writefile",{"write",NULL},1},
  {"listfiles",{"read",NULL},1}
};
static char *path_join(const char *a, const char *b) {
  if (!a[0]) return astrdup(b);
  if (a[strlen(a)-1] == '/') return astrcat(a, b);
  return astrcat(astrcat(a, "/"), b);
}
/* lexical normalize absolute path (. and .. resolved textually) */
static char *path_normalize(const char *path) {
  int absolute = path[0] == '/';
  char *copy = astrdup(path);
  char *parts[512]; int np = 0;
  for (char *tok = strtok(copy, "/"); tok; tok = strtok(NULL, "/")) {
    if (!strcmp(tok, ".")) continue;
    if (!strcmp(tok, "..")) { if (np) np--; continue; }
    if (np < 512) parts[np++] = tok;
  }
  StrBuf sb; sb_init(&sb);
  if (absolute) sb_putc(&sb, '/');
  for (int i = 0; i < np; i++) { if (i) sb_putc(&sb, '/'); sb_puts(&sb, parts[i]); }
  if (!sb.len) sb_puts(&sb, absolute ? "/" : ".");
  return sb.buf;
}
static char *absolute_path(const char *path) {
  if (path[0] == '/') return path_normalize(path);
  char cwd[4096];
  if (!getcwd(cwd, sizeof cwd)) return path_normalize(path);
  return path_normalize(path_join(cwd, path));
}
/* fileTools containment mirror: sibling-prefix + symlink law */
static char *safe_file_path(const char *name) {
  char *root = absolute_path(g_files_dir);
  char *real0 = realpath(root, NULL);
  if (real0) { root = astrdup(real0); free(real0); }
  char *file = path_normalize(path_join(root, name));
  size_t lr = strlen(root);
  if (strcmp(file, root) && !(starts_with(file, root) && file[lr] == '/')) {
    set_err("path escapes file directory"); return NULL;
  }
  char *real_root = realpath(root, NULL);
  if (!real_root) return file;
  /* walk components below root; any symlink component escapes */
  const char *rel = file + lr;
  char *cur = astrdup(real_root);
  char *copy = astrdup(rel);
  for (char *tok = strtok(copy, "/"); tok; tok = strtok(NULL, "/")) {
    cur = path_join(cur, tok);
    struct stat st;
    if (lstat(cur, &st) != 0) break;
    if (S_ISLNK(st.st_mode)) {
      free(real_root);
      set_err("path escapes file directory"); return NULL;
    }
  }
  free(real_root);
  return file;
}
static int mkdir_p(const char *dir) {
  char *copy = astrdup(dir);
  for (char *p = copy + 1; *p; p++) {
    if (*p == '/') { *p = 0; mkdir(copy, 0777); *p = '/'; }
  }
  return mkdir(copy, 0777);
}
static int cmp_str(const void *a, const void *b) {
  return strcmp(*(char *const *)a, *(char *const *)b);
}
__attribute__((noinline)) static Value run_tool(const char *name, char **args, int nargs) {
  StrBuf sb; sb_init(&sb);
  if (!strcmp(name, "echo")) {
    for (int i = 0; i < nargs; i++) { if (i) sb_puts(&sb, ", "); sb_puts(&sb, args[i]); }
    return vstr(sb.buf);
  }
  if (!strcmp(name, "add")) {
    double s = 0;
    for (int i = 0; i < nargs; i++) s += js_number_of_string(args[i]);
    return vnum(s);
  }
  if (!strcmp(name, "upper")) {
    for (int i = 0; i < nargs; i++) { if (i) sb_putc(&sb, ' '); sb_puts(&sb, args[i]); }
    Value in = vstr(sb.buf);
    return call_builtin(builtin_index("upper"), &in);
  }
  if (!strcmp(name, "count")) {
    for (int i = 0; i < nargs; i++) { if (i) sb_putc(&sb, ' '); sb_puts(&sb, args[i]); }
    return vnum(utf16_len(sb.buf));
  }
  if (!strcmp(name, "readfile")) {
    char *file = safe_file_path(nargs ? args[0] : "undefined");
    if (!file) return vnull();
    struct stat fst;
    if (stat(file, &fst) == 0 && S_ISDIR(fst.st_mode)) {
      set_errf("cannot read file %s", nargs ? args[0] : ""); return vnull();
    }
    FILE *f = fopen(file, "rb");
    if (!f) { set_errf("cannot read file %s", nargs ? args[0] : ""); return vnull(); }
    StrBuf content; sb_init(&content);
    char buf[8192]; size_t r;
    while ((r = fread(buf, 1, sizeof buf, f)) > 0) sb_putn(&content, buf, r);
    fclose(f);
    return vstr(content.buf);
  }
  if (!strcmp(name, "writefile")) {
    mkdir_p(g_files_dir);
    char *file = safe_file_path(nargs ? args[0] : "undefined");
    if (!file) return vnull();
    for (int i = 1; i < nargs; i++) { if (i > 1) sb_putc(&sb, ' '); sb_puts(&sb, args[i]); }
    FILE *f = fopen(file, "wb");
    if (!f) { set_errf("cannot write file %s", nargs ? args[0] : ""); return vnull(); }
    fwrite(sb.buf, 1, sb.len, f);
    fclose(f);
    return vstr(astrdup("written"));
  }
  if (!strcmp(name, "listfiles")) {
    DIR *d = opendir(g_files_dir);
    if (!d) return vstr(astrdup(""));
    char **names = NULL; int n = 0, cap = 0;
    struct dirent *ent;
    while ((ent = readdir(d)) != NULL) {
      if (!strcmp(ent->d_name, ".") || !strcmp(ent->d_name, "..")) continue;
      if (n == cap) {
        cap = cap ? cap * 2 : 16;
        char **nn = aalloc(sizeof(char*) * (size_t)cap);
        if (names) memcpy(nn, names, sizeof(char*) * (size_t)n);
        names = nn;
      }
      names[n++] = astrdup(ent->d_name);
    }
    closedir(d);
    qsort(names, (size_t)n, sizeof(char*), cmp_str);
    for (int i = 0; i < n; i++) { if (i) sb_putc(&sb, ','); sb_puts(&sb, names[i]); }
    return vstr(sb.buf);
  }
  set_errf("unregistered tool %s", name);
  return vnull();
}
static const ToolDef *find_tool(const char *name, int delegate) {
  if (delegate) return NULL; /* native CLI registers no delegates */
  for (size_t i = 0; i < sizeof(DEMO_TOOLS)/sizeof(DEMO_TOOLS[0]); i++)
    if (!strcmp(DEMO_TOOLS[i].name, name)) return &DEMO_TOOLS[i];
  if (g_files_dir)
    for (size_t i = 0; i < sizeof(FILE_TOOLS)/sizeof(FILE_TOOLS[0]); i++)
      if (!strcmp(FILE_TOOLS[i].name, name)) return &FILE_TOOLS[i];
  return NULL;
}

typedef struct {
  int active, kind; /* 1 for, 2 while */
  char *var; double cur, end; char *expr;
} LoopState;
static int exec_range(int start, int end, Env *env, Rec *module_rec) {
  /* range-sized: program-sized here cost ~84KB arena per FN call
   * and made native self-compile exceed the memory cap */
  LoopState *loops = aalloc(sizeof(LoopState) * (size_t)(end > start ? end - start : 1));
  int pc = start;
  while (pc < end) {
    if (++g_steps > g_max_steps) {
      StrBuf sb; sb_init(&sb); char nb[32];
      snprintf(nb, sizeof nb, "%lld", g_max_steps);
      sb_puts(&sb, "step cap "); sb_puts(&sb, nb);
      sb_puts(&sb, " exceeded (infinite loop?)");
      g_err = sb.buf; g_err_kind = 2;
      return SIG_HALT;
    }
    Line *l = &g_prog->lines[pc];
    const char *head = l->head;
    int sig = SIG_NORMAL;
    int advance = 1;
    if (!strcmp(head, "MODULE")) {
      char *mod = trim_dup(l->frame, strlen(l->frame));
      Rec *obj = rec_new();
      env_set(env, mod, vrec(obj));
      int mend = g_match[pc];
      sig = exec_range(pc + 1, mend, env, obj);
      record_line(l, astrcat("module ", mod));
      if (sig != SIG_NORMAL) return sig;
      pc = mend + 1;
      continue;
    } else if (!strcmp(head, "LIST")) {
      char *name, *rest;
      match_assign(l->frame, &name, &rest);
      List *list = list_new();
      if (rest[0]) {
        int np; char **parts = split_top(rest, &np);
        for (int i = 0; i < np && !g_err && !g_halt_signal; i++)
          list_push(list, eval_text(parts[i], env));
      }
      if (!g_err && !g_halt_signal) {
        env_set(env, name, vlist(list));
        g_last = vlist(list);
        record_line(l, display_value(g_last));
      }
    } else if (!strcmp(head, "PUSH")) {
      int np; char **parts = split_top(l->frame, &np);
      char *name = trim_dup(parts[0], strlen(parts[0]));
      if (!env_has(env, name)) set_errf("unknown variable %s", name);
      else {
        Value arr = env_get(env, name);
        if (arr.t != V_LIST) set_errf("PUSH needs a list %s", parts[0]);
        else {
          Value v = eval_text(parts[1], env);
          if (!g_err && !g_halt_signal) {
            list_push(arr.list, v);
            g_last = arr;
            record_line(l, display_value(arr));
          }
        }
      }
    } else if (!strcmp(head, "SETAT")) {
      int np; char **parts = split_top(l->frame, &np);
      char *name = trim_dup(parts[0], strlen(parts[0]));
      if (!env_has(env, name)) set_errf("unknown variable %s", name);
      else {
        Value arr = env_get(env, name);
        if (arr.t != V_LIST) set_err("SETAT needs a list");
        else {
          Value idx = eval_text(parts[1], env);
          if (!g_err && !g_halt_signal) {
            if (idx.t != V_NUM || idx.num != floor(idx.num) ||
                idx.num < 0 || idx.num >= arr.list->len) {
              StrBuf sb; sb_init(&sb); char nb[32];
              sb_puts(&sb, "index "); sb_puts(&sb, display_value(idx));
              snprintf(nb, sizeof nb, " out of bounds len %d", arr.list->len);
              sb_puts(&sb, nb); set_err(sb.buf);
            } else {
              Value v = eval_text(parts[2], env);
              if (!g_err && !g_halt_signal) {
                arr.list->items[(int)idx.num] = v;
                g_last = arr;
                record_line(l, display_value(arr));
              }
            }
          }
        }
      }
    } else if (!strcmp(head, "INTERFACE")) {
      char *copy = astrdup(l->frame);
      char *name = strtok(copy, " \t=");
      record_line(l, astrcat("interface ", name ? name : ""));
    } else if (!strcmp(head, "RECORD")) {
      const char *p = l->frame;
      while (*p && !isspace((unsigned char)*p) && *p != '=' && *p != ':') p++;
      char *name = astrndup(l->frame, (size_t)(p - l->frame));
      const char *q = skip_ws(p);
      if (*q == ':') {
        q = skip_ws(q + 1);
        while (isalnum((unsigned char)*q) || *q == '_') q++;
        q = skip_ws(q);
      }
      char *rest = astrdup(skip_ws(q + 1)); /* q at '=' */
      Rec *obj = rec_new();
      if (rest[0]) {
        int np; char **parts = split_top(rest, &np);
        for (int i = 0; i < np && !g_err && !g_halt_signal; i++) {
          const char *fp = parts[i];
          while (isalnum((unsigned char)*fp) || *fp == '_') fp++;
          char *fname = astrndup(parts[i], (size_t)(fp - parts[i]));
          const char *fq = skip_ws(fp); /* at ':' */
          Value v = eval_text(skip_ws(fq + 1), env);
          if (!g_err && !g_halt_signal) rec_set(obj, fname, v);
        }
      }
      if (!g_err && !g_halt_signal) {
        env_set(env, name, vrec(obj));
        g_last = vrec(obj);
        record_line(l, display_value(g_last));
      }
    } else if (!strcmp(head, "SETF")) {
      int np; char **parts = split_top(l->frame, &np);
      char *name = trim_dup(parts[0], strlen(parts[0]));
      if (!env_has(env, name)) set_errf("unknown variable %s", name);
      else {
        Value obj = env_get(env, name);
        if (obj.t != V_REC) set_err("SETF needs a record");
        else {
          Value v = eval_text(parts[2], env);
          if (!g_err && !g_halt_signal) {
            rec_set(obj.rec, trim_dup(parts[1], strlen(parts[1])), v);
            g_last = obj;
            record_line(l, display_value(obj));
          }
        }
      }
    } else if (!strcmp(head, "FN")) {
      char *copy = astrdup(l->frame);
      /* arena, not stack: exec_range recurses per FN call and a
       * 2KB branch local made deep recursion overflow the stack */
      char **parts = aalloc(sizeof(char *) * 256); int np = 0;
      for (char *tok = strtok(copy, " \t"); tok && np < 256; tok = strtok(NULL, " \t"))
        parts[np++] = tok;
      if (!np) { set_err("FN needs [name params]"); }
      else {
      Fn *fn = aalloc(sizeof(Fn));
      fn->name = parts[0];
      fn->nparams = np - 1;
      fn->params = aalloc(sizeof(char*) * (size_t)(np > 1 ? np - 1 : 1));
      for (int i = 1; i < np; i++) fn->params[i-1] = parts[i];
      fn->start = pc; fn->end = g_match[pc]; fn->closure = env;
      if (module_rec) rec_set(module_rec, parts[0], vfn(fn));
      else env_set(env, parts[0], vfn(fn));
      record_line(l, "defined");
      pc = g_match[pc] + 1;
      continue;
      }
    } else if (!strcmp(head, "RETURN")) {
      Value v = eval_text(l->frame, env);
      if (!g_err && !g_halt_signal) {
        record_line(l, display_value(v));
        g_return_value = v;
        return SIG_RETURN;
      }
    } else if (!strcmp(head, "SET")) {
      if (!l->cache_name) match_assign(l->frame, &l->cache_name, &l->cache_rest);
      char *name = l->cache_name, *rest = l->cache_rest;
      Value v = eval_text(rest, env);
      if (!g_err && !g_halt_signal) {
        env_set(env, name, v);
        g_last = v;
        if (env == g_global_env)
          rec_set(g_memory, name, vstr(display_value(v)));
        record_line(l, display_value(v));
      }
    } else if (!strcmp(head, "PRINT")) {
      Value v = eval_text(l->frame, env);
      if (!g_err && !g_halt_signal) {
        list_push(g_output, v);
        g_last = v;
        record_line(l, display_value(v));
      }
    } else if (!strcmp(head, "WHEN")) {
      Value v = eval_text(l->frame, env);
      if (!g_err && !g_halt_signal) {
        int ok = truthy(v);
        record_line(l, ok ? "true" : "false");
        pc = ok ? pc + 1 : (g_else[pc] >= 0 ? g_else[pc] + 1 : g_match[pc] + 1);
        continue;
      }
    } else if (!strcmp(head, "ELSE")) {
      record_line(l, NULL);
      pc = g_match[pc] + 1;
      continue;
    } else if (!strcmp(head, "LOOP")) {
      LoopState *st = &loops[pc - start];
      if (!st->active) {
        char *var, *from, *to, *expr;
        if (match_loop_counted(l->frame, &var, &from, &to)) {
          Value cur = eval_text(from, env);
          Value endv = g_err || g_halt_signal ? vnull() : eval_text(to, env);
          if (!g_err && !g_halt_signal) {
            if (cur.t != V_NUM || endv.t != V_NUM)
              set_err("LOOP bounds must be numbers");
            else {
              st->active = 1; st->kind = 1; st->var = var;
              st->cur = cur.num; st->end = endv.num;
              env_set(env, var, vnum(st->cur));
            }
          }
        } else if (match_loop_while(l->frame, &expr)) {
          st->active = 1; st->kind = 2; st->expr = expr;
        }
      }
      if (!g_err && !g_halt_signal && st->active) {
        int go;
        if (st->kind == 1) go = st->cur <= st->end;
        else {
          Value v = eval_text(st->expr, env);
          go = !g_err && !g_halt_signal && truthy(v);
        }
        if (!g_err && !g_halt_signal) {
          record_line(l, go ? "iterate" : "done");
          if (!go) { st->active = 0; pc = g_match[pc] + 1; }
          else pc++;
          continue;
        }
      }
    } else if (!strcmp(head, "END")) {
      int open = g_match[pc];
      if (!strcmp(g_prog->lines[open].head, "LOOP")) {
        LoopState *st = &loops[open - start];
        if (st->active && st->kind == 1) {
          st->cur += 1;
          env_set(env, st->var, vnum(st->cur));
        }
        record_line(l, "loop-back");
        pc = open;
        continue;
      }
      record_line(l, NULL);
    } else if (!strcmp(head, "ACT") || !strcmp(head, "DELEGATE")) {
      int delegate = !strcmp(head, "DELEGATE");
      const char *colon = strchr(l->frame, ':');
      char *name = colon ? trim_dup(l->frame, (size_t)(colon - l->frame)) : NULL;
      int name_ok = name && isalpha((unsigned char)name[0]);
      if (name_ok) for (const char *p = name; *p; p++)
        if (!isalnum((unsigned char)*p) && *p != '_' && *p != '-') name_ok = 0;
      if (!name_ok) {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, head); sb_puts(&sb, " needs tool form [name: args]");
        set_err(sb.buf);
      } else {
        int nw; char **words = split_words(name, &nw);
        int name_bad = 0;
        for (int i = 0; i < nw; i++)
          if (set_has(&g_held, stem_word(words[i]))) name_bad = 1;
        const ToolDef *tool = find_tool(name, delegate);
        if (name_bad) {
          StrBuf sb; sb_init(&sb);
          sb_puts(&sb, "detention: tool "); sb_puts(&sb, name);
          sb_puts(&sb, " is held");
          set_err(sb.buf);
        } else if (!tool) {
          StrBuf sb; sb_init(&sb);
          sb_puts(&sb, "unregistered ");
          sb_puts(&sb, delegate ? "delegate " : "tool ");
          sb_puts(&sb, name);
          set_err(sb.buf);
        } else {
          StrSet bad_cap = {0};
          for (int i = 0; i < tool->ncap; i++)
            if (set_has(&g_held, stem_word(tool->caps[i])))
              set_add(&bad_cap, tool->caps[i]);
          if (bad_cap.n) {
            StrBuf sb; sb_init(&sb);
            sb_puts(&sb, "detention: tool "); sb_puts(&sb, name);
            sb_puts(&sb, " capability ");
            for (int i = 0; i < bad_cap.n; i++) {
              if (i) sb_putc(&sb, ',');
              sb_puts(&sb, bad_cap.items[i]);
            }
            sb_puts(&sb, " is held");
            set_err(sb.buf);
          } else {
            char *arg_text = trim_dup(colon + 1, strlen(colon + 1));
            char **args = NULL; int nargs = 0;
            if (arg_text[0]) {
              int cap = 8; args = aalloc(sizeof(char*) * (size_t)cap);
              const char *s = arg_text;
              for (;;) {
                const char *comma = strchr(s, ',');
                if (nargs == cap) {
                  cap *= 2;
                  char **na = aalloc(sizeof(char*) * (size_t)cap);
                  memcpy(na, args, sizeof(char*) * (size_t)nargs); args = na;
                }
                args[nargs++] = trim_dup(s, comma ? (size_t)(comma - s) : strlen(s));
                if (!comma) break;
                s = comma + 1;
              }
            }
            Value result = run_tool(name, args, nargs);
            if (!g_err) {
              g_last = result;
              if (g_nresults == g_results_cap) {
                int cap = g_results_cap ? g_results_cap * 2 : 16;
                ToolResult *nr = aalloc(sizeof(ToolResult) * (size_t)cap);
                if (g_results) memcpy(nr, g_results, sizeof(ToolResult) * (size_t)g_nresults);
                g_results = nr; g_results_cap = cap;
              }
              g_results[g_nresults].tool = name;
              g_results[g_nresults].args = args;
              g_results[g_nresults].nargs = nargs;
              g_results[g_nresults].result = result;
              g_nresults++;
              record_line(l, display_value(result));
            }
          }
        }
      }
    } else if (!strcmp(head, "REMEMBER")) {
      const char *colon = strchr(l->frame, ':');
      char *key = colon ? trim_dup(l->frame, (size_t)(colon - l->frame)) : NULL;
      int ok = key && key[0] >= 'a' && key[0] <= 'z';
      if (ok) for (const char *p = key; *p; p++)
        if (!((*p >= 'a' && *p <= 'z') || isdigit((unsigned char)*p) || *p == '_' || *p == '-')) ok = 0;
      if (!ok) set_err("REMEMBER needs [key: value]");
      else {
        char *value = trim_dup(colon + 1, strlen(colon + 1));
        remember_value(key, value);
        record_line(l, value);
      }
    } else if (!strcmp(head, "LINK")) {
      char *name, *rest;
      int ok = match_assign(l->frame, &name, &rest);
      if (ok) {
        const char *keys[2] = {name, rest};
        for (int i = 0; i < 2 && ok; i++) {
          if (!(keys[i][0] >= 'a' && keys[i][0] <= 'z')) ok = 0;
          for (const char *p = keys[i]; *p && ok; p++)
            if (!((*p >= 'a' && *p <= 'z') || isdigit((unsigned char)*p) || *p == '_' || *p == '-')) ok = 0;
        }
      }
      if (!ok) set_err("LINK needs [key = key]");
      else { link_add(name, rest); record_line(l, "linked"); }
    } else if (!strcmp(head, "VERIFY")) {
      if (l->op == '?') {
        set_err("VERIFY ? natural-language assertion cannot be mechanically verified");
      } else {
        int ok;
        const char *frame = l->frame;
        if (starts_with(frame, "last") && isspace((unsigned char)frame[4]) &&
            starts_with(skip_ws(frame + 4), "==")) {
          char *want = trim_dup(skip_ws(skip_ws(frame + 4) + 2),
                                strlen(skip_ws(skip_ws(frame + 4) + 2)));
          ok = !strcmp(display_value(g_last), want);
        } else if (starts_with(frame, "contains:")) {
          char *want = trim_dup(skip_ws(frame + 9), strlen(skip_ws(frame + 9)));
          ok = strstr(display_value(g_last), want) != NULL;
        } else {
          Value v = eval_text(frame, env);
          if (g_err || g_halt_signal) ok = 0;
          else ok = truthy(v);
        }
        if (!g_err && !g_halt_signal) {
          record_line(l, ok ? "pass" : "fail");
          if (!ok) {
            g_status = astrdup("FAIL");
            g_reason = astrcat("VERIFY failed: last=", display_value(g_last));
            return SIG_HALT;
          }
        }
      }
    } else if (!strcmp(head, "CONTEXT")) {
      record_line(l, "context");
    } else if (!strcmp(head, "TARGET")) {
      record_line(l, "target");
    } else if (!strcmp(head, "COST")) {
      const char *p = l->frame;
      while (*p && !isdigit((unsigned char)*p)) p++;
      g_cost_budget = strtod(p, NULL); g_has_cost = 1;
      record_line(l, js_num(g_cost_budget));
    } else if (!strcmp(head, "PREDICT") || !strcmp(head, "ROLLOUT")) {
      set_err("JEPA verbs need a trained JEPA injected into runtime");
    } else if (!strcmp(head, "ENERGY")) {
      if (!g_has_energy) set_err("ENERGY before PREDICT");
      else {
        const char *p = l->frame;
        while (*p && !isdigit((unsigned char)*p)) p++;
        double max = strtod(p, NULL);
        int ok = g_last_energy <= max;
        record_line(l, ok ? "pass" : "surprise");
        if (!ok) {
          g_status = astrdup("FAIL");
          StrBuf sb; sb_init(&sb); char nb[64];
          snprintf(nb, sizeof nb, "ENERGY surprise %.4f > ", g_last_energy);
          sb_puts(&sb, nb); sb_puts(&sb, js_num(max));
          sb_puts(&sb, ": SHK, ask or replan");
          g_reason = sb.buf;
          return SIG_HALT;
        }
      }
    } else if (!strcmp(head, "ASK")) {
      record_line(l, "waiting");
      g_status = astrdup("WAITING");
      g_reason = astrdup(l->frame);
      return SIG_HALT;
    } else if (!strcmp(head, "STOP")) {
      record_line(l, "stopped");
      g_status = astrdup("STOPPED");
      return SIG_HALT;
    } else {
      record_line(l, NULL);
    }
    if (g_halt_signal) return SIG_HALT;
    if (g_err) {
      if (g_err_kind == 2) return SIG_HALT; /* caller line records */
      record_line(l, astrcat("error: ", g_err));
      g_status = astrdup("FAIL");
      g_reason = g_err;
      g_err = NULL;
      return SIG_HALT;
    }
    if (advance) pc++;
  }
  return SIG_NORMAL;
}

/* ---------- imports (declaration-only, containment) ---------- */
#ifndef JERUSALEM_COMPILER_EMBEDDED
static const char *EMBEDDED_COMPILER_SOURCE = NULL;
#endif
#ifndef JERUSALEM_EMBEDDED
static const char *EMBEDDED_SOURCE = NULL;
static const char *EMBEDDED_IMPORT_NAMES[] = {NULL};
static const char *EMBEDDED_IMPORT_TEXTS[] = {NULL};
#endif
static char *read_entire_file(const char *path) {
  struct stat st;
  if (stat(path, &st) == 0 && S_ISDIR(st.st_mode)) return NULL;
  FILE *f = fopen(path, "rb");
  if (!f) return NULL;
  StrBuf sb; sb_init(&sb);
  char buf[8192]; size_t r;
  while ((r = fread(buf, 1, sizeof buf, f)) > 0) {
    for (size_t i = 0; i < r; i++) if (!buf[i]) buf[i] = 1;
    sb_putn(&sb, buf, r);
  }
  fclose(f);
  return sb.buf;
}
static char *exe_dir(void) {
  char buf[4096];
  ssize_t n = readlink("/proc/self/exe", buf, sizeof buf - 1);
  if (n <= 0) return astrdup(".");
  buf[n] = 0;
  char *slash = strrchr(buf, '/');
  if (slash) *slash = 0;
  return astrdup(buf[0] ? buf : "/");
}
static char *find_std_import(const char *name) {
  const char *env = getenv("JERUSALEM_STD");
  char *candidates[4];
  int nc = 0;
  if (env && env[0]) candidates[nc++] = astrdup(env);
  char *ed = exe_dir();
  candidates[nc++] = path_join(ed, "../std");
  candidates[nc++] = path_join(ed, "std");
  candidates[nc++] = astrdup("std");
  for (int i = 0; i < nc; i++) {
    char *file = path_join(candidates[i], astrcat(name, ".jerusalem"));
    struct stat st;
    if (stat(file, &st) == 0 && S_ISREG(st.st_mode)) return file;
  }
  return NULL;
}
/* returns file path or NULL (no entry in importDir); sets *err on escape */
static char *import_file(const char *name, char **err) {
  if (!g_import_dir) return NULL;
  char *candidate = path_join(g_import_dir, astrcat(name, ".jerusalem"));
  struct stat st;
  if (lstat(candidate, &st) != 0) return NULL;
  char *real = realpath(candidate, NULL);
  char *root = realpath(g_import_dir, NULL);
  if (!real || !root) {
    *err = astrcat("import not found ", name);
    return NULL;
  }
  size_t lr = strlen(root);
  int inside = !strcmp(real, root) ||
               (starts_with(real, root) && real[lr] == '/');
  if (!inside) {
    *err = astrdup("import escapes importDir");
    free(real); free(root);
    return NULL;
  }
  struct stat fst;
  if (stat(real, &fst) != 0 || !S_ISREG(fst.st_mode)) {
    *err = astrcat("import not found ", name);
    free(real); free(root);
    return NULL;
  }
  free(root);
  char *out = astrdup(real);
  free(real);
  return out;
}
static Program *expand_imports(Program *prog, StrSet *seen, char **err) {
  Program *out = aalloc(sizeof(Program));
  for (int i = 0; i < prog->n; i++) {
    Line *l = &prog->lines[i];
    if (strcmp(l->head, "IMPORT")) { program_push(out, *l); continue; }
    char *name = trim_dup(l->frame, strlen(l->frame));
    /* nested IMPORT name law: ../ must never reach std fallback */
    {
      int ok = name[0] >= 'a' && name[0] <= 'z';
      for (const char *q = name; ok && *q; q++)
        ok = (*q >= 'a' && *q <= 'z') || isdigit((unsigned char)*q) ||
             *q == '_' || *q == '-';
      if (!ok) { *err = astrdup("IMPORT needs [module-name]"); return NULL; }
    }
    if (set_has(seen, name)) {
      *err = astrcat("import cycle ", name);
      return NULL;
    }
    char *text = NULL;
    for (int k = 0; EMBEDDED_IMPORT_NAMES[k]; k++)
      if (!strcmp(EMBEDDED_IMPORT_NAMES[k], name))
        text = astrdup(EMBEDDED_IMPORT_TEXTS[k]);
    if (!text) {
      char *file = import_file(name, err);
      if (*err) return NULL;
      if (!file) file = find_std_import(name);
      if (!file) {
        *err = astrcat("import not found ", name);
        return NULL;
      }
      text = read_entire_file(file);
      if (!text) {
        *err = astrcat("import not found ", name);
        return NULL;
      }
    }
    char *perr = NULL;
    Program *imported = parse_program(text, &perr);
    if (!imported) { *err = perr; return NULL; }
    int depth = 0;
    for (int j = 0; j < imported->n; j++) {
      Line *il = &imported->lines[j];
      if (!strcmp(il->head,"ACT") || !strcmp(il->head,"DELEGATE") ||
          !strcmp(il->head,"ASK")) {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, "import "); sb_puts(&sb, name);
        sb_puts(&sb, " cannot act: "); sb_puts(&sb, il->head);
        sb_puts(&sb, " detained");
        *err = sb.buf; return NULL;
      }
      if (depth == 0 &&
          strcmp(il->head,"ASL") && strcmp(il->head,"GOAL") &&
          strcmp(il->head,"HOLD") && strcmp(il->head,"SHK") &&
          strcmp(il->head,"TNQ") && strcmp(il->head,"JSD") &&
          strcmp(il->head,"MODULE") && strcmp(il->head,"FN") &&
          strcmp(il->head,"IMPORT") && strcmp(il->head,"END")) {
        StrBuf sb; sb_init(&sb);
        sb_puts(&sb, "import "); sb_puts(&sb, name);
        sb_puts(&sb, " is declaration-only: "); sb_puts(&sb, il->head);
        sb_puts(&sb, " detained");
        *err = sb.buf; return NULL;
      }
      if (!strcmp(il->head,"MODULE") || !strcmp(il->head,"FN") ||
          !strcmp(il->head,"WHEN") || !strcmp(il->head,"LOOP")) depth++;
      if (!strcmp(il->head,"END")) { depth--; if (depth < 0) depth = 0; }
    }
    StrSet next_seen = *seen;
    /* copy set items so sibling branches do not share additions */
    StrSet copy = {0};
    for (int k = 0; k < seen->n; k++) set_add(&copy, seen->items[k]);
    set_add(&copy, name);
    next_seen = copy;
    Program *expanded = expand_imports(imported, &next_seen, err);
    if (!expanded) return NULL;
    for (int j = 0; j < expanded->n; j++) {
      Line *el = &expanded->lines[j];
      /* imported declarations do not govern the importing program
       * (reference held set comes from the original program only) */
      if (!strcmp(el->head,"ASL") || !strcmp(el->head,"GOAL") ||
          !strcmp(el->head,"HOLD") || !strcmp(el->head,"SHK") ||
          !strcmp(el->head,"TNQ") || !strcmp(el->head,"JSD")) continue;
      program_push(out, *el);
    }
  }
  return out;
}

/* ---------- run one program, CLI-shaped output ---------- */
typedef struct {
  char *status; char *reason; char *proof; int trace_valid;
} RunResult;
static RunResult run_program(const char *text) {
  RunResult rr; memset(&rr, 0, sizeof rr);
  if (setjmp(g_arena_jmp)) {
    g_arena_jmp_armed = 0;
    g_memory_cap_hit = 1;
    g_arena_bytes = ARENA_CAP - 16 * 1024 * 1024; /* print slack */
    rr.status = "FAIL";
    rr.reason = "native memory cap exceeded (arena bound)";
    rr.proof = NULL; rr.trace_valid = 0;
    return rr;
  }
  g_arena_jmp_armed = 1;
  g_output = list_new();
  g_memory = rec_new();
  g_last = vnull();
  g_prev_hash = astrdup("GENESIS");
  g_trace_count = 0;
  g_steps = 0; g_fn_depth = 0; g_halt_signal = 0;
  g_err = NULL; g_err_kind = 0;
  g_status = astrdup("DONE"); g_reason = NULL;
  g_nresults = 0; g_nlinks = 0;
  g_has_energy = 0; g_has_cost = 0;
  memset(&g_held, 0, sizeof g_held);
  char *perr = NULL;
  Program *prog = parse_program(text, &perr);
  char *reason = NULL; char *source = NULL;
  if (!prog) {
    rr.status = astrdup("REPAIR"); rr.reason = perr;
    return rr;
  }
  if (!validate_program(prog, &reason, &g_held, &source)) {
    rr.status = astrdup("REPAIR"); rr.reason = reason;
    return rr;
  }
  char *expand_err = NULL;
  StrSet seen = {0};
  Program *expanded = expand_imports(prog, &seen, &expand_err);
  if (!expanded) {
    rr.status = astrdup("FAIL"); rr.reason = expand_err;
    return rr;
  }
  /* expanded lines pass the same gate (held stays from original) */
  {
    StrSet held2 = {0}; char *reason2 = NULL, *source2 = NULL;
    if (!validate_program(expanded, &reason2, &held2, &source2)) {
      rr.status = astrdup("FAIL");
      rr.reason = astrcat("gate blocked: ", reason2);
      return rr;
    }
  }
  g_prog = expanded;
  int n = expanded->n;
  g_match = aalloc(sizeof(int) * (size_t)(n ? n : 1));
  g_else = aalloc(sizeof(int) * (size_t)(n ? n : 1));
  for (int i = 0; i < n; i++) { g_match[i] = -1; g_else[i] = -1; }
  int *stack = aalloc(sizeof(int) * (size_t)(n ? n : 1));
  int sp = 0;
  for (int i = 0; i < n; i++) {
    const char *h = expanded->lines[i].head;
    if (!strcmp(h,"WHEN") || !strcmp(h,"LOOP") ||
        !strcmp(h,"FN") || !strcmp(h,"MODULE")) stack[sp++] = i;
    else if (!strcmp(h, "ELSE")) { if (sp) g_else[stack[sp-1]] = i; }
    else if (!strcmp(h, "END")) {
      if (sp) {
        int open = stack[--sp];
        g_match[open] = i; g_match[i] = open;
        if (g_else[open] >= 0) g_match[g_else[open]] = i;
      }
    }
  }
  g_global_env = env_new(NULL);
  int sig = exec_range(0, n, g_global_env, NULL);
  (void)sig;
  if (g_err) { /* step cap at top level: no trace record (JS mirror) */
    g_status = astrdup("FAIL");
    g_reason = g_err;
    g_err = NULL;
  }
  rr.status = g_status;
  rr.reason = g_reason;
  rr.proof = g_prev_hash;
  rr.trace_valid = g_trace_count > 0;
  return rr;
}
static void print_result(RunResult *rr) {
  printf("STATUS: %s\n", rr->status);
  for (int i = 0; g_output && i < g_output->len; i++)
    printf("PRINT: %s\n", inspect_value(g_output->items[i]));
  for (int i = 0; i < g_nresults; i++) {
    StrBuf sb; sb_init(&sb);
    sb_puts(&sb, g_results[i].tool); sb_putc(&sb, '(');
    for (int j = 0; j < g_results[i].nargs; j++) {
      if (j) sb_puts(&sb, ", ");
      sb_puts(&sb, g_results[i].args[j]);
    }
    sb_puts(&sb, ") = ");
    sb_puts(&sb, to_string(g_results[i].result));
    printf("%s\n", sb.buf);
  }
  {
    StrBuf sb; sb_init(&sb); Seen seen; seen.n = 0;
    if (g_memory && !g_memory_cap_hit) display_json(&sb, vrec(g_memory), &seen);
    else sb_puts(&sb, "{}");
    printf("MEMORY: %s\n", sb.buf);
  }
  if (rr->proof) printf("PROOF: %s traceValid: %s\n", rr->proof,
                        rr->trace_valid ? "true" : "false");
  else printf("PROOF: null traceValid: false\n");
  if (rr->reason) printf("REASON: %s\n", rr->reason);
}


/* ---------- Jerusalem-written compiler driver (v0.48) ----------
 * Parsing/compiling decisions are made by selfhost/full.jerusalem
 * (a Jerusalem program). This C driver only: gates the input
 * (same validator), expands declaration-only imports, feeds the
 * expanded lines to the compiler program as input_lines, runs it
 * on this native interpreter (no Node), and prints the emitted
 * JavaScript raw to stdout. Compiler source is embedded in a
 * buildNativeCompiler binary, or loaded from selfhost/ beside
 * the runtime binary / cwd / $JERUSALEM_COMPILER for --compile. */
static void encode_line_sb(StrBuf *sb, const char *line) {
  /* escape encoding mirror of src/selfhost.mjs encodeLine:
   * char 1 introduces a code: 0=literal char1, 1=[, 2=], 3=' */
  sb_putc(sb, '\'');
  for (const char *q = line; *q; q++) {
    char c = *q;
    if (c == 1) { sb_putc(sb, 1); sb_putc(sb, '0'); }
    else if (c == '[') { sb_putc(sb, 1); sb_putc(sb, '1'); }
    else if (c == ']') { sb_putc(sb, 1); sb_putc(sb, '2'); }
    else if (c == '\'') { sb_putc(sb, 1); sb_putc(sb, '3'); }
    else sb_putc(sb, c);
  }
  sb_putc(sb, '\'');
}
static char *load_compiler_source(void) {
  if (EMBEDDED_COMPILER_SOURCE) return astrdup(EMBEDDED_COMPILER_SOURCE);
  const char *env = getenv("JERUSALEM_COMPILER");
  char *candidates[4]; int nc = 0;
  if (env && env[0]) candidates[nc++] = astrdup(env);
  char *ed = exe_dir();
  candidates[nc++] = path_join(ed, "../selfhost/full.jerusalem");
  candidates[nc++] = path_join(ed, "selfhost/full.jerusalem");
  candidates[nc++] = astrdup("selfhost/full.jerusalem");
  for (int i = 0; i < nc; i++) {
    char *text = read_entire_file(candidates[i]);
    if (text) return text;
  }
  return NULL;
}
static int run_compile_mode(const char *text) {
  char *perr = NULL;
  Program *prog = parse_program(text, &perr);
  if (!prog) { fprintf(stderr, "REPAIR: %s\n", perr); return 1; }
  StrSet held = {0}; char *reason = NULL, *source = NULL;
  if (!validate_program(prog, &reason, &held, &source)) {
    fprintf(stderr, "REPAIR: %s\n", reason); return 1;
  }
  char *expand_err = NULL;
  StrSet seen = {0};
  Program *expanded = expand_imports(prog, &seen, &expand_err);
  if (!expanded) { fprintf(stderr, "FAIL: %s\n", expand_err); return 1; }
  {
    StrSet held2 = {0}; char *reason2 = NULL, *source2 = NULL;
    if (!validate_program(expanded, &reason2, &held2, &source2)) {
      fprintf(stderr, "FAIL: gate blocked: %s\n", reason2); return 1;
    }
  }
  char *compiler = load_compiler_source();
  if (!compiler) {
    fprintf(stderr, "error: compiler source not found "
      "(selfhost/full.jerusalem; set JERUSALEM_COMPILER)\n");
    return 2;
  }
  /* encoded expanded lines, one Jerusalem string expr per line */
  StrBuf enc; sb_init(&enc);
  for (int i = 0; i < expanded->n; i++) {
    Line *l = &expanded->lines[i];
    StrBuf line; sb_init(&line);
    sb_puts(&line, l->head);
    if (l->op) { sb_putc(&line, ' '); sb_putc(&line, l->op); }
    if (l->depth) { sb_puts(&line, " @"); sb_putc(&line, l->depth); }
    sb_puts(&line, " ["); sb_puts(&line, l->frame); sb_putc(&line, ']');
    if (i) sb_puts(&enc, ", ");
    encode_line_sb(&enc, line.buf);
  }
  /* splice into compiler program at the input_lines marker */
  StrBuf prog_sb; sb_init(&prog_sb);
  int replaced = 0;
  const char *q = compiler;
  while (*q) {
    const char *eol = strchr(q, '\n');
    size_t len = eol ? (size_t)(eol - q) : strlen(q);
    if (len >= sizeof("LIST [input_lines =") - 1 &&
        !strncmp(q, "LIST [input_lines =", sizeof("LIST [input_lines =") - 1)) {
      sb_puts(&prog_sb, "LIST [input_lines = ");
      sb_puts(&prog_sb, enc.buf);
      sb_puts(&prog_sb, "]\n");
      replaced = 1;
    } else {
      sb_putn(&prog_sb, q, len);
      sb_putc(&prog_sb, '\n');
    }
    if (!eol) break;
    q = eol + 1;
  }
  if (!replaced) {
    fprintf(stderr, "error: self compiler input marker missing\n");
    return 2;
  }
  if (!g_max_steps_explicit && g_max_steps < 50000000)
    g_max_steps = 50000000;
  g_trace_none = 1;
  RunResult rr = run_program(prog_sb.buf);
  if (strcmp(rr.status, "DONE") || !g_output || g_output->len < 1 ||
      g_output->items[0].t != V_STR) {
    fprintf(stderr, "FAIL: self compiler %s %s (steps %lld arena %zu)\n", rr.status,
            rr.reason ? rr.reason : "", g_steps, g_arena_bytes);
    return 1;
  }
  printf("%s\n", g_output->items[0].str);
  return 0;
}

#ifndef JERUSALEM_VERSION
#define JERUSALEM_VERSION "0.50.0"
#endif
static const char *USAGE =
  "jerusalem-native [--run] <program-file> [--import-dir <dir>] "
  "[--files-dir <dir>] [--max-steps <n>]\n"
  "check: jerusalem-native --check <program-file>\n"
  "compile: jerusalem-native --compile <program-file> "
  "[--import-dir <dir>] (Jerusalem-written compiler, JS to stdout)\n"
  "version: jerusalem-native --version";
int main(int argc, char **argv) {
  atexit(arena_free_all);
  const char *cap_mb = getenv("JERUSALEM_ARENA_CAP_MB");
  if (cap_mb) {
    long mb = strtol(cap_mb, NULL, 10);
    if (mb >= 16 && mb <= 4096) ARENA_CAP = (size_t)mb * 1024 * 1024;
  }
  const char *file = NULL;
  int check_mode = 0, compile_mode = 0, run_mode = 0;
  for (int i = 1; i < argc; i++) {
    const char *a = argv[i];
    if (!strcmp(a, "--help") || !strcmp(a, "-h")) {
      printf("%s\n", USAGE);
      return 0;
    } else if (!strcmp(a, "--version")) {
      printf("jerusalem-native %s\n", JERUSALEM_VERSION);
      return 0;
    } else if (!strcmp(a, "--run")) {
      run_mode = 1;
    } else if (!strcmp(a, "--check")) {
      check_mode = 1;
    } else if (!strcmp(a, "--compile")) {
      compile_mode = 1;
    } else if (!strcmp(a, "--import-dir") && i + 1 < argc) {
      g_import_dir = argv[++i];
    } else if (!strcmp(a, "--files-dir") && i + 1 < argc) {
      g_files_dir = argv[++i];
    } else if (!strcmp(a, "--max-steps") && i + 1 < argc) {
      char *end = NULL;
      long long v = strtoll(argv[++i], &end, 10);
      if (!end || *end || v < 0) {
        fprintf(stderr, "error: --max-steps needs a non-negative integer\nusage: %s\n", USAGE);
        return 2;
      }
      g_max_steps = v; g_max_steps_explicit = 1;
    } else if (a[0] == '-' && a[1]) {
      fprintf(stderr, "error: unknown option %s\nusage: %s\n", a, USAGE);
      return 2;
    } else if (!file) {
      file = a;
    } else {
      fprintf(stderr, "error: unexpected extra arguments\nusage: %s\n", USAGE);
      return 2;
    }
  }
  const char *text = NULL;
  if (file) {
    text = read_entire_file(file);
    if (!text) {
      fprintf(stderr, "error: cannot read %s: ENOENT\n", file);
      return 2;
    }
    if (!g_import_dir) {
      /* JS CLI resolution mirror: first candidate holding all
       * non-std imports: <program-dir>/lib, <program-dir>,
       * ./packages; std imports resolve from std/ inside. */
      char *dir = astrdup(file);
      char *slash = strrchr(dir, '/');
      char *program_dir;
      if (slash) { *slash = 0; program_dir = dir[0] ? dir : "/"; }
      else program_dir = ".";
      char *imports[64]; int nimports = 0;
      char *perr = NULL;
      Program *prog = parse_program(text, &perr);
      if (prog) for (int i = 0; i < prog->n && nimports < 64; i++) {
        if (strcmp(prog->lines[i].head, "IMPORT")) continue;
        char *name = trim_dup(prog->lines[i].frame,
                              strlen(prog->lines[i].frame));
        if (!find_std_import(name)) imports[nimports++] = name;
      }
      const char *candidates[3];
      candidates[0] = path_join(program_dir, "lib");
      candidates[1] = program_dir;
      candidates[2] = "packages";
      g_import_dir = "packages";
      for (int c = 0; c < 3 && nimports; c++) {
        int all = 1;
        for (int i = 0; i < nimports; i++) {
          char *f = path_join(candidates[c],
                              astrcat(imports[i], ".jerusalem"));
          struct stat st;
          if (stat(f, &st) != 0) all = 0;
        }
        if (all) { g_import_dir = candidates[c]; break; }
      }
    }
  } else if (EMBEDDED_SOURCE && !compile_mode &&
             !EMBEDDED_COMPILER_SOURCE) {
    text = EMBEDDED_SOURCE;
  } else {
    fprintf(stderr, "error: missing program file\nusage: %s\n", USAGE);
    return 2;
  }
  if ((compile_mode || EMBEDDED_COMPILER_SOURCE) && (check_mode || run_mode)) {
    fprintf(stderr, "error: compile mode cannot combine with --check/--run\nusage: %s\n", USAGE);
    return 2;
  }
  if (compile_mode || EMBEDDED_COMPILER_SOURCE) {
    if (!file) {
      fprintf(stderr, "error: missing program file\nusage: %s\n", USAGE);
      return 2;
    }
    return run_compile_mode(text);
  }
  if (check_mode) {
    char *perr = NULL;
    Program *prog = parse_program(text, &perr);
    if (!prog) { printf("REPAIR: %s\n", perr); return 1; }
    StrSet held = {0}; char *reason = NULL, *source = NULL;
    if (!validate_program(prog, &reason, &held, &source)) {
      printf("REPAIR: %s\n", reason);
      return 1;
    }
    printf("PASS\n");
    return 0;
  }
  RunResult rr = run_program(text);
  print_result(&rr);
  return !strcmp(rr.status, "DONE") ? 0 : 1;
}
