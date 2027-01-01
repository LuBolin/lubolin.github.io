'use strict';
// The Home Screen app has its own storage on iOS. Only enroll the installed
// display. A QR scanner preview or Safari tab keeps its temporary access.
const device = (() => {
  const installed = !!navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const encoder = new TextEncoder();
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const decode = hash => Uint8Array.from(atob(hash.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
  const validPin = p => /^[\w-]{43}$/.test(p) && encode(decode(p))===p;
  function parse(value) {
    const parts = /^(\d{1,3}(?:\.\d{1,3}){3}):4433\/([\w-]{43})\/([\w-]{32})$/.exec(value);
    if(!parts || !validPin(parts[2]))return null;
    const ip=parts[1].split('.').map(Number), [a,b]=ip;
    if(ip.join('.')!==parts[1]||ip.some(n=>n>255)||
       !(a===10 || a===172&&b>=16&&b<=31 || a===192&&b===168))return null;
    return {host:parts[1],pins:[parts[2]],token:parts[3]};
  }
  function parseLink(value) {
    try {
      const url=new URL(value);
      if(url.origin===location.origin && url.pathname===location.pathname && !url.username && !url.password){
        const fragment=url.hash.slice(1);
        if(parse(fragment))return fragment;
      }
    }catch{}
    return '';
  }
  // Store a non-exportable signing key, the public key and the bridge pins.
  // No chat data or QR credential is written to the database.
  function record(value) {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('relay.grid.devices',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('devices');
      req.onerror=req.onblocked=()=>reject(new Error('Cannot open storage'));
      req.onsuccess=()=>{
        const db=req.result;
        try{
          const tx=db.transaction('devices',value===undefined?'readonly':'readwrite');
          const store=tx.objectStore('devices');
          const op=value===undefined?store.get('pc'):store.put(value,'pc');
          tx.oncomplete=()=>resolve(op.result);
          tx.onabort=()=>reject(tx.error);
        }catch(e){reject(e)}
        finally{db.close()}
      };
    });
  }
  async function identity() {
    const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    const pub=await crypto.subtle.exportKey('raw',pair.publicKey);
    return {publicKey:encode(pub),privateKey:pair.privateKey};
  }
  async function begin(link,code,writer) {
    const send=line=>writer.write(encoder.encode(line+'\n'));
    link.send=send;
    if(code.privateKey) {
      link.resuming=true;
      return send('RESUME '+code.publicKey);
    }
    if(installed){
      try{link.identity=await identity()}catch{}
      if(link.identity)return send('ENROLL '+code.token+' '+link.identity.publicKey);
    }
    return send('PAIR '+code.token);
  }
  async function handshake(link,code,line) {
    if(link.resuming && !link.signed && /^CHALLENGE [\w-]{43}$/.test(line)){
      const bytes=encoder.encode('Relay resume 1|'+line.slice(10));
      const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},code.privateKey,bytes);
      link.signed=true;
      await link.send('SIGN '+encode(sig));
      return;
    }
    if(line.startsWith('TRUST ') && (link.signed || link.identity) && !link.trusted){
      const pins=line.slice(6).split(',');
      if(!pins.length || pins.length>12 || !pins.every(validPin) || !code.pins.includes(pins[0]))
        throw new Error('Invalid certificate schedule');
      link.trusted={host:code.host,pins,publicKey:(link.identity||code).publicKey,privateKey:(link.identity||code).privateKey};
      return;
    }
    if(line!=='READY' || ((link.resuming || link.identity) && !link.trusted))throw new Error('Unexpected handshake');
    link.paired=true;
  }
  return {installed,parse,parseLink,record,decode,begin,handshake};
})();
