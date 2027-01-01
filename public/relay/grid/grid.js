'use strict';
const $ = id => document.getElementById(id);
const board = $('board'), drawer = $('drawer');
// The iPhone Code Scanner can pass the current URL into a separate Safari
// context. Keep the fragment during the handoff. Never put it in the query.
let initial = location.hash.slice(1);
const names = {working:'Working',waiting:'Waiting',done:'Done',idle:'Idle',error:'Failed'};
const priority = ['error','waiting','working','done','idle'];
const paths = {
  working:'M8 5.5 17.5 12 8 18.5Z',waiting:'M9 6.5v11M15 6.5v11',
  done:'m5.4 12.3 4.5 4.5L18.8 7.4',idle:'M7 12h10',error:'M12 5.5v8m0 4.5v.1',
  Codex:'m5 6 6 6-6 6m8-1h6',Claude:'M12 2v20M2 12h20M5 5l14 14M5 19 19 5M8 3l8 18M3 8l18 8M3 16l18-8M8 21l8-18'
};
const portrait = matchMedia('(max-width:585px),(orientation:portrait)');
const state = {snapshot:null,projects:[],filter:'',selection:null,link:null,received:0,mode:'offline'};
const prefs = ['recent','idle','compact'];
let wake = null, wantWake = false, toastTimeout;
const node = (tag,cls,text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
function symbol(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[key]);
  path.setAttribute('stroke-linecap','round');
  path.setAttribute('stroke-width',key==='Claude'?'1.9':'2.4');
  path.setAttribute('stroke','currentColor');
  path.setAttribute('fill',key==='working'?'currentColor':'none');
  if (Object.hasOwn(names,key)) {
    path.removeAttribute('stroke');
    if (key==='working') path.setAttribute('fill','#14201f');
  }
  svg.append(path);
  return svg;
}
function lamp(status) {
  const el = node('span','lamp '+status);
  el.title = names[status];
  el.append(symbol(status));
  return el;
}
function toolIcon(name) {
  const el = node('div','glyph');
  if (name==='Claude' || name==='Codex') {
    el.classList.add(name.toLowerCase());
    el.append(symbol(name));
  } else el.textContent = Array.from(name)[0].toUpperCase();
  el.setAttribute('aria-hidden','true');
  return el;
}
function notify(msg) {
  $('toast').textContent=msg;
  $('toast').hidden=false;
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>$('toast').hidden=true,2400);
}
function elapsed(agent) {
  const seconds = Math.max(0,Math.floor((state.snapshot.time-agent.updatedAt)/1000));
  if (seconds<10) return 'just now';
  if (seconds<60) return seconds+'s ago';
  if (seconds<3600) return Math.floor(seconds/60)+'m ago';
  return Math.floor(seconds/3600)+'h ago';
}
function totals(agents) {
  const counts = {working:0,waiting:0,done:0,idle:0,error:0};
  for (const agent of agents) counts[agent.status]++;
  return counts;
}
const filterButtons = {};
for(const key of Object.keys(names)){
  const btn=node('button','filter '+key);
  btn.append(node('b','',0),node('span','',names[key]));
  btn.onclick=()=>{state.filter=state.filter===key?'':key;render(true)};
  filterButtons[key]=btn;
  $('filters').append(btn);
}
function visibleAgents() {
  return state.snapshot.agents.filter(a=>(a.status!=='done'||$('recent').checked) &&
    (a.status!=='idle'||$('idle').checked));
}
function cell(project,provider,agents,compact){
  if(!agents.length) return node('div','slot','·');
  const counts=totals(agents);
  const active=priority.filter(s=>counts[s]);
  const focused=state.filter && counts[state.filter] ? state.filter : active[0];
  const label=active.map(s=>counts[s]+' '+names[s].toLowerCase()).join(', ');
  const btn=node('button','tile '+focused);
  btn.dataset.key=JSON.stringify([project,provider]);
  btn.classList.toggle('dim',Boolean(state.filter && !counts[state.filter]));
  const ordered=agents.slice().sort(agentOrder);
  const displayed=state.filter && counts[state.filter]? ordered.filter(a=>a.status===state.filter):ordered;
  const limit=compact?2:3;
  const shown=displayed.slice(0,limit);
  btn.setAttribute('aria-label',[project,provider,label,...shown.map(a=>a.label)].join(', '));
  if(displayed.length===1){
    const marks=node('span','marks');
    marks.append(lamp(focused),node('em','',names[focused]));
    btn.append(marks,node('b','chatTitle',displayed[0].label));
  } else {
    btn.classList.add('stack');
    for(const agent of shown) {
      const row=node('span','chatRow');
      row.append(lamp(agent.status),node('span','',agent.label));
      if(agent===shown.at(-1) && displayed.length>limit)row.append(node('b','more','+'+(displayed.length-limit)));
      btn.append(row);
    }
  }
  btn.onclick=()=>{
    state.selection={project,provider};
    $('prefs').hidden=true;
    $('details').hidden=false;
    updateDetails();
    drawer.showModal();
  };
  return btn;
}
function agentOrder(a,b){
  return priority.indexOf(a.status)-priority.indexOf(b.status)||a.label.localeCompare(b.label)||a.id.localeCompare(b.id);
}
let lastLayout='';
function render(force=false) {
  const snap=state.snapshot;
  if(!snap)return;
  const agents=visibleAgents();
  const counts=totals(agents);
  if(!counts[state.filter]) state.filter='';
  for(const [key,btn] of Object.entries(filterButtons)) {
    btn.firstChild.textContent=counts[key];
    btn.setAttribute('aria-pressed',String(state.filter===key));
    btn.hidden=key==='error' && !counts.error || key==='done' && !$('recent').checked || key==='idle' && !$('idle').checked;
    btn.disabled=counts[key]===0;
  }
  const providers=snap.providers.map(p=>p.name);
  const existing=new Set(agents.map(a=>a.project));
  state.projects=state.projects.filter(p=>existing.has(p));
  for(const project of [...existing].sort((a,b)=>a.localeCompare(b))) {
    if(!state.projects.includes(project))state.projects.push(project);
  }
  const projects=state.projects;
  $('summary').textContent=projects.length+' project'+(projects.length===1?'':'s')+' · '+agents.length+' agent'+(agents.length===1?'':'s');
  const failed=snap.providers.filter(p=>!p.ok).map(p=>p.name);
  if(state.mode==='live') warn(failed.length?'Incomplete data from '+failed.join(', '):'');
  $('hint').textContent=state.mode==='live'?(state.filter?'Tap '+names[state.filter]+' to reset':'Updated '+new Date(snap.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})):'Last known states';
  if(drawer.open)updateDetails();
  const swapped=portrait.matches,compact=$('compact').checked;
  const columns=swapped?providers:projects, rows=swapped?projects:providers;
  const min=compact?(swapped?94:78):116;
  // Keep tap targets and keyboard focus intact across unchanged polls.
  const layout=JSON.stringify([projects,providers,swapped,compact,state.filter,agents.map(a=>[a.id,a.status,a.label]).sort()]);
  if(layout===lastLayout&&!force)return;
  lastLayout=layout;
  const focus=document.activeElement?.dataset.key;
  const restore={x:board.scrollLeft,y:board.scrollTop};
  const grid=document.createDocumentFragment();
  board.classList.toggle('compact',compact);
  board.dataset.empty=String(!agents.length);
  if(!agents.length) {
    const empty=node('div','empty');
    empty.append(node('b','',snap.agents.length?'No matching sessions':'No recent sessions'),
      node('span','',snap.agents.length?'Turn on idle sessions or recent completions in Display.':failed.length?'Open Display to check the sources.':'Start a task on your PC. Relay checks every three seconds.'));
    board.replaceChildren(empty);
    return;
  }
  board.style.setProperty('--cols',columns.length);
  board.style.setProperty('--rows',rows.length);
  board.style.setProperty('--min',min+'px');
  const corner=node('div','corner',swapped?'Project':'Tool');
  grid.append(corner);
  for(const col of columns) {
    const header=node('div','col');
    header.append(node('span','name',col));
    header.title=col;
    grid.append(header);
  }
  const groups=new Map();
  for(const a of agents) {
    const key=JSON.stringify([a.project,a.provider]);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(a);
  }
  for(const row of rows) {
    const head=node('div','row');
    if(!swapped)head.append(toolIcon(row));
    head.append(node('span','name',row));
    head.title=row;
    grid.append(head);
    for (const col of columns) {
      const project=swapped?row:col,provider=swapped?col:row;
      grid.append(cell(project,provider,groups.get(JSON.stringify([project,provider]))||[],compact));
    }
  }
  board.replaceChildren(grid);
  board.scrollLeft=restore.x;
  board.scrollTop=restore.y;
  if(focus)Array.from(board.querySelectorAll('button')).find(b=>b.dataset.key===focus)?.focus({preventScroll:true});
}
function updateDetails() {
  const snap=state.snapshot;
  if(!state.selection) {
    $('eyebrow').textContent='Relay';
    $('drawerTitle').textContent='Display & sources';
    const lines=(snap?.providers||[]).map(p=>{
      const row=node('div','source'), count=snap.agents.filter(a=>a.provider===p.name).length;
      row.append(node('span','',p.name==='Claude'?'Claude Code':p.name),
        node('b',!p.ok?'error':state.mode==='live'?'done':'idle',!p.ok?'Check source':count+' session'+(count===1?'':'s')));
      return row;
    });
    $('sources').replaceChildren(...lines);
    $('freshness').textContent=snap?'Last update '+new Date(snap.time).toLocaleTimeString()+' · '+(state.mode==='live'?'Live':'Offline'):'Waiting for your PC.';
    $('disconnect').hidden=!code;
    $('handoff').hidden=!code;
    return;
  }
  const {project,provider}=state.selection;
  const matches=visibleAgents().filter(a=>a.provider===provider && a.project===project);
  matches.sort(agentOrder);
  $('eyebrow').textContent=provider+' · '+(state.mode==='live'?'Live':'Last known states');
  $('drawerTitle').textContent=project;
  const items=matches.map(a=>{
    const row=node('div','listItem'), text=node('div','text');
    text.append(node('b','',a.label),node('small','',a.activity));
    const status=node('aside',a.status,names[a.status]);
    status.append(node('time','',elapsed(a)));
    row.append(lamp(a.status),text,status);
    return row;
  });
  if(!items.length) items.push(node('p','','No sessions remain in this cell.'));
  $('details').replaceChildren(...items);
}
$('settings').onclick=()=>{
  state.selection=null;
  $('prefs').hidden=false;
  $('details').hidden=true;
  updateDetails();
  drawer.showModal();
};
$('close').onclick=()=>drawer.close();
drawer.addEventListener('close',()=>{
  $('manual').value='';
  $('manual').hidden=$('copyStatus').hidden=true;
});
$('copy').onclick=async()=>{
  if(!code)return;
  const privateLink=location.origin+location.pathname+location.search+'#'+initial;
  try{
    await navigator.clipboard.writeText(privateLink);
    $('copyStatus').textContent='Copied. Paste into Safari’s address bar.';
  }catch{
    $('manual').value=privateLink;
    $('manual').hidden=false;
    $('manual').select();
    $('copyStatus').textContent='Copy the selected link and paste it into Safari.';
  }
  $('copyStatus').hidden=false;
};
drawer.addEventListener('click',event=>{
  if(event.target!==drawer)return;
  const b=drawer.getBoundingClientRect();
  if(event.clientX<b.left || event.clientX>b.right || event.clientY<b.top || event.clientY>b.bottom) drawer.close();
});
for(const key of prefs){
  try {const value=localStorage.getItem('relay.grid.'+key);if(value!==null)$(key).checked=value==='true'}catch{}
  $(key).onchange=()=>{
    try{localStorage.setItem('relay.grid.'+key,$(key).checked)}catch{}
    render(true);
  };
}
window.addEventListener('resize',()=>render(true));
function warn(text){
  $('alert').textContent=text;
  $('alert').hidden=!text;
  $('alert').disabled=Boolean(state.link);
}
function mode(value,label) {
  document.body.dataset.link=state.mode=value;
  $('connection').textContent=label;
}
async function keepAwake(){
  if(wake || !wantWake || document.hidden)return;
  try {
    const lock=await navigator.wakeLock.request('screen');
    if(!wantWake){await lock.release();return}
    wake=lock;
    $('wake').setAttribute('aria-pressed','true');
    lock.addEventListener('release',()=>{
      if(wake===lock)wake=null;
      $('wake').setAttribute('aria-pressed','false');
    });
    notify('Keeping the screen awake');
  }catch{wantWake=false;notify('Screen wake lock unavailable')}
}
$('wake').hidden=!navigator.wakeLock;
$('wake').onclick=async()=>{
  wantWake=!wantWake;
  if(wantWake)await keepAwake();
  else{await wake?.release();notify('Using normal screen timeout')}
};
function parseCode(value) {
  const parts = /^(\d{1,3}(?:\.\d{1,3}){3}):4433\/([\w-]{43})\/([\w-]{32})$/.exec(value);
  if(!parts)return null;
  const ip=parts[1].split('.').map(Number), [a,b]=ip;
  if(ip.join('.')!==parts[1]||ip.some(n=>n>255)||
     !(a===10 || a===172&&b>=16&&b<=31 || a===192&&b===168))return null;
  const hash=atob(parts[2].replace(/-/g,'+').replace(/_/g,'/')+'=');
  return {host:parts[1],pin:Uint8Array.from(hash,ch=>ch.charCodeAt(0)),token:parts[3]};
}
let code=parseCode(initial),retryTimer,attempt=0;
function message(heading,instruction,retry=false) {
  $('heading').textContent=heading;
  $('instruction').textContent=instruction;
  $('retry').hidden=!retry;
}
function closeLink(){
  clearTimeout(retryTimer);
  const link=state.link;
  state.link=null;
  clearTimeout(link?.watchdog);
  try{link?.transport?.close()}catch{}
}
function fail(link,reason) {
  if(state.link!==link)return;
  closeLink();
  mode('lost','Offline');
  const retry=attempt++<4;
  const text=reason+(retry?' · Reconnecting…':' · Tap to reconnect');
  if(!state.snapshot)message('Connection lost',text+'. Check Wi-Fi and scan the latest code if Relay restarted.',true);
  else {
    warn('Showing last known states. '+text);
    $('hint').textContent='Last known states';
    if(drawer.open)updateDetails();
  }
  if(retry)retryTimer=setTimeout(connect,Math.min(12000,1200*2**attempt));
}
function watch(link,ms) {
  clearTimeout(link.watchdog);
  link.watchdog=setTimeout(()=>fail(link,'No reply from PC'),ms);
}
function data(link,line) {
  if(line==='READY'){link.paired=true;watch(link,12000);return}
  if(!link.paired)throw new Error('Unexpected handshake');
  watch(link,13000);
  state.received=Date.now();
  if(line==='STALE') {
    mode('lost','Waiting');
    if(!state.snapshot)message('Reading sessions','Connected to your PC. Waiting for agent status.');
    else{warn('Agent feed paused. Showing last known states.');$('hint').textContent='Last known states';if(drawer.open)updateDetails()}
    return;
  }
  const snap=JSON.parse(line);
  if(snap.type!=='snapshot'||!Array.isArray(snap.agents)||!Array.isArray(snap.providers))throw new Error('Unexpected data');
  attempt=0;
  state.snapshot=snap;
  mode('live','Live');
  $('pair').hidden=true;
  board.hidden=$('filters').hidden=false;
  render();
}
async function connect(){
  if(!code||state.link)return;
  clearTimeout(retryTimer);
  const link=state.link={};
  if(!state.snapshot){
    mode('busy','Pairing');
    message('Connecting to your PC','Allow local network access if prompted.');
  } else {
    mode('lost','Syncing');
    warn('Reconnecting to your PC. Showing last known states.');
  }
  watch(link,15000);
  try{
    const transport=link.transport=new WebTransport('https://'+code.host+':4433/relay',{
      serverCertificateHashes:[{algorithm:'sha-256',value:code.pin.buffer}]
    });
    transport.closed.then(()=>fail(link,'Link closed'),()=>fail(link,'Network error'));
    await transport.ready;
    if(state.link!==link)return;
    const stream=await transport.createBidirectionalStream();
    if(state.link!==link)return;
    const writer=stream.writable.getWriter();
    await writer.write(new TextEncoder().encode('PAIR '+code.token+'\n'));
    writer.releaseLock();
    const reader=stream.readable.getReader(),decoder=new TextDecoder();
    let buffer='';
    while(state.link===link){
      const {done,value}=await reader.read();
      if(state.link!==link)return;
      if(done)return fail(link,'Link ended');
      buffer+=decoder.decode(value,{stream:true});
      const lines=buffer.split('\n');
      buffer=lines.pop();
      for(const line of lines)data(link,line);
      if(buffer.length>2097152)throw new Error('Frame too large');
    }
  }catch{fail(link,link.paired?'Feed error':'Pairing failed')}
}
function retryNow(){if(!state.link&&code){attempt=0;connect()}}
$('retry').onclick=retryNow;
$('alert').onclick=retryNow;
window.addEventListener('online',retryNow);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return;
  if(state.link&&state.received&&Date.now()-state.received>12000)closeLink();
  retryNow();
  keepAwake();
});
$('disconnect').onclick=()=>{
  closeLink();code=null;initial='';state.snapshot=null;wantWake=false;wake?.release();
  history.replaceState(null,'',location.pathname+location.search);
  location.reload();
};
// Safari may reuse an existing grid tab. A fragment-only navigation doesn't
// re-run the page, so restart with the new URL and discard the previous state.
window.addEventListener('hashchange',()=>{
  if(location.hash.slice(1)!==initial)location.reload();
});
if(initial&&!code)history.replaceState(null,'',location.pathname+location.search);
if(!window.isSecureContext||!window.WebTransport){
  message('WebTransport required','Open the QR link in Safari on iOS 26.4 or later, or a browser with compatible WebTransport support.');
} else if(initial&&!code) {
  message('Invalid pairing code','Scan Pair.png from the latest Relay session.');
} else if(code)connect();
