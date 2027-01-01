import {createPublicKey,generateKeyPairSync,sign,verify} from "node:crypto";
// Signed execution proof: Ed25519 signature over the hash-chained
// trace proof. Secret key stays with its owner, never in the bundle.
//
// Trust root: the publicKey embedded in a bundle is attacker-controlled,
// so verifying against it alone proves only self-consistency — anyone
// can forge a bundle with their own keypair. verifySignedProof therefore
// requires a pinned key supplied out of band:
//   verifySignedProof(bundle,{publicKey:ownerKey})
//   verifySignedProof(bundle,{trustedKeys:[keyA,keyB]})
// The embedded key must match a pinned key and the signature must verify
// under that pinned key. Callers that genuinely only want the legacy
// self-consistency check must say so explicitly:
//   verifySignedProof(bundle,{allowEmbeddedKey:true})
export function createIdentity(){
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  return {
    publicKey:publicKey.export({type:"spki",format:"pem"}),
    privateKey:privateKey.export({type:"pkcs8",format:"pem"}),
  };
}
export function signProof({proof,program,status},identity){
  const payload=JSON.stringify({proof,program,status});
  const signature=sign(null,Buffer.from(payload),identity.privateKey)
    .toString("base64");
  return {proof,program,status,signature,publicKey:identity.publicKey,
    algorithm:"Ed25519"};
}
// Canonical PEM form so key comparison is not fooled by whitespace/CRLF
// differences (or by a non-key string that merely looks similar).
export function canonicalPublicKey(key){
  try{
    if(typeof key!=="string"||!key.trim())return null;
    return createPublicKey(key).export({type:"spki",format:"pem"});
  }catch{return null;}
}
export function verifySignedProof(bundle,options={}){
  try{
    if(!bundle||typeof bundle!=="object"||Array.isArray(bundle))return false;
    if(typeof bundle.signature!=="string"||!bundle.signature)return false;
    if(bundle.algorithm!==undefined&&bundle.algorithm!=="Ed25519")
      return false;
    const opts=options&&typeof options==="object"?options:{};
    let pinned=[];
    if(opts.publicKey!==undefined)pinned.push(opts.publicKey);
    if(opts.trustedKeys!==undefined){
      if(typeof opts.trustedKeys==="string")pinned.push(opts.trustedKeys);
      else if(Array.isArray(opts.trustedKeys))pinned.push(...opts.trustedKeys);
      else return false;
    }
    pinned=pinned.map(canonicalPublicKey);
    if(pinned.some(k=>k===null))return false;
    const embedded=canonicalPublicKey(bundle.publicKey);
    let key;
    if(pinned.length){
      // Embedded key must be one of the pinned keys; verify under the pin,
      // never under whatever the bundle claims.
      if(!embedded||!pinned.includes(embedded))return false;
      key=embedded;
    }else if(opts.allowEmbeddedKey===true){
      if(!embedded)return false;
      key=embedded;
    }else return false; // unpinned: no trust root, fail closed
    const payload=JSON.stringify({proof:bundle.proof,
      program:bundle.program,status:bundle.status});
    return verify(null,Buffer.from(payload),key,
      Buffer.from(bundle.signature,"base64"));
  }catch{return false;}
}
