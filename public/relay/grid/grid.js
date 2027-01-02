'use strict';
const $ = id => document.getElementById(id);
const board = $('board'), drawer = $('drawer');
// The iPhone Code Scanner can pass the current URL into a separate Safari
// context. Keep the fragment during the handoff. Never put it in the query.
let initial = location.hash.slice(1);
const names = {working:'Working',waiting:'Waiting',done:'Done',idle:'Idle',error:'Failed'};
const priority = ['error','waiting','working','done','idle'];
const paths = {
  working:'M8 5.5 17.5 12 8 18.5Z',waiting:'M7.4 8a4.6 4.2 0 1 1 7.25 3.4C13 12.45 12 13 12 15m0 4v.15',
  done:'m5.4 12.3 4.5 4.5L18.8 7.4',idle:'M7 12h10',error:'M12 5.5v8m0 4.5v.1',
  Codex:'m5 6 6 6-6 6m8-1h6',Claude:'M12 2v20M2 12h20M5 5l14 14M5 19 19 5M8 3l8 18M3 8l18 8M3 16l18-8M8 21l8-18'
};
const portrait = matchMedia('(max-width:585px),(orientation:portrait)');
const state = {snapshot:null,raw:null,projects:[],filter:'',selection:null,link:null,received:0,mode:'offline'};
const prefs = ['recent','idle','compact','subagents','background','effects'];
const kindNames = {subagent:'Subagent',background:'Background'};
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
    (a.status!=='idle'||$('idle').checked) && (a.kind!=='subagent'||$('subagents').checked) &&
    (a.kind!=='background'||$('background').checked));
}
function openOnPC(agent) {
  const link=state.link;
  if(!link?.paired || state.mode!=='live' || Date.now()-state.received>12000){
    notify('Reconnect to open a chat');return;
  }
  if(link.pending){notify('Waiting for your PC');return}
  if(!/^[a-f0-9]{24}$/.test(agent.id) || !visibleAgents().some(a=>a.id===agent.id && a.open===agent.open)){
    notify('This chat is no longer available');return;
  }
  if(drawer.open)drawer.close();
  link.pending=agent.id;
  link.timeout=setTimeout(()=>{
    if(state.link===link && link.pending){
      link.pending=null;
      notify('No confirmation from PC');
    }
  },6000);
  notify(agent.open==='parent'?'Opening parent chat…':'Opening on PC…');
  link.send('OPEN '+agent.id).catch(()=>{
    if(state.link===link)fail(link,'Could not send request');
  });
}
function ack(link,line){
  const result=/^OPENED ([a-f0-9]{24}) (sent|missing|busy|failed)$/.exec(line);
  if(!result || result[1]!==link.pending)return;
  clearTimeout(link.timeout);
  link.pending=null;
  const status={sent:'Sent to PC',missing:'Chat no longer available',busy:'Wait a moment and tap again',failed:'PC could not open this chat'};
  notify(status[result[2]]);
}
function actionLabel(a){
  return a.open==='parent'?'Open parent chat on PC':'Open chat on PC';
}
function showDetails(project,provider){
  state.selection={project,provider};
  $('prefs').hidden=true;
  $('details').hidden=false;
  updateDetails();
  drawer.showModal();
}
function cell(project,provider,agents,compact){
  if(!agents.length) return node('div','slot','·');
  const counts=totals(agents);
  const active=priority.filter(s=>counts[s]);
  const focused=state.filter && counts[state.filter] ? state.filter : active[0];
  const tile=node('div','tile '+focused);
  tile.classList.toggle('dim',Boolean(state.filter && !counts[state.filter]));
  const ordered=agents.slice().sort(agentOrder);
  const displayed=state.filter && counts[state.filter]? ordered.filter(a=>a.status===state.filter):ordered;
  const limit=compact?2:3;
  const shown=displayed.slice(0,limit);
  const single=displayed.length===1;
  const details=()=>showDetails(project,provider);
  tile.classList.toggle('stack',!single);
  for(const agent of shown){
    const row=node('button',single?'oneChat':'chatRow');
    row.dataset.key=agent.id;
    row.setAttribute('aria-label',[agent.open?actionLabel(agent):'View details',agent.label,provider,project,names[agent.status]].join(', '));
    row.onclick=agent.open?()=>openOnPC(agent):details;
    if(single){
      const marks=node('span','marks');
      const waiting=agent.activity==='Needs approval'?'Approval':'Needs input';
      marks.append(lamp(focused),node('em','',focused==='waiting'?waiting:names[focused]));
      row.append(marks,node('b','chatTitle',agent.label));
    }else{
      row.append(lamp(agent.status),node('span','',agent.label));
    }
    tile.append(row);
  }
  if(!single || agents.length>1 || shown[0].open){
    const extra=displayed.length-shown.length;
    const more=node('button','more',extra?'+'+extra:'…');
    more.title='View all chats in '+project+' · '+provider;
    more.setAttribute('aria-label',more.title);
    more.dataset.key=JSON.stringify([project,provider]);
    more.onclick=details;
    tile.append(more);
  }
  return tile;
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
  $('hint').textContent=state.mode==='live'?(state.filter?'Tap '+names[state.filter]+' to reset':agents.some(a=>a.open)?'Tap a chat to open on PC':'Tap a tile for details'):'Last known states';
  if(drawer.open)updateDetails();
  const swapped=portrait.matches,compact=$('compact').checked;
  const columns=swapped?providers:projects, rows=swapped?projects:providers;
  const min=compact?(swapped?94:78):116;
  // Keep tap targets and keyboard focus intact across unchanged polls.
  const layout=JSON.stringify([projects,providers,swapped,compact,state.filter,agents.map(a=>[a.id,a.status,a.label,a.kind,a.open,a.activity==='Needs approval']).sort()]);
  if(layout===lastLayout&&!force)return;
  lastLayout=layout;
  const focus=document.activeElement?.dataset.key;
  const restore={x:board.scrollLeft,y:board.scrollTop};
  const grid=document.createDocumentFragment();
  board.classList.toggle('compact',compact);
  board.classList.toggle('fourTools',!swapped && rows.length>=4);
  board.dataset.empty=String(!agents.length);
  if(!agents.length) {
    const empty=node('div','empty');
    empty.append(node('b','',snap.agents.length?'No matching sessions':'No recent sessions'),
      node('span','',snap.agents.length?'Check the filters in Display.':failed.length?'Open Display to check the sources.':'Start a task on your PC. Relay checks every three seconds.'));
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
  if(focus && !drawer.open)Array.from(board.querySelectorAll('button')).find(b=>b.dataset.key===focus)?.focus({preventScroll:true});
}
function toggleSeen(a){
  if(!state.link?.paired || state.mode!=='live' || Date.now()-state.received>12000){
    notify('Reconnect to update this reply');return;
  }
  if(!seenReplies.toggle(state.raw,a)){
    notify('This reply has changed');return;
  }
  state.snapshot=seenReplies.display(state.raw);
  render();
}
function updateDetails() {
  const snap=state.snapshot;
  if(!state.selection) {
    $('eyebrow').textContent='Relay';
    $('drawerTitle').textContent='Display & sources';
    const visible=snap?visibleAgents():[];
    const lines=(snap?.providers||[]).map(p=>{
      const row=node('div','source'), count=snap.agents.filter(a=>a.provider===p.name).length;
      const shown=visible.filter(a=>a.provider===p.name).length;
      row.append(node('span','',p.name==='Claude'?'Claude Code':p.name),
        node('b',!p.ok?'error':state.mode==='live'?'done':'idle',!p.ok?'Check source':shown+' of '+count+' shown'));
      return row;
    });
    $('sources').replaceChildren(...lines);
    $('freshness').textContent=snap?'Last update '+new Date(snap.time).toLocaleTimeString()+' · '+(state.mode==='live'?'Live':'Offline'):'Waiting for your PC.';
    $('disconnect').hidden=!code;
    $('handoff').hidden=!code?.token || !state.link?.paired;
    $('disconnect').textContent=device.installed?'Forget this PC':'Disconnect this screen';
    return;
  }
  const {project,provider}=state.selection;
  const matches=visibleAgents().filter(a=>a.provider===provider && a.project===project);
  matches.sort(agentOrder);
  $('eyebrow').textContent=provider+' · '+(state.mode==='live'?'Live':'Last known states');
  $('drawerTitle').textContent=project;
  const items=matches.map(a=>{
    const row=node(a.open?'button':'div','listItem'), text=node('div','text');
    const kind=kindNames[a.kind];
    text.append(node('b','',a.label),node('small','',kind?kind+' · '+a.activity:a.activity));
    const status=node('aside',a.status,names[a.status]);
    status.append(node('time','',elapsed(a)));
    row.dataset.key=a.id;
    if(a.open){
      row.disabled=state.mode!=='live';
      row.onclick=()=>openOnPC(a);
      text.append(node('small','openHint',actionLabel(a)+' ↗'));
    }
    row.append(lamp(a.status),text,status);
    const entry=node('div','entry');
    entry.append(row);
    if(a.completion){
      const btn=node('button','markSeen',a.seen?'Undo':'Mark seen');
      btn.dataset.key='seen-'+a.id;
      btn.disabled=state.mode!=='live';
      btn.setAttribute('aria-label',(a.seen?'Undo mark seen':'Mark seen')+' on this screen, '+a.label);
      btn.onclick=()=>toggleSeen(a);
      entry.append(btn);
    }
    return entry;
  });
  if(!items.length) items.push(node('p','','No sessions remain in this cell.'));
  if(matches.some(a=>a.completion))items.push(node('p','seenNote','Mark seen changes Done to Idle on this screen only.'));
  const focus=document.activeElement?.dataset.key;
  $('details').replaceChildren(...items);
  if(focus)Array.from($('details').querySelectorAll('button')).find(b=>b.dataset.key===focus)?.focus({preventScroll:true});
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
  $('samples').hidden=true;
  $('samples').replaceChildren();
  $('manual').value='';
  $('manual').hidden=$('copyStatus').hidden=true;
});
$('copy').onclick=async()=>{
  if(!code?.token)return;
  const privateLink=location.origin+location.pathname+location.search+'#'+initial;
  try{
    await navigator.clipboard.writeText(privateLink);
    $('copyStatus').textContent='Copied. Paste into Safari or the Home Screen app.';
  }catch{
    $('manual').value=privateLink;
    $('manual').hidden=false;
    $('manual').select();
    $('copyStatus').textContent='Copy the selected link and paste it into Safari or the Home Screen app.';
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
    if(key==='effects')syncEffects();
    render(true);
  };
}
function syncEffects(){
  const reduced=statusEffects.reduced.matches;
  $('reduced').hidden=!reduced;
  $('effects').disabled=reduced;
  $('preview').disabled=reduced || !$('effects').checked;
  document.body.classList.toggle('still',$('preview').disabled);
  $('samples').hidden=true;
  $('samples').replaceChildren();
}
syncEffects();
statusEffects.reduced.addEventListener('change',syncEffects);
$('preview').onclick=()=>{
  const samples=$('samples');
  samples.hidden=false;
  samples.replaceChildren();
  for(const status of ['done','waiting','error']){
    const sample=node('div','sample '+status);
    sample.append(lamp(status),node('b','',names[status]));
    samples.append(sample);
    statusEffects.play(sample,status);
  }
  samples.scrollIntoView({block:'nearest'});
};
const full=$('fullscreen');
const isIPhone=/\biPhone\b/i.test(navigator.userAgent) || navigator.platform==='iPhone';
function updateFullscreen(){
  const active=!!document.fullscreenElement;
  full.hidden=isIPhone || (device.installed && !active);
  full.title=active?'Exit full screen':'Hide browser toolbar';
  full.setAttribute('aria-label',full.title);
  full.setAttribute('aria-pressed',String(active));
}
full.onclick=async()=>{
  try{
    if(document.fullscreenElement){await document.exitFullscreen();return}
    if(document.fullscreenEnabled && document.documentElement.requestFullscreen){
      await document.documentElement.requestFullscreen({navigationUI:'hide'});
      return;
    }
  }catch{}
  $('browserHelp').showModal();
};
document.addEventListener('fullscreenchange',updateFullscreen);
$('closeHelp').onclick=()=>$('browserHelp').close();
updateFullscreen();
const scale=$('scale');
function resizeUI(){
  const size=scale.valueAsNumber;
  $('percent').textContent=size+'%';
  scale.setAttribute('aria-valuetext',size+' percent');
  document.documentElement.style.setProperty('--zoom',size/100);
  try{localStorage.setItem('relay.grid.scale',size)}catch{}
}
try{
  scale.value=localStorage.getItem('relay.grid.scale')||'100';
}catch{}
scale.oninput=resizeUI;
$('resetScale').onclick=()=>{scale.value='100';resizeUI()};
resizeUI();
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

let code=null,retryTimer,attempt=0;
const installed=device.installed;
$('memory').textContent=installed?'Pair once to remember this PC on this device.':
  'In Safari, use Share → Add to Home Screen and leave Open as Web App on. If the app needs pairing, paste the private link there once.';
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
  clearTimeout(link?.timeout);
  try{link?.transport?.close()}catch{}
}
function fail(link,reason) {
  if(state.link!==link)return;
  closeLink();
  mode('lost','Offline');
  const text=reason+' · Reconnecting…';
  if(!state.snapshot)message('Waiting for your PC',text+' Check Wi-Fi and make sure Relay is running. For a new pairing, paste the current private link.',true);
  else {
    warn('Showing last known states. '+text);
    $('hint').textContent='Last known states';
  }
  if(drawer.open)updateDetails();
  if(!document.hidden)retryTimer=setTimeout(connect,Math.min(20000,1200*2**Math.min(++attempt,5)));
}
function watch(link,ms) {
  clearTimeout(link.watchdog);
  link.watchdog=setTimeout(()=>fail(link,'No reply from PC'),ms);
}
async function data(link,line) {
  if(!link.paired){
    await device.handshake(link,code,line);
    if(!link.paired || state.link!==link)return;
    watch(link,12000);
    if(link.trusted){
      code=link.trusted;
      try{
        await device.record(code);
        if(state.link!==link)return;
        $('memory').textContent='PC remembered. Open Relay on the same local network to reconnect automatically.';
        if(!link.resuming)notify('PC remembered on this device');
        history.replaceState(null,'',location.pathname+location.search);
        initial='';
      }catch{
        $('memory').textContent='Could not save this PC. Allow local storage for automatic reconnect.';
        notify('Could not save pairing');
      }
    }else if(installed){
      $('memory').textContent='Temporary link only. This device could not save a signing key.';
      notify('Temporary connection');
    }
    return;
  }
  if(line.startsWith('OPENED ')){ack(link,line);return}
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
  await seenReplies.prepare(snap,code.publicKey||code.pins[0]);
  if(state.link!==link)return;
  attempt=0;
  const previous=state.mode==='live' && link.baselined ? state.snapshot : null;
  link.baselined=!document.hidden;
  state.snapshot=seenReplies.display(snap,state.raw);
  state.raw=snap;
  mode('live','Live');
  $('pair').hidden=true;
  board.hidden=$('filters').hidden=false;
  render();
  if(previous && (!drawer.open || state.selection)){
    statusEffects.update(previous,state.snapshot,visibleAgents(),drawer.open?$('details'):board,filterButtons);
  }
}
async function connect(){
  if(!code||state.link||document.hidden)return;
  clearTimeout(retryTimer);
  const link=state.link={started:Date.now()};
  if(!state.snapshot){
    mode('busy',code.privateKey?'Syncing':'Pairing');
    if(!attempt)message('Connecting to your PC','Allow local network access if prompted.');
  } else {
    mode('lost','Syncing');
    warn('Reconnecting to your PC. Showing last known states.');
  }
  watch(link,15000);
  try{
    const transport=link.transport=new WebTransport('https://'+code.host+':4433/relay',{
      serverCertificateHashes:code.pins.map(pin=>({algorithm:'sha-256',value:device.decode(pin).buffer}))
    });
    transport.closed.then(()=>fail(link,'Link closed'),()=>fail(link,'Network error'));
    await transport.ready;
    if(state.link!==link)return;
    const stream=await transport.createBidirectionalStream();
    if(state.link!==link)return;
    await device.begin(link,code,stream.writable.getWriter());
    const reader=stream.readable.getReader(),decoder=new TextDecoder();
    let buffer='';
    while(state.link===link){
      const {done,value}=await reader.read();
      if(state.link!==link)return;
      if(done)return fail(link,'Link ended');
      buffer+=decoder.decode(value,{stream:true});
      const lines=buffer.split('\n');
      buffer=lines.pop();
      for(const line of lines){
        if(state.link!==link)return;
        await data(link,line);
      }
      if(buffer.length>2097152)throw new Error('Frame too large');
    }
  }catch{fail(link,link.paired?'Feed error':'Pairing failed')}
}
function retryNow(){if(!state.link&&code){attempt=0;connect()}}
$('retry').onclick=$('alert').onclick=retryNow;
function resume(){
  if(document.hidden){
    if(state.link)state.link.baselined=false;
    return;
  }
  if(state.link && Date.now()-Math.max(state.link.started,state.received)>12000)closeLink();
  retryNow();
  keepAwake();
}
window.addEventListener('online',resume);
window.addEventListener('pageshow',resume);
document.addEventListener('visibilitychange',resume);
$('disconnect').onclick=async()=>{
  closeLink();code=null;initial='';state.snapshot=state.raw=null;seenReplies.clear();wantWake=false;wake?.release();
  history.replaceState(null,'',location.pathname+location.search);
  if(installed){
    // Ignore a saved Home Screen launch fragment after an explicit reset.
    try{await device.record({forgotten:true})}catch{
      board.replaceChildren();
      board.hidden=$('filters').hidden=true;
      $('pair').hidden=false;
      mode('offline','Offline');
      message('Screen disconnected','Clear Relay website data or revoke devices on the PC to remove the saved pairing.');
      $('memory').textContent='Could not forget this PC. Clear Relay website data or revoke devices on the PC.';
      return;
    }
  }
  location.reload();
};
$('pairLink').onclick=()=>{
  const fragment=device.parseLink($('privateLink').value.trim());
  $('privateLink').value='';
  $('linkError').hidden=!!fragment;
  if(!fragment){$('linkError').textContent='Paste the complete private link from Relay’s display settings.';return}
  closeLink();
  initial=fragment;
  if(!installed)history.replaceState(null,'',location.pathname+location.search+'#'+initial);
  code=device.parse(initial);
  retryNow();
};
$('privateLink').onkeydown=e=>{if(e.key==='Enter')$('pairLink').click()};
// Safari may reuse an existing tab for a fragment-only navigation.
window.addEventListener('hashchange',()=>{if(location.hash.slice(1)!==initial)location.reload()});
async function start(){
  if(!window.isSecureContext||!window.WebTransport){
    $('linkEntry').hidden=true;
    message('WebTransport required','Open the QR link in Safari on iOS 26.4 or later, or a browser with compatible WebTransport support.');
    return;
  }
  const qr=device.parse(initial);
  if(installed){
    if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
    message('Connect your PC','In Safari, open the current QR link. Tap the sliders, choose Copy private link and paste it here once.');
    let saved;
    try{saved=await device.record()}catch{}
    if(code)return;
    if(saved?.privateKey){
      code=saved;
      $('memory').textContent='PC remembered. Reconnecting on your local network.';
    }else if(!saved?.forgotten)code=qr;
    if(saved || !qr){initial='';history.replaceState(null,'',location.pathname+location.search)}
  }else code=qr;
  if(initial&&!code){
    history.replaceState(null,'',location.pathname+location.search);
    message('Invalid pairing code','Scan Pair.png from the latest Relay session.');
  }
  if(code)connect();
}
start();
