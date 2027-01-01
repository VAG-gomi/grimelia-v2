import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {Worker} from "node:worker_threads";
import {createRuntime} from "./runtime.mjs";

// Real host layer (Node). Bounds: single-process, no ORM/framework.
// Optional TLS (caller supplies key/cert; no ACME/cert issuance) and
// account sessions (scrypt passwords, rotating refresh, revocation;
// single-host store, no email reset/OAuth/MFA/rate-limit service).
// Jerusalem programs still run under HOLD/proof via createRuntime.
const isPlainObject=o=>!!o&&typeof o==="object"&&!Array.isArray(o);
// Atomic write that never follows a pre-planted symlink: fresh O_EXCL
// temp file in the same directory, then rename over the target (rename
// replaces a symlink itself rather than writing through it).
function writeAtomicNoFollow(file,text,mode=0o600){
  const dir=path.dirname(path.resolve(file));
  fs.mkdirSync(dir,{recursive:true});
  const tmp=path.join(dir,
    `.tmp-${process.pid}-${crypto.randomUUID()}`);
  let fd;
  try{
    fd=fs.openSync(tmp,"wx",mode);
    fs.writeFileSync(fd,text);
    fs.closeSync(fd);fd=undefined;
    fs.renameSync(tmp,file);
  }catch(e){
    if(fd!==undefined)try{fs.closeSync(fd);}catch{}
    try{fs.rmSync(tmp,{force:true});}catch{}
    throw e;
  }
}
const b64u=s=>Buffer.from(s).toString("base64url");
export function signAuthToken(subject,secret,
  {ttlSeconds=3600,now=Date.now(),claims={}}={}){
  if(typeof subject!=="string"||!subject||!secret)
    throw new Error("signAuthToken needs subject and secret");
  if(!isPlainObject(claims)||!Number.isFinite(ttlSeconds))
    throw new Error("signAuthToken needs object claims and finite ttl");
  // Reserved claims always win over caller-supplied claims.
  const payload=b64u(JSON.stringify(
    {...claims,sub:subject,exp:Math.floor(now/1000)+ttlSeconds}));
  const sig=crypto.createHmac("sha256",secret).update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}
export function verifyAuthToken(token,secret,{now=Date.now()}={}){
  try{
    if(typeof token!=="string"||!secret)return null;
    const parts=token.split(".");
    if(parts.length!==2)return null;
    const [payload,sig]=parts;
    if(!/^[A-Za-z0-9_-]+$/.test(payload)||
       !/^[A-Za-z0-9_-]+$/.test(sig))return null;
    const want=crypto.createHmac("sha256",secret).update(payload).digest();
    const got=Buffer.from(sig,"base64url");
    if(got.length!==want.length||!crypto.timingSafeEqual(got,want))
      return null;
    const claims=JSON.parse(
      Buffer.from(payload,"base64url").toString("utf8"));
    if(!isPlainObject(claims)||typeof claims.sub!=="string"||
       !claims.sub||typeof claims.exp!=="number"||
       !Number.isFinite(claims.exp)||
       claims.exp<=Math.floor(now/1000))return null;
    return claims;
  }catch{return null;}
}

// Account/session store. Passwords: scrypt + per-user salt. Refresh
// tokens: opaque random, only SHA-256 hash stored, rotated on every
// use; presenting an already-rotated refresh token revokes the whole
// session (reuse detection). Access tokens are short-lived HMAC tokens
// carrying the session id, so revocation takes effect immediately at
// verify time. Optional JSON file persistence (atomic rename, 0600,
// symlink-safe); single host only. User/session maps are null-prototype
// so __proto__/constructor/toString usernames are ordinary accounts,
// and malformed persisted records are dropped rather than crashing.
const sha256=s=>crypto.createHash("sha256").update(s).digest("hex");
export function createAccountStore({secret,file=null,accessTtlSeconds=900,
  refreshTtlSeconds=7*24*3600,now=()=>Date.now()}={}){
  if(!secret)throw new Error("createAccountStore needs secret");
  // TTLs validated at construction, before any user is persisted:
  // Infinity bricked accounts (signAuthToken threw after save),
  // NaN made a never-expiring refresh session sessionCount hid.
  for(const[ttlName,ttl]of[["accessTtlSeconds",accessTtlSeconds],
      ["refreshTtlSeconds",refreshTtlSeconds]])
    if(typeof ttl!=="number"||!Number.isFinite(ttl)||ttl<=0)
      throw new Error(
        `createAccountStore ${ttlName} must be a positive finite number`);
  let data={users:Object.create(null),sessions:Object.create(null)};
  // Usernames are case-insensitive: canonical key/subject is lowercase,
  // display name preserved on the user record. Legacy files with mixed
  // case keys (or case duplicates) migrate on load, first record wins.
  const canon=name=>typeof name==="string"
    ?name.trim().toLowerCase():"";
  const validUser=u=>isPlainObject(u)&&
    typeof u.salt==="string"&&/^[0-9a-f]+$/i.test(u.salt)&&
    typeof u.passwordHash==="string"&&/^[0-9a-f]+$/i.test(u.passwordHash);
  const validSession=s=>isPlainObject(s)&&
    typeof s.subject==="string"&&typeof s.refreshHash==="string"&&
    Array.isArray(s.usedHashes)&&
    s.usedHashes.every(h=>typeof h==="string")&&
    typeof s.expiresAt==="number"&&Number.isFinite(s.expiresAt);
  const load=()=>{
    // No file (or not created yet): in-memory state is authoritative.
    if(!file||!fs.existsSync(file))return;
    let raw=JSON.parse(fs.readFileSync(file,"utf8"));
    if(!isPlainObject(raw))raw={};
    const users=Object.create(null);
    if(isPlainObject(raw.users))
      for(const[name,user]of Object.entries(raw.users)){
        if(!validUser(user))continue;
        const key=canon(name);
        if(key&&!Object.hasOwn(users,key))
          users[key]={...user,
            displayName:typeof user.displayName==="string"
              ?user.displayName:name};}
    const sessions=Object.create(null);
    if(isPlainObject(raw.sessions))
      for(const[sid,s]of Object.entries(raw.sessions))
        if(validSession(s))
          sessions[sid]={...s,subject:canon(s.subject),
            revoked:s.revoked===true};
    data={users,sessions};
  };
  const save=()=>{
    if(!file)return;
    writeAtomicNoFollow(file,JSON.stringify(data,null,2),0o600);
  };
  load();
  const hashPassword=(password,salt)=>
    crypto.scryptSync(password,salt,64).toString("hex");
  const issue=(subject)=>{
    const sid=crypto.randomUUID();
    const refreshToken=crypto.randomBytes(32).toString("base64url");
    data.sessions[sid]={subject,refreshHash:sha256(refreshToken),
      usedHashes:[],expiresAt:now()+refreshTtlSeconds*1000,
      revoked:false,createdAt:now()};
    save();
    return{subject,sessionId:sid,
      accessToken:signAuthToken(subject,secret,
        {ttlSeconds:accessTtlSeconds,now:now(),claims:{sid}}),
      refreshToken,accessTtlSeconds,refreshTtlSeconds};};
  return{
    register(username,password){
      if(typeof username!=="string"||
         !/^[A-Za-z0-9_.-]{3,64}$/.test(username.trim()))
        throw new Error("register: bad username");
      if(typeof password!=="string"||password.length<8)
        throw new Error("register: password needs 8+ chars");
      load();
      const name=username.trim(),key=canon(name);
      if(Object.hasOwn(data.users,key))
        throw new Error("register: username taken");
      const salt=crypto.randomBytes(16).toString("hex");
      data.users[key]={salt,passwordHash:hashPassword(password,salt),
        createdAt:now(),displayName:name};
      save();return issue(key);},
    login(username,password){
      load();
      const name=canon(username);
      const user=Object.hasOwn(data.users,name)
        ?data.users[name]:undefined;
      // Same error + same scrypt cost for unknown user, wrong
      // password, and non-string credentials.
      const pw=typeof password==="string"?password:"";
      const salt=user?user.salt:"0".repeat(32);
      const got=Buffer.from(hashPassword(pw,salt),"hex");
      const want=user?Buffer.from(user.passwordHash,"hex")
        :Buffer.alloc(64);
      if(!user||typeof password!=="string"||
         got.length!==want.length||!crypto.timingSafeEqual(got,want))
        throw new Error("login: invalid credentials");
      return issue(name);},
    refresh(refreshToken){
      load();
      if(typeof refreshToken!=="string"||!refreshToken)
        throw new Error("refresh: invalid token");
      const h=sha256(refreshToken);
      for(const[sid,s]of Object.entries(data.sessions)){
        if(s.usedHashes.includes(h)){s.revoked=true;save();
          throw new Error(
            "refresh: token reuse detected, session revoked");}
        if(s.refreshHash!==h)continue;
        if(s.revoked)throw new Error("refresh: session revoked");
        if(s.expiresAt<=now()){s.revoked=true;save();
          throw new Error("refresh: session expired");}
        s.usedHashes.push(h);
        const next=crypto.randomBytes(32).toString("base64url");
        s.refreshHash=sha256(next);
        s.expiresAt=now()+refreshTtlSeconds*1000;save();
        return{subject:s.subject,sessionId:sid,
          accessToken:signAuthToken(s.subject,secret,
            {ttlSeconds:accessTtlSeconds,now:now(),claims:{sid}}),
          refreshToken:next,accessTtlSeconds,refreshTtlSeconds};}
      throw new Error("refresh: invalid token");},
    verifyAccess(accessToken){
      load();
      const claims=verifyAuthToken(accessToken,secret,{now:now()});
      if(!claims||typeof claims.sid!=="string")return null;
      const s=Object.hasOwn(data.sessions,claims.sid)
        ?data.sessions[claims.sid]:undefined;
      if(!s||s.revoked||s.expiresAt<=now()||
         s.subject!==canon(claims.sub))return null;
      return claims;},
    revoke(sessionId){load();
      const s=typeof sessionId==="string"&&
        Object.hasOwn(data.sessions,sessionId)
        ?data.sessions[sessionId]:undefined;
      if(s){s.revoked=true;save();}return!!s;},
    logout(refreshToken){
      load();
      if(typeof refreshToken!=="string"||!refreshToken)return false;
      const h=sha256(refreshToken);
      for(const s of Object.values(data.sessions))
        if(s.refreshHash===h||s.usedHashes.includes(h)){
          s.revoked=true;save();return true;}
      return false;},
    revokeAll(subject){load();let n=0;const key=canon(subject);
      for(const s of Object.values(data.sessions))
        if(s.subject===key&&!s.revoked){s.revoked=true;n++;}
      save();return n;},
    sessionCount(subject){load();
      const key=subject?canon(subject):null;
      return Object.values(data.sessions)
        .filter(s=>!s.revoked&&s.expiresAt>now()&&
          (!key||s.subject===key)).length;}
  };
}

export function createHttpHost({routes={},tools={},authSecret=null,
  authToken=null,accounts=null,authRoutes=false,tls=null,
  methods=["GET","POST"],maxBodyBytes=1024*1024}={}){
  // Empty supplied secret/token fails closed at construction (the
  // missing-env-var case); null/omitted is the only no-auth path.
  for(const[authName,authValue]of[["authSecret",authSecret],
      ["authToken",authToken]])
    if(authValue!==null&&
       (typeof authValue!=="string"||!authValue))
      throw new Error(
        `createHttpHost ${authName} must be a non-empty string or null`);
  if(tls&&(!tls.key||!tls.cert))
    throw new Error(
      "createHttpHost tls needs {key, cert} (PEM string/Buffer)");
  if(tls?.minVersion&&
     !["TLSv1.2","TLSv1.3"].includes(tls.minVersion))
    throw new Error("createHttpHost tls minVersion must be TLSv1.2+");
  // Method allowlist (defence in depth like registry R-01): routes and
  // account endpoints run only on declared methods, default GET/POST.
  // A host that truly needs PUT/DELETE opts in via methods:[...]; a
  // GET-only host does not silently gain POST /auth/* endpoints.
  if(!Array.isArray(methods)||!methods.length||
     methods.some(m=>typeof m!=="string"||!/^[A-Za-z]+$/.test(m)))
    throw new Error(
      "createHttpHost methods must be a non-empty array of method names");
  if(!Number.isInteger(maxBodyBytes)||maxBodyBytes<=0)
    throw new Error("createHttpHost maxBodyBytes must be a positive integer");
  if(!isPlainObject(routes))
    throw new Error("createHttpHost routes must be an object");
  for(const[routePath,route]of Object.entries(routes))
    if(typeof route!=="string"&&typeof route!=="function")
      throw new Error(`createHttpHost route ${routePath} must be a program string or function`);
  const allowedMethods=new Set(methods.map(m=>m.toUpperCase()));
  const handler=async(req,res)=>{
    const send=(code,obj,headers={})=>{
      if(res.headersSent||res.writableEnded)return;
      res.writeHead(code,{"content-type":"application/json",...headers});
      res.end(JSON.stringify(obj));};
    // Bounded body: bytes past the limit are drained and discarded,
    // never stored; oversized bodies get 413, malformed JSON and
    // non-object JSON get 400 — never a 500 stack leak.
    const readBody=()=>new Promise((resolve,reject)=>{
      const chunks=[];let total=0,tooLarge=false;
      req.on("data",chunk=>{
        total+=chunk.length;
        if(total>maxBodyBytes){tooLarge=true;chunks.length=0;}
        else if(!tooLarge)chunks.push(chunk);
      });
      req.on("end",()=>{
        if(tooLarge)
          return reject(Object.assign(
            new Error("request body too large"),{status:413}));
        const text=Buffer.concat(chunks).toString("utf8");
        if(!text.trim())return resolve({});
        let parsed;
        try{parsed=JSON.parse(text);}
        catch{return reject(Object.assign(
          new Error("invalid JSON body"),{status:400}));}
        if(!isPlainObject(parsed))
          return reject(Object.assign(
            new Error("request body must be a JSON object"),
            {status:400}));
        resolve(parsed);
      });
      req.on("error",reject);
    });
    try{
      let url;
      try{url=new URL(req.url,"http://localhost");}
      catch{return send(400,{error:"bad request url"});}
      const method=String(req.method||"").toUpperCase();
      if(!allowedMethods.has(method))
        return send(405,{error:"method not allowed"},
          {allow:[...allowedMethods].join(", ")});
      // Account endpoints (opt-in): register/login/refresh/logout.
      if(accounts&&authRoutes&&url.pathname.startsWith("/auth/")){
        if(method!=="POST")
          return send(405,{error:"method not allowed"},{allow:"POST"});
        const input=await readBody();
        try{
          if(url.pathname==="/auth/register")
            return send(201,accounts.register(input.username,input.password));
          if(url.pathname==="/auth/login")
            return send(200,accounts.login(input.username,input.password));
          if(url.pathname==="/auth/refresh")
            return send(200,accounts.refresh(input.refreshToken));
          if(url.pathname==="/auth/logout")
            return send(200,{revoked:accounts.logout(input.refreshToken)});
        }catch(e){return send(401,{error:e.message});}
        return send(404,{error:"not found",path:url.pathname});
      }
      let auth=null;
      if(authSecret||authToken||accounts){
        const m=/^Bearer (.+)$/.exec(req.headers.authorization||"");
        if(accounts)auth=m?accounts.verifyAccess(m[1]):null;
        else if(authSecret)auth=m?verifyAuthToken(m[1],authSecret):null;
        else if(m){const a=Buffer.from(m[1]),b=Buffer.from(authToken);
          auth=a.length===b.length&&crypto.timingSafeEqual(a,b)
            ?{sub:"token"}:null;}
        if(!auth)return send(401,{error:"unauthorized"});
      }
      // Own-property lookup only: /toString, /constructor, /__proto__
      // are not routes unless explicitly declared.
      if(!Object.hasOwn(routes,url.pathname))
        return send(404,{error:"not found",path:url.pathname});
      const route=routes[url.pathname];
      const input=await readBody();
      const program=typeof route==="function"
        ?await route({method:req.method,
          query:Object.fromEntries(url.searchParams),input,auth})
        :route;
      if(typeof program!=="string")
        throw new Error(
          `createHttpHost route ${url.pathname} must return a program string`);
      const r=await createRuntime(
        {tools,memory:{input:JSON.stringify(input)}}).run(program);
      send(r.status==="DONE"?200:422,
        {status:r.status,output:r.output,proof:r.proof,
         reason:r.reason||null});
    }catch(e){
      send(e.status===400||e.status===413?e.status:500,
        {error:e.message});
    }
  };
  const server=tls?https.createServer(
    {key:tls.key,cert:tls.cert,ca:tls.ca,requestCert:!!tls.requestCert,
     rejectUnauthorized:tls.rejectUnauthorized!==false,
     minVersion:tls.minVersion||"TLSv1.2"},
    handler):http.createServer(handler);
  return {server,protocol:tls?"https":"http",
    listen:(port=0,hostName="127.0.0.1")=>new Promise((resolve,reject)=>{
      // EADDRINUSE etc. reject the promise; an unhandled 'error'
      // event must never crash the whole process.
      const onError=e=>reject(e);
      server.once("error",onError);
      server.listen(port,hostName,()=>{
        server.removeListener("error",onError);
        resolve(server.address().port);});
    }),
    close:()=>new Promise(resolve=>{
      server.closeAllConnections?.();server.close(resolve);})};
}

// FileDb: JSON file, tables are arrays of row objects. Table names
// like __proto__/constructor are stored safely in a null-prototype
// container. Writes are atomic, 0600, and symlink-safe.
export function createFileDb(file){
  if(typeof file!=="string"||!file)
    throw new Error("createFileDb needs a file path");
  const load=()=>{
    if(!fs.existsSync(file))return Object.create(null);
    const raw=JSON.parse(fs.readFileSync(file,"utf8"));
    if(!isPlainObject(raw))
      throw new Error("createFileDb: corrupt database file");
    const data=Object.create(null);
    for(const[table,rows]of Object.entries(raw)){
      if(!Array.isArray(rows)||rows.some(r=>!isPlainObject(r)))
        throw new Error("createFileDb: corrupt database file");
      data[table]=rows;
    }
    return data;
  };
  const save=data=>{assertJsonValue(data,new Set(),"database");
    writeAtomicNoFollow(file,JSON.stringify(data,null,2),0o600);};
  const checkTable=table=>{
    if(typeof table!=="string"||!table||table.includes("\0"))
      throw new Error("createFileDb: bad table name");
    return table;
  };
  // Non-JSON values (NaN/Infinity/undefined/function/symbol/bigint,
  // Date/class instances, cycles) are rejected loudly instead of
  // being silently corrupted to null/dropped by JSON round-trip.
  const assertJsonValue=(v,seen=new Set(),at="row")=>{
    if(v===null||typeof v==="string"||typeof v==="boolean")return;
    if(typeof v==="number"){
      if(!Number.isFinite(v))throw new Error(
        `createFileDb: non-JSON value at ${at} (non-finite number)`);
      return;}
    if(Array.isArray(v)||isPlainObject(v)){
      const proto=Array.isArray(v)?Array.prototype:
        Object.getPrototypeOf(v);
      if(!Array.isArray(v)&&proto!==Object.prototype&&proto!==null)
        throw new Error(`createFileDb: non-JSON value at ${at}`);
      if(seen.has(v))throw new Error(
        `createFileDb: non-JSON value at ${at} (circular)`);
      if(Object.getOwnPropertySymbols(v)
          .some(s=>Object.getOwnPropertyDescriptor(v,s).enumerable))
        throw new Error(`createFileDb: non-JSON value at ${at}`);
      if(Array.isArray(v)&&Object.keys(v).length!==v.length)
        throw new Error(`createFileDb: non-JSON value at ${at}`);
      seen.add(v);
      for(const[k,val]of Object.entries(v))
        assertJsonValue(val,seen,`${at}.${k}`);
      seen.delete(v);return;}
    throw new Error(`createFileDb: non-JSON value at ${at}`);};
  const cloneRow=row=>{assertJsonValue(row);
    return JSON.parse(JSON.stringify(row));};
  const matchesWhere=(row,where)=>
    Object.entries(where).every(([k,v])=>
      Object.hasOwn(row,k)&&row[k]===v);
  return {
    insert(table,row){
      checkTable(table);
      if(!isPlainObject(row))
        throw new Error("createFileDb insert: row must be an object");
      const d=load();
      (d[table]??=[]).push(cloneRow(row));
      save(d);return cloneRow(row);
    },
    find(table,where={}){
      checkTable(table);
      if(!isPlainObject(where))
        throw new Error("createFileDb find: where must be an object");
      return (load()[table]||[])
        .filter(r=>matchesWhere(r,where)).map(cloneRow);
    },
    update(table,where,patch){
      checkTable(table);
      if(!isPlainObject(where)||!isPlainObject(patch))
        throw new Error("createFileDb update: where/patch must be objects");
      assertJsonValue(patch,new Set(),"patch");
      const d=load();let n=0;
      for(const r of d[table]||[])
        if(matchesWhere(r,where)){
          // defineProperty so a __proto__ patch key becomes data,
          // never a prototype mutation.
          for(const[k,v]of Object.entries(cloneRow(patch)))
            Object.defineProperty(r,k,{value:v,enumerable:true,
              writable:true,configurable:true});
          n++;
        }
      save(d);return n;
    },
    count(table){checkTable(table);return (load()[table]||[]).length;},
    // SQL-like subset only: SELECT/INSERT/UPDATE/DELETE, AND-ed WHERE
    // comparisons, ORDER BY, LIMIT. No JOIN/GROUP/subquery/transaction.
    // String literals are tokenised properly: commas, AND, semicolons
    // and '' escapes inside quotes are data. __proto__/constructor/
    // prototype column names are rejected. Absent columns read as
    // NULL with SQL semantics: absent = null is true, absent != null
    // and every ordering comparison against NULL is false.
    query(sql){
      const tokens=tokenizeSql(String(sql));
      let pos=0;
      const peek=()=>tokens[pos];
      const next=()=>tokens[pos++];
      const fail=msg=>{throw new Error(`query: ${msg}`);};
      const isKw=(t,kw)=>t&&t.type==="word"&&
        t.value.toUpperCase()===kw;
      const expectKw=kw=>{
        if(!isKw(peek(),kw))fail(`expected ${kw}`);
        pos++;
      };
      const expectPunct=p=>{
        const t=next();
        if(!t||t.type!=="punct"||t.value!==p)fail(`expected ${p}`);
      };
      const ident=()=>{
        const t=next();
        if(!t||t.type!=="word"||!/^[A-Za-z_]\w*$/.test(t.value))
          fail(`bad identifier ${t?.value??""}`);
        if(["__proto__","constructor","prototype"].includes(t.value))
          fail(`bad identifier ${t.value}`);
        return t.value;
      };
      const tableName=()=>{
        const t=next();
        if(!t||t.type!=="word"||!/^[A-Za-z_]\w*$/.test(t.value))
          fail(`bad table ${t?.value??""}`);
        return t.value; // __proto__/constructor tables are safe here
      };
      const value=()=>{
        const t=next();
        if(!t)fail("missing value");
        if(t.type==="string"||t.type==="number")return t.value;
        if(t.type==="word"){
          const w=t.value.toLowerCase();
          if(w==="true")return true;
          if(w==="false")return false;
          if(w==="null")return null;
        }
        fail(`bad value ${t.value}`);
      };
      const conds=()=>{
        const out=[];
        for(;;){
          const col=ident();
          const opTok=next();
          if(!opTok||opTok.type!=="op")fail("bad condition operator");
          out.push({col,op:opTok.value,value:value()});
          if(isKw(peek(),"AND")){pos++;continue;}
          return out;
        }
      };
      const match=(r,cs)=>cs.every(({col,op,value:v})=>{
        const cell=Object.hasOwn(r,col)?r[col]:null;
        if(v===null)
          return op==="="?cell===null:op==="!="?cell!==null:false;
        if(cell===null||cell===undefined)return false;
        if(op==="=")return cell===v;
        if(op==="!=")return cell!==v;
        if(typeof cell!==typeof v)return false;
        return op===">"?cell>v:op==="<"?cell<v:
          op===">="?cell>=v:cell<=v;
      });
      const whereClause=()=>{
        if(!isKw(peek(),"WHERE"))return [];
        pos++;return conds();
      };
      const end=()=>{
        if(pos!==tokens.length)fail("unsupported trailing tokens in statement");
      };
      const head=peek();
      if(isKw(head,"SELECT")){
        pos++;
        let cols=null;
        if(peek()?.type==="punct"&&peek().value==="*"){pos++;}
        else{
          cols=[ident()];
          while(peek()?.type==="punct"&&peek().value===","){
            pos++;cols.push(ident());}
        }
        expectKw("FROM");
        const table=tableName();
        const cs=whereClause();
        let orderCol=null,orderDir=1,limit=null;
        if(isKw(peek(),"ORDER")){
          pos++;expectKw("BY");orderCol=ident();
          if(isKw(peek(),"ASC"))pos++;
          else if(isKw(peek(),"DESC")){pos++;orderDir=-1;}
        }
        if(isKw(peek(),"LIMIT")){
          pos++;
          const t=next();
          if(!t||t.type!=="number"||!Number.isInteger(t.value)||
             t.value<0)fail("bad LIMIT");
          limit=t.value;
        }
        end();
        let rows=(load()[table]||[]).filter(r=>match(r,cs));
        if(orderCol){
          const cell=r=>Object.hasOwn(r,orderCol)?r[orderCol]:null;
          rows=[...rows].sort((a,b)=>{
            const x=cell(a),y=cell(b);
            if(x===y)return 0;
            if(x===null)return -1*orderDir;
            if(y===null)return 1*orderDir;
            return (x<y?-1:1)*orderDir;
          });
        }
        if(limit!==null)rows=rows.slice(0,limit);
        if(!cols)return rows.map(cloneRow);
        return rows.map(r=>Object.fromEntries(cols.map(c=>
          [c,Object.hasOwn(r,c)?r[c]:null])));
      }
      if(isKw(head,"INSERT")){
        pos++;expectKw("INTO");
        const table=tableName();
        expectPunct("(");
        const cols=[ident()];
        while(peek()?.type==="punct"&&peek().value===","){
          pos++;cols.push(ident());}
        expectPunct(")");
        expectKw("VALUES");
        expectPunct("(");
        const vals=[value()];
        while(peek()?.type==="punct"&&peek().value===","){
          pos++;vals.push(value());}
        expectPunct(")");
        end();
        if(cols.length!==vals.length)fail("insert arity");
        if(new Set(cols).size!==cols.length)fail("duplicate column");
        const row=Object.fromEntries(cols.map((c,i)=>[c,vals[i]]));
        const d=load();(d[table]??=[]).push(row);save(d);
        return cloneRow(row);
      }
      if(isKw(head,"UPDATE")){
        pos++;
        const table=tableName();
        expectKw("SET");
        const assignments=[];
        for(;;){
          const col=ident();
          const opTok=next();
          if(!opTok||opTok.type!=="op"||opTok.value!=="=")
            fail("bad assignment");
          assignments.push([col,value()]);
          if(peek()?.type==="punct"&&peek().value===","){
            pos++;continue;}
          break;
        }
        const cs=whereClause();
        end();
        const d=load();let n=0;
        for(const r of d[table]||[])
          if(match(r,cs)){
            for(const[k,v]of assignments)
              Object.defineProperty(r,k,{value:v,enumerable:true,
                writable:true,configurable:true});
            n++;
          }
        save(d);return n;
      }
      if(isKw(head,"DELETE")){
        pos++;expectKw("FROM");
        const table=tableName();
        const cs=whereClause();
        end();
        const d=load(),before=(d[table]||[]).length;
        d[table]=(d[table]||[]).filter(r=>!match(r,cs));
        save(d);
        return before-d[table].length;
      }
      fail("unsupported SQL-like statement");
    }
  };
}
function tokenizeSql(sql){
  const tokens=[];let i=0;
  const fail=msg=>{throw new Error(`query: ${msg}`);};
  while(i<sql.length){
    const c=sql[i];
    if(/\s/.test(c)){i++;continue;}
    if(c===";"){
      // One optional trailing semicolon; any other is a second
      // statement. Semicolons inside string literals never reach here.
      if(sql.slice(i+1).trim()!=="")fail("one statement only");
      break;
    }
    if(c==="-"&&sql[i+1]==="-")fail("comments not allowed");
    if(c==="'"){
      let out="";i++;
      for(;;){
        if(i>=sql.length)fail("unterminated string literal");
        if(sql[i]==="'"){
          if(sql[i+1]==="'"){out+="'";i+=2;continue;}
          i++;break;
        }
        out+=sql[i++];
      }
      tokens.push({type:"string",value:out});
      continue;
    }
    if(/[(),*]/.test(c)){
      tokens.push({type:"punct",value:c});i++;continue;
    }
    const op=/^(>=|<=|!=|=|>|<)/.exec(sql.slice(i));
    if(op){tokens.push({type:"op",value:op[1]});i+=op[1].length;continue;}
    const num=/^-?\d+(\.\d+)?/.exec(sql.slice(i));
    if(num&&/[0-9]/.test(c)||num&&c==="-"&&/[0-9]/.test(sql[i+1]||"")){
      tokens.push({type:"number",value:Number(num[0])});
      i+=num[0].length;continue;
    }
    const word=/^[A-Za-z_]\w*/.exec(sql.slice(i));
    if(word){
      tokens.push({type:"word",value:word[0]});
      i+=word[0].length;continue;
    }
    fail(`unexpected character ${c}`);
  }
  if(!tokens.length)fail("empty statement");
  return tokens;
}

const esc=s=>String(s).replace(/[&<>"']/g,
  c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// renderUi is a safe-subset renderer, not an HTML passthrough:
//  - tag allowlist (script/iframe/object/embed/style/link/meta/base/
//    form and other active content become div);
//  - attribute allowlist per tag (on*/style/srcdoc/srcset/ping/
//    formaction/form/autofocus/is/slot/contenteditable/accesskey and
//    every unlisted attribute are dropped);
//  - URL attributes scheme-checked: http/https/mailto/tel and
//    same-origin relative paths only. Protocol-relative (//host,
//    /\host, \\host), backslash, javascript:/vbscript:/data:text/html
//    never pass; data:image/* raster only for src/poster;
//  - id/name values that would clobber host-page globals
//    (location, cookie, document, ...) are dropped;
//  - textarea/option render text only, so nested markup cannot break
//    out and become live elements; void tags render no children;
//  - nesting depth and node count are capped.
const SAFE_TAGS=new Set(("a abbr article aside audio b blockquote br "+
  "button caption code dd details div dl dt em figcaption figure "+
  "footer h1 h2 h3 h4 h5 h6 header hr i img input label li main nav "+
  "ol option p pre section select small source span strong sub summary "+
  "sup table tbody td textarea tfoot th thead tr track u ul video")
  .split(" "));
const VOID_TAGS=new Set(["br","hr","img","input","source","track"]);
const TEXT_ONLY_TAGS=new Set(["textarea","option"]);
const GLOBAL_ATTRS=new Set(["id","name","class","title","lang","dir",
  "hidden","role","tabindex"]);
const TAG_ATTRS={
  a:new Set(["href","hreflang","rel","target","type"]),
  audio:new Set(["src","controls","loop","muted","preload"]),
  blockquote:new Set(["cite"]),
  button:new Set(["type","value","disabled"]),
  details:new Set(["open"]),
  img:new Set(["src","alt","width","height","loading","decoding"]),
  input:new Set(["type","value","placeholder","checked","disabled",
    "readonly","required","min","max","step","maxlength","minlength",
    "size","alt","src","width","height","accept","multiple"]),
  label:new Set(["for"]),
  li:new Set(["value"]),
  ol:new Set(["start","reversed","type"]),
  option:new Set(["value","label","selected","disabled"]),
  select:new Set(["disabled","required","multiple","size"]),
  source:new Set(["src","type","media"]),
  td:new Set(["colspan","rowspan"]),
  textarea:new Set(["placeholder","rows","cols","disabled","readonly",
    "required","maxlength","minlength","wrap"]),
  th:new Set(["colspan","rowspan","scope"]),
  time:new Set(["datetime"]),
  track:new Set(["src","kind","srclang","label","default"]),
  video:new Set(["src","poster","controls","loop","muted","preload",
    "width","height","playsinline"]),
};
const URL_ATTRS=new Set(["href","src","poster","cite"]);
const INPUT_TYPES=new Set(["text","search","email","url","tel","number",
  "checkbox","radio","submit","button","reset","date","time",
  "datetime-local","month","week","color","range","file","image"]);
const CLOBBER_NAMES=new Set(("location document window self top parent "+
  "frames opener cookie forms images links scripts body head title "+
  "event name id src href action method submit reset elements children "+
  "parentnode innerhtml outerhtml textcontent nodename tagname "+
  "constructor prototype __proto__ hasownproperty tostring valueof "+
  "alert fetch eval globalthis global process require module exports "+
  "navigator history localstorage sessionstorage indexeddb "+
  "customelements shadowroot form ownerdocument defaultview").split(" "));
function safeUrl(attr,value){
  const raw=String(value).trim();
  if(!raw||raw.includes("\\"))return null;
  const compact=raw.replace(/[\u0000-\u0020\u007f]/g,"");
  if(compact.startsWith("//"))return null; // protocol-relative
  const m=compact.match(/^([a-z][a-z0-9+.-]*):/i);
  if(!m)return raw; // same-origin relative / fragment / query
  const scheme=m[1].toLowerCase();
  if(["http","https","mailto","tel"].includes(scheme))return raw;
  if(scheme==="data"&&(attr==="src"||attr==="poster")&&
     /^data:image\/(png|jpe?g|gif|webp);/i.test(compact))return raw;
  return null;
}
export function renderUi(node){
  const budget={nodes:0};
  // Text-only subtrees obey the same depth/node caps as render():
  // iterative walk (no stack recursion), every visited item charged
  // to the budget, cycles die at the depth cap with a controlled
  // error instead of RangeError.
  const textOf=(n,depth)=>{
    let out=n.text?String(n.text):"";
    const stack=(Array.isArray(n.children)?n.children:[])
      .map(child=>[child,depth+1]).reverse();
    while(stack.length){
      const[child,d]=stack.pop();
      if(child==null)continue;
      if(d>256)throw new Error("renderUi: nesting too deep");
      if(++budget.nodes>100000)
        throw new Error("renderUi: too many nodes");
      if(typeof child!=="object"){out+=String(child);continue;}
      if(child.text)out+=String(child.text);
      const kids=Array.isArray(child.children)?child.children:[];
      for(let i=kids.length-1;i>=0;i--)stack.push([kids[i],d+1]);
    }
    return out;
  };
  const render=(n,depth)=>{
    if(n==null)return "";
    if(typeof n!=="object")return esc(n);
    if(depth>256)throw new Error("renderUi: nesting too deep");
    if(++budget.nodes>100000)
      throw new Error("renderUi: too many nodes");
    const wanted=String(n.tag||"div").toLowerCase();
    const tag=SAFE_TAGS.has(wanted)?wanted:"div";
    const allowed=TAG_ATTRS[tag];
    let hasTargetBlank=false,relTokens=null;
    const attrParts=[],seenAttrs=new Set();
    if(isPlainObject(n.attrs))
      for(const[rawKey,v]of Object.entries(n.attrs)){
        const k=rawKey.toLowerCase();
        if(seenAttrs.has(k))continue; // first wins, no dup attrs
        seenAttrs.add(k);
        if(!/^[a-z][a-z0-9_.:-]*$/.test(k))continue;
        if(v===null||v===undefined||v===false)continue;
        if(typeof v==="object")continue;
        const isData=k.startsWith("data-")&&k.length>5;
        const isAria=k.startsWith("aria-")&&k.length>5;
        if(!isData&&!isAria&&!GLOBAL_ATTRS.has(k)&&
           !(allowed&&allowed.has(k)))continue;
        if((k==="id"||k==="name")&&
           CLOBBER_NAMES.has(String(v).trim().toLowerCase()))continue;
        if(tag==="input"&&k==="type"&&
           !INPUT_TYPES.has(String(v).toLowerCase()))continue;
        if(tag==="button"&&k==="type"&&
           !["submit","button","reset"].includes(
             String(v).toLowerCase()))continue;
        if(k==="target"){
          if(!["_blank","_self","_parent","_top"].includes(String(v)))
            continue;
          if(String(v)==="_blank")hasTargetBlank=true;
        }
        if(k==="rel"){
          // Supplied rel is sanitised, never passed through raw:
          // "opener" re-enables window.opener tabnabbing.
          relTokens=v===true?[]:[...new Set(String(v).toLowerCase()
            .split(/\s+/).filter(t=>t&&t!=="opener"))];
          continue;
        }
        if(URL_ATTRS.has(k)){
          const url=safeUrl(k,v);
          if(url===null)continue;
          attrParts.push(` ${k}="${esc(url)}"`);
          continue;
        }
        attrParts.push(` ${k}="${esc(v===true?"":v)}"`);
      }
    if(hasTargetBlank){
      relTokens??=[];
      for(const t of["noopener","noreferrer"])
        if(!relTokens.includes(t))relTokens.push(t);
    }
    if(relTokens&&relTokens.length)
      attrParts.push(` rel="${esc(relTokens.join(" "))}"`);
    const attrs=attrParts.join("");
    if(VOID_TAGS.has(tag))return `<${tag}${attrs}></${tag}>`;
    if(TEXT_ONLY_TAGS.has(tag))
      return `<${tag}${attrs}>${esc(textOf(n,depth))}</${tag}>`;
    const kids=(Array.isArray(n.children)?n.children:[])
      .map(child=>render(child,depth+1)).join("");
    return `<${tag}${attrs}>${n.text?esc(n.text):""}${kids}</${tag}>`;
  };
  return render(node,0);
}

// Closed-form linear regression (real training, tiny model class).
export function trainLinear(xs,ys){
  if(!Array.isArray(xs)||!Array.isArray(ys)||xs.length!==ys.length||xs.length<2||
     [...xs,...ys].some(v=>typeof v!=="number"||!Number.isFinite(v)))
    throw new Error("trainLinear needs paired finite xs/ys, n>=2");
  const n=xs.length;
  // Scaled arithmetic: means as sum(v/n) and centred moments in
  // units of max|dx|/max|dy|, so finite extreme inputs (1e308)
  // yield a finite model instead of silent NaN. A model whose
  // true w/b/mse exceed the finite range throws, never NaNs.
  const moderate=[...xs,...ys].every(v=>Math.abs(v)<1e150);
  const mx=moderate?xs.reduce((a,v)=>a+v,0)/n:xs.reduce((a,v)=>a+v/n,0);
  const my=moderate?ys.reduce((a,v)=>a+v,0)/n:ys.reduce((a,v)=>a+v/n,0);
  const sx=Math.max(...xs.map(v=>Math.abs(v-mx))),
        sy=Math.max(...ys.map(v=>Math.abs(v-my)));
  if(!sx)throw new Error("trainLinear: zero variance");
  // Exact unscaled path for moderate magnitudes (perfect fits give
  // mse exactly 0); scaled path only when squares could overflow.
  const exact=sx<1e150&&sy<1e150;
  let num=0,den=0;
  for(let i=0;i<n;i++){
    const dx=exact?xs[i]-mx:(xs[i]-mx)/sx;
    const dy=exact?ys[i]-my:(sy?(ys[i]-my)/sy:0);
    num+=dx*dy;den+=dx*dx;}
  if(!den)throw new Error("trainLinear: zero variance");
  const wScaled=num/den,w=exact?wScaled:(sy?wScaled*sy/sx:0),b=my-w*mx;
  const mse=exact?ys.reduce((a,y,i)=>{const r=y-(my+w*(xs[i]-mx));return a+r*r;},0)/n
    :(sy?sy*sy*(ys.reduce((a,y,i)=>{
    const r=(y-my)/sy-wScaled*(xs[i]-mx)/sx;return a+r*r;},0)/n):0);
  if(!Number.isFinite(w)||!Number.isFinite(b)||!Number.isFinite(mse))
    throw new Error("trainLinear: model out of finite range");
  const predict=x=>{
    if(typeof x!=="number"||!Number.isFinite(x))
      throw new Error("trainLinear predict needs a finite number");
    const out=my+w*(x-mx);
    if(!Number.isFinite(out))
      throw new Error("trainLinear predict: result out of finite range");
    return out;};
  return {w,b,predict,mse,n};
}

// Binary logistic regression, deterministic full-batch gradient descent.
// Bound: numeric features only, no regularisation/feature scaling/deep ML.
export function trainLogistic(X,y,opts={}){
  if(!opts||typeof opts!=="object"||Array.isArray(opts))throw new Error("trainLogistic: options object");
  for(const k of Object.keys(opts))if(!["epochs","lr","learningRate"].includes(k))throw new Error(`trainLogistic: unknown option ${k}`);
  if(opts.lr!==undefined&&opts.learningRate!==undefined&&opts.lr!==opts.learningRate)throw new Error("trainLogistic: conflicting lr/learningRate");
  const epochs=opts.epochs??500,lr=opts.lr??opts.learningRate??0.1;
  if(!Number.isInteger(epochs)||epochs<1)throw new Error("trainLogistic: epochs positive integer");
  if(typeof lr!=="number"||!Number.isFinite(lr)||lr<=0)throw new Error("trainLogistic: lr positive finite");
  if(!Array.isArray(X)||X.length<2||!Array.isArray(y)||X.length!==y.length)throw new Error("trainLogistic needs paired X/y, n>=2");
  const d=Array.isArray(X[0])?X[0].length:0;
  if(!d||X.some(r=>!Array.isArray(r)||r.length!==d||r.some(v=>typeof v!=="number"||!Number.isFinite(v))))
    throw new Error("trainLogistic: finite numeric feature rows of equal length");
  if(y.some(v=>v!==0&&v!==1))throw new Error("trainLogistic: labels must be 0/1");
  let w=Array(d).fill(0),b=0;
  const sig=z=>1/(1+Math.exp(-z));
  for(let e=0;e<epochs;e++){
    const gw=Array(d).fill(0);let gb=0;
    for(let i=0;i<X.length;i++){
      const p=sig(w.reduce((a,wj,j)=>a+wj*X[i][j],b)),err=p-y[i];
      for(let j=0;j<d;j++)gw[j]+=err*X[i][j];gb+=err;
    }
    for(let j=0;j<d;j++)w[j]-=lr*gw[j]/X.length;
    b-=lr*gb/X.length;
  }
  if(w.some(v=>!Number.isFinite(v))||!Number.isFinite(b))
    throw new Error("trainLogistic: model out of finite range");
  const predictProba=x=>{
    const row=Array.isArray(x)?x:[x];
    if(row.length!==d||row.some(v=>typeof v!=="number"||!Number.isFinite(v)))
      throw new Error(`trainLogistic: predict needs ${d} finite numeric features`);
    return sig(w.reduce((a,wj,j)=>a+wj*row[j],b));};
  const predict=x=>predictProba(x)>=0.5?1:0;
  const accuracy=X.reduce((a,x,i)=>a+(predict(x)===y[i]?1:0),0)/X.length;
  return {w,b,predict,predictProba,accuracy,n:X.length};
}

// Multiclass nearest-centroid classifier. Bound: Euclidean, unscaled.
export function trainClassifier(X,y){
  if(!Array.isArray(X)||X.length<2||!Array.isArray(y)||X.length!==y.length)throw new Error("trainClassifier needs paired X/y, n>=2");
  const d=Array.isArray(X[0])?X[0].length:0;
  if(!d||X.some(r=>!Array.isArray(r)||r.length!==d||r.some(v=>typeof v!=="number"||!Number.isFinite(v))))
    throw new Error("trainClassifier: finite numeric feature rows of equal length");
  if(y.some(v=>!(typeof v==="string"&&v.length>0)&&
      !(typeof v==="number"&&Number.isFinite(v))))
    throw new Error("trainClassifier: labels must be non-empty strings or finite numbers");
  // Labels keep their identity: 1, "1", "01", "1e1" are four
  // classes, never String/Number-coerced into duplicates.
  const groups=new Map();
  X.forEach((x,i)=>{if(!groups.has(y[i]))groups.set(y[i],[]);
    groups.get(y[i]).push(x);});
  const centroids=[...groups.entries()].map(([label,rows])=>({
    label,
    center:Array.from({length:d},(_,j)=>
      rows.reduce((a,r)=>a+r[j]/rows.length,0))}));
  const predict=x=>{
    const row=Array.isArray(x)?x:[x];
    if(row.length!==d||row.some(v=>typeof v!=="number"||!Number.isFinite(v)))
      throw new Error(`trainClassifier: predict needs ${d} finite numeric features`);
    return centroids
      .map(c=>({label:c.label,
        dist:Math.hypot(...c.center.map((cj,j)=>cj-row[j]))}))
      .sort((a,b)=>a.dist-b.dist)[0].label;};
  const accuracy=X.reduce((a,x,i)=>a+(predict(x)===y[i]?1:0),0)/X.length;
  return {centroids,predict,accuracy,n:X.length,classes:centroids.map(c=>c.label)};
}

export function runInWorker(program,{timeoutMs=10000}={}){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./worker-entry.mjs",import.meta.url),{workerData:{program}});
    const timer=setTimeout(()=>{worker.terminate();reject(new Error("worker timeout"));},timeoutMs);
    worker.once("message",m=>{clearTimeout(timer);worker.terminate();resolve(m);});
    worker.once("error",e=>{clearTimeout(timer);reject(e);});
  });
}
