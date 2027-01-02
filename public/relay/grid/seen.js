'use strict';
// Keep acknowledgements on this screen. Store only the opaque fingerprint of
// a specific completion and its expiry. Never save a chat, endpoint or QR.
const seenReplies=(()=>{
  const key='relay.grid.seen';
  const marks=new Map();
  try{
    for(const [hash,expiry] of JSON.parse(localStorage.getItem(key)||'[]').slice(-256)){
      if(/^[a-f0-9]{64}$/.test(hash) && Number.isSafeInteger(expiry) && expiry>Date.now())marks.set(hash,expiry);
    }
  }catch{}
  function save(){
    try{
      if(marks.size)localStorage.setItem(key,JSON.stringify([...marks]));
      else localStorage.removeItem(key);
    }catch{} // Still works for this visit if private storage is disabled.
  }
  async function prepare(snap,scope){
    await Promise.all(snap.agents.map(async a=>{
      if(a.status!=='done')return;
      const data=new TextEncoder().encode(JSON.stringify([scope,a.id,a.updatedAt]));
      const hash=await crypto.subtle.digest('SHA-256',data);
      a.completion=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    }));
  }
  function display(snap,before){
    let changed=false;
    const current=new Map(snap.agents.map(a=>[a.id,a.completion]));
    for(const a of before?.agents||[]){
      // A new turn or a native read overrides a phone-only acknowledgement.
      if(a.completion && current.has(a.id) && current.get(a.id)!==a.completion && marks.delete(a.completion))changed=true;
    }
    for(const [hash,expiry] of marks)if(expiry<=Date.now()){marks.delete(hash);changed=true}
    if(changed)save();
    return {...snap,agents:snap.agents.map(a=>a.status==='done' && marks.has(a.completion)
      ? {...a,seen:true,status:'idle',activity:'Seen on this screen'} : a)};
  }
  function toggle(snap,a){
    const match=snap.agents.find(row=>row.id===a.id);
    if(!a.completion || match?.status!=='done' || match.completion!==a.completion ||
       marks.has(a.completion)!==!!a.seen)return false;
    if(a.seen)marks.delete(a.completion);
    else marks.set(a.completion,Date.now()+86400000);
    if(marks.size>256)marks.delete(marks.keys().next().value);
    save();
    return true;
  }
  function clear(){marks.clear();save()}
  return {prepare,display,toggle,clear};
})();
