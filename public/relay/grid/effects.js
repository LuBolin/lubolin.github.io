'use strict';
const statusEffects=(()=>{
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const colors=['#b6fa80','#65e5bf','#ffcc5f','#93dfff','#ff9286','#d2b5ff'];
  const events=['error','waiting','done'];
  const enabled=()=>!document.hidden && !reduced.matches && document.getElementById('effects').checked;

  function changes(before,snap,visible){
    // Compare consecutive live snapshots by identity. A layout change, a
    // missing reader or a fresh connection must never replay old outcomes.
    if(!before || snap.time<=before.time || snap.time-before.time>12000)return [];
    const old=new Map(before.agents.map(a=>[a.id,a]));
    const healthy=new Set(before.providers.filter(p=>p.ok).map(p=>p.name));
    for(const p of snap.providers)if(!p.ok)healthy.delete(p.name);
    return visible.filter(a=>{
      if(!events.includes(a.status) || !healthy.has(a.provider))return false;
      const prev=old.get(a.id);
      if(prev){
        if(a.status==='done' && prev.status==='idle' && prev.updatedAt===a.updatedAt)return false;
        return prev.status!==a.status;
      }
      // Also catch a short job first reported between two polls.
      return a.updatedAt>before.time && a.updatedAt<=snap.time;
    }).sort((a,b)=>events.indexOf(a.status)-events.indexOf(b.status));
  }

  function confetti(box){
    const canvas=document.createElement('canvas');
    canvas.className='confetti';
    canvas.setAttribute('aria-hidden','true');
    const width=box.clientWidth,height=box.clientHeight;
    if(!width || !height)return;
    const scale=Math.min(2,window.devicePixelRatio||1,900/width,560/height);
    canvas.width=Math.ceil(width*scale);
    canvas.height=Math.ceil(height*scale);
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.scale(scale,scale);
    box.append(canvas);
    // Two small upward fans of tumbling paper. Each piece follows its own
    // arc, then flutters through the lower edge of the tile.
    const rand=Math.random;
    const pieces=Array.from({length:Math.min(46,20+Math.floor(width/11))},(_,i)=>({
      side:i%2?1:-1, color:colors[i%colors.length],delay:rand()*.15,
      reach:rand()*.94-.09, power:.68+rand()*.41,
      spin:rand()*14-7, phase:rand()*6.28, size:2.6+rand()*2.8, round:i%5===0
    }));
    const start=performance.now();
    function draw(now){
      const t=(now-start)/1000;
      if(t>1.65 || !canvas.isConnected || !enabled()){canvas.remove();return}
      ctx.clearRect(0,0,width,height);
      ctx.globalAlpha=Math.min(.96,(1.65-t)*2.5);
      for(const p of pieces){
        const age=t-p.delay;
        if(age<0)continue;
        const x=width*(.5+p.side*(.42-p.reach*(1-Math.exp(-2.8*age))))+Math.sin(age*7+p.phase)*4;
        const y=height*(.97-3.38*p.power*age+3.05*age*age);
        if(y>height+6)continue;
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(p.phase+age*p.spin);
        ctx.fillStyle=p.color;
        const r=p.size;
        if(p.round){
          ctx.beginPath();ctx.arc(0,0,r*.44,0,Math.PI*2);ctx.fill();
        }else{
          ctx.scale(.2+.8*Math.abs(Math.cos(age*10+p.phase)),1);
          ctx.fillRect(-r*.4,-r*.8,r*.8,r*1.6);
        }
        ctx.restore();
      }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  function play(row,status){
    if(!enabled())return;
    const lamp=row.querySelector('.lamp');
    const glow=document.createElement('i');
    glow.className='signal '+status;
    glow.setAttribute('aria-hidden','true');
    // In a stack keep each cue on its own title, or on the overflow badge.
    const target=row.classList.contains('oneChat')?row.parentElement:row;
    target.append(glow);
    setTimeout(()=>glow.remove(),1750);
    if(lamp){
      lamp.animate?.([
        {transform:'scale(1)'},{transform:'scale(1.44) rotate(-10deg)',offset:.23},
        {transform:'scale(.95) rotate(6deg)',offset:.52},{transform:'scale(1.12)',offset:.72},
        {transform:'scale(1)'}
      ],{duration:720,easing:'ease-out'});
    }
    if(status==='done')confetti(target);
  }

  function update(before,snap,visible,root,filters){
    if(!enabled() || !before)return;
    const changed=changes(before,snap,visible);
    if(!changed.length)return;
    // Rows can move to a different position when priority changes.
    const rows=new Map(Array.from(root.querySelectorAll('[data-key]'),row=>[row.dataset.key,row]));
    const played=new Set(),signalled=new Set();
    const bounds=(root.closest('dialog')||root).getBoundingClientRect();
    for(const a of changed){
      if(!signalled.has(a.status)){
        const button=filters[a.status];
        button.animate?.([{backgroundColor:'transparent'},{backgroundColor:'color-mix(in srgb,var(--hue) 23%,transparent)',offset:.17},
          {backgroundColor:'transparent'}],{duration:1100,easing:'ease-out'});
        signalled.add(a.status);
      }
      const row=rows.get(a.id)||rows.get(JSON.stringify([a.project,a.provider]));
      if(!row || played.has(row) || played.size>=8)continue;
      const rect=row.getBoundingClientRect();
      if(rect.bottom<=bounds.top || rect.top>=bounds.bottom || rect.left>=bounds.right || rect.right<=bounds.left)continue;
      play(row,a.status);
      played.add(row);
    }
  }
  return {changes,update,play,reduced};
})();
