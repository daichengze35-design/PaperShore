// 2-D motion for the reader. Magnetic angular velocity w = -q Bz / m.
export const TAU = 2 * Math.PI;
export const G = 10;
export const plus = (a,b) => a.map((x,i)=>x+b[i]);
export const scale = (a,t) => a.map(x=>x*t);
export const unit = a => scale(a,1/Math.hypot(...a));
export const speed = (u, deg) => [u*Math.cos(deg*Math.PI/180),u*Math.sin(deg*Math.PI/180)];
const digits = x => Math.abs(x)<.00005 ? '0' : Number(x.toPrecision(4)).toString();
const lanes = ['a','b','c'];
export const param = (id,label,min,max,step,initial) => ({id,label,min,max,step,initial});
export const field = (name,w=0,ax=0,ay=0) => ({name,w,ax,ay});
export const space = field('无场');
export const zero = [0,0];
export const world = ({p=zero,v=zero,zone=()=>space, edges=[], events=[], horizon=12}) => {
  // A crossing is the first zero of the signed boundary function. Fields are
  // integrated analytically between events, including simultaneous E and B.
  const samples = [{t:0,p,v,name:zone(p,0).name}];
  let t=0, reason='到达演示时限', crossing=null, cooldown=0;
  for (let n=0; t < horizon-1e-9 && n<6500; n++) {
    const probe=plus(p,scale(v,1e-7));
    const f=zone(probe,t+1e-8);
    const step=Math.min(.017, .025/Math.max(.05,Math.hypot(...v)), .06/Math.max(.01,Math.abs(f.w)), horizon-t);
    const move=dt=>advance(p,v,f,dt);
    const next=move(step);
    let dt=step, hit=null;
    for (const e of [...edges,...events]) {
      if (e === crossing && t < cooldown) continue;
      const before=e.at(p,t), after=e.at(next.p,t+step);
      if (Math.abs(before)<1e-10 || before*after>0) continue;
      let a=0,b=step;
      for(let i=0;i<23;i++) {
        const m=(a+b)/2;
        if (Math.sign(e.at(move(m).p,t+m))===Math.sign(before)) a=m; else b=m;
      }
      const at=move(b);
      if (b<=dt && (!e.when || e.when(at.p,at.v,t+b,before))) { dt=b; hit=e; }
    }
    if (hit) {
      const at=move(dt); t+=dt;
      p=at.p; v=at.v;
      samples.push({t,p,v,name:f.name});
      if (hit.stop) { reason=typeof hit.stop==='function'?hit.stop(p,v,t):hit.stop; break; }
      if (hit.bounce) v=hit.bounce(p,v,t);
      // Move a tiny distance onto the outgoing side before the next field lookup.
      const tiny=1e-7; p=plus(p,scale(v,tiny)); t+=tiny;
      crossing=hit; cooldown=t+1e-8;
    } else {
      ({p,v}=next); t+=dt; samples.push({t,p,v,name:f.name});
    }
  }
  return {samples,reason};
};
export function advance(p,v,{w,ax,ay},t) {
  if (!w) return {p:[p[0]+v[0]*t+ax*t*t/2,p[1]+v[1]*t+ay*t*t/2],v:[v[0]+ax*t,v[1]+ay*t]};
  const X=-ay/w,Y=ax/w, u=v[0]-X,j=v[1]-Y;
  const s=Math.sin(w*t), c=Math.cos(w*t), d=2*Math.sin(w*t/2)**2;
  return {p:[p[0]+X*t+(u*s-j*d)/w,p[1]+Y*t+(u*d+j*s)/w],v:[X+c*u-s*j,Y+s*u+c*j]};
}
export const x = (k,stop,when) => ({at:p=>p[0]-k,stop,when});
export const y = (k,stop,when) => ({at:p=>p[1]-k,stop,when});
export const time = k => ({at:(_,t)=>t-k});
export const disk = (cx,cy,r,stop,when) => ({at:p=>Math.hypot(p[0]-cx,p[1]-cy)-r,stop,when});
export const linear = (a,b,c,stop,when) => ({at:p=>a*p[0]+b*p[1]-c,stop,when});
export const rect = (a,b,c,d,name) => ({shape:'rect',a,b,c,d,name});
export const ring = (a,b,r,name) => ({shape:'ring',a,b,r,name});
export const segment = (a,b,name='') => ({shape:'line',a,b,name});
export const poly = (ps,name='') => ({shape:'poly',ps,name});
export const mark = (p,name) => ({shape:'mark',p,name});
export const fromLeft = (_p,_v,_t,before) => before<0;
export const fromRight = (_p,_v,_t,before) => before>0;
export const during = (name,fn,dt) => ({name,fn,dt});
export const states = (stages,reason='演示结束') => {
  const samples=[];
  let start=0;
  for(const {name,fn,dt} of stages) {
    if (!(dt>1e-9)) continue;
    const N=Math.max(2,Math.min(140,Math.ceil(dt*100)));
    for(let i=0;i<=N;i++) samples.push({...fn(dt*i/N), t:start+dt*i/N, name});
    start+=dt;
  }
  return {samples,reason};
};
export const motion = (p,v,a) => t => advance(p,v,field('',0,...a),t);
export const onCircle = (center,r,angle,dir,velocity,gravity=0) => {
  // Arc coordinate is measured from bottom, increasing towards the right.
  const get = u => Math.sqrt(Math.max(0,velocity**2-2*gravity*r*(Math.cos(angle)-Math.cos(angle+dir*u))));
  return {get, pos:u=>[center[0]+r*Math.sin(angle+dir*u),center[1]-r*Math.cos(angle+dir*u)], vel(u){return speed(get(u),dir>0?(angle+u)*180/Math.PI:180+(angle-u)*180/Math.PI);}};
};
export function roll(center,r,a,b,v,g=G,needsContact=false) {
  // Time integral of R / v(theta); midpoint samples avoid the square-root singularity at release/rest.
  const dir=Math.sign(b-a), span=Math.abs(b-a), orbit=onCircle(center,r,a,dir,v,g);
  const samples=[{t:0,p:orbit.pos(0),v:orbit.vel(0),u:0}];
  let t=0,end='到达轨道端点';
  const limit=(u)=>v*v-2*g*r*(Math.cos(a)-Math.cos(a+dir*u));
  const contact=(u)=>limit(u)/r+g*Math.cos(a+dir*u);
  for(let i=1;i<=360;i++) {
    let lo=(i-1)*span/360, hi=i*span/360;
    const failed=u=>limit(u)<0 || (needsContact&&contact(u)<0);
    if(failed(hi)) {
      end=needsContact&&contact(hi)<0 ? '失去接触' : '到达回转点';
      for(let j=0,l=lo,h=hi;j<30;j++){const m=(l+h)/2;if(failed(m)){h=m;hi=l;}else {l=m;hi=m;}}
    }
    if (hi>lo) {
      const distance=hi-lo;
      // Quadratic change of variable at a zero-speed endpoint.
      const n=4;
      for(let j=0;j<n;j++) {
        const ratio=(j+.5)/n;
        const startZero=orbit.get(lo)<1e-5, endZero=orbit.get(hi)<1e-5;
        const z=startZero?ratio**2:endZero?1-(1-ratio)**2:ratio;
        const slope=startZero?2*ratio:endZero?2*(1-ratio):1;
        t+=r*distance*slope/n/Math.max(1e-7,orbit.get(lo+distance*z));
      }
      samples.push({t,p:orbit.pos(hi),v:orbit.vel(hi),u:hi});
    }
    if(end!=='到达轨道端点')break;
  }
  const last=samples.at(-1);
  return {last,stage:(name)=>during(name,s=>interpolate(samples,s),last.t),end};
}
export function interpolate(points,t) {
  let l=0,h=points.length-1;
  while(h-l>1){const i=(l+h)>>1;if(points[i].t<=t)l=i;else h=i;}
  const a=points[l],b=points[h];
  const f=Math.min(1,Math.max(0,(t-a.t)/Math.max(1e-12,b.t-a.t)));
  return {p:plus(a.p,scale(plus(b.p,scale(a.p,-1)),f)),v:plus(a.v,scale(plus(b.v,scale(a.v,-1)),f)),name:f===1?b.name:a.name,extra:a.extra?.map((q,i)=>plus(q,scale(plus(b.extra?.[i]||q,scale(q,-1)),f)))};
}

// One API for the existing accessible slider/player. Motion is computed only when the details expands.
export function demo(id,subject,note,params,build,{units='归一化',speedUnit=units,axis='位置 (x, y)'}={}) {
  const key=`physics-exam-${id.replace(':','::')}`;
  const labels=['运动阶段',`时间（${units}）`,axis,`速率（${speedUnit}）`];
  function model(args) {
    const {paths, guides=[]}=build(args);
    const end=Math.max(...paths.map(({samples})=>samples.at(-1).t));
    const points=paths.flatMap(({samples})=>samples.flatMap(s=>[s.p,...s.extra||[]]));
    for(const d of guides) {
      if(d.shape==='rect') points.push([d.a,d.b],[d.c,d.d]);
      if(d.shape==='ring') points.push([d.a-d.r,d.b-d.r],[d.a+d.r,d.b+d.r]);
      if(d.shape==='line') points.push(d.a,d.b);
      if(d.shape==='poly') points.push(...d.ps);
      if(d.shape==='mark') points.push(d.p);
    }
    const bounds=points.reduce(([l,b,r,t],[x,y])=>[Math.min(l,x),Math.min(b,y),Math.max(r,x),Math.max(t,y)],[Infinity,Infinity,-Infinity,-Infinity]);
    const [l,b,r,t]=bounds;
    const k=Math.min(472/Math.max(.1,r-l),211/Math.max(.1,t-b));
    const map=([x,y])=>[280+(x-(r+l)/2)*k,135-(y-(t+b)/2)*k];
    return {paths,guides,end,map,k};
  }
  const text=(p,s)=>`<text x="${Math.max(55, Math.min(505, p[0]))}" y="${p[1]-7}" text-anchor="middle">${geometryLabel(s)}</text>`;
  const inkPath=ps=>ps.map(p=>p.map(x=>x.toFixed(2)).join(' ')).join(' L ');
  const geometryLabel=(text)=>String(text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  function scene({paths,guides,map,k}) {
    const guidesInk=guides.map(g=>{
      if(g.shape==='rect') { const [x,y]=map([g.a,g.d]); return `<rect class="pm-field" x="${x}" y="${y}" width="${(g.c-g.a)*k}" height="${(g.d-g.b)*k}"/>`+text(map([(g.a+g.c)/2,g.d]),g.name); }
      if(g.shape==='ring') { const [x,y]=map([g.a,g.b]); return `<circle class="pm-guide" cx="${x}" cy="${y}" r="${g.r*k}"/>`+text(map([g.a,g.b+g.r]),g.name); }
      if(g.shape==='mark') {const [x,y]=map(g.p);return `<circle class="pm-anchor" cx="${x}" cy="${y}" r="3"/>`+text([x,y],g.name); }
      const ps=(g.shape==='line'?[g.a,g.b]:g.ps).map(map); return `<path class="pm-guide" d="M ${inkPath(ps)}"/>`+(g.name?text(ps[0],g.name):'');
    }).join('');
    return guidesInk+paths.map(({samples},i)=>{
      const groups=[];
      for(const s of samples){if(groups.at(-1)?.name!==s.name)groups.push({name:s.name,points:groups.length?[groups.at(-1).points.at(-1)]:[]});groups.at(-1).points.push(s.p);}
      return groups.map(({name,points},j)=>{
        const stride=Math.ceil(points.length/180);
        return `<path class="pm-path pm-${lanes[i]}" d="M ${inkPath(points.filter((_,n)=>n%stride===0 || n===points.length-1).map(map))}"><title>${geometryLabel(name)}</title></path>`;
      }).join('');
    }).join('');
  }
  function frame({paths,end,map},progress) {
    const t=progress*end;
    const current=paths.map(({samples},i)=>({name:`物体 ${i+1}`, ...interpolate(samples,t),done:t>=samples.at(-1).t-1e-7}));
    const dot=(p,i,name)=>{
      const [x,y]=map(p), title=`<title>${name}：(${p.map(digits).join('，')})</title>`;
      if(i===0)return `<circle class="pm-tracer pm-a" cx="${x}" cy="${y}" r="6">${title}</circle>`;
      if(i===2)return `<path class="pm-tracer pm-c" d="M ${x} ${y-6} L ${x+6} ${y} L ${x} ${y+6} L ${x-6} ${y} Z">${title}</path>`;
      return `<rect class="pm-tracer pm-b" x="${x-5}" y="${y-5}" width="10" height="10" rx="1">${title}</rect>`;
    };
    const ink=current.map((s,i)=>dot(s.p,i,`物体 ${i+1}`)+(s.extra||[]).map((p,j)=>dot(p,j+1,`示意标记 ${j+1}`)).join('')).join('');
    const joined=fn=>current.map((s,i)=>`${current.length>1?`${i+1}：`:''}${fn(s,i)}`).join('；');
    return {ink,cells:[joined((s,i)=>s.done?paths[i].reason:s.name),digits(t),joined(s=>`(${s.p.map(digits).join('，')})`),joined(s=>digits(Math.hypot(...s.v)))]};
  }
  return {id:key,subject,note,params,model,scene,frame,labels,height:270};
}
