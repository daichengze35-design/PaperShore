import {demo,param,states,during,motion,roll,segment,ring,mark,poly,speed,TAU,G} from './engine.js';
const spec=[];
const add=(key,title,note,params,build)=>spec.push(demo(key,title,note,params,build,{units:'s',speedUnit:'m/s',axis:'位置 (m)'}));
const P=param;
const g=G;
const flat=(l,r,y=0,label='')=>segment([l,y],[r,y],label);
const falling=(p,v)=>motion(p,v,[0,-g]);
const pos=(x,u,a,t)=>x+u*t+a*t*t/2;
const T=(s,u,a)=>s<1e-10?0:Math.abs(a)<1e-10?s/u:2*s/(u+Math.sqrt(Math.max(0,u*u+2*a*s)));
const at=([x,y],[ux,uy],u)=>({p:[x,y],v:[ux*u,uy*u]});
const uniform=(p,v)=>motion(p,v,[0,0]);
const arcGuide=(r,cx=0,cy=r,a=-Math.PI/2,b=0)=>poly(Array.from({length:57},(_,i)=>[cx+r*Math.sin(a+(b-a)*i/56),cy-r*Math.cos(a+(b-a)*i/56)]));
const onLine=(p,dir,u,a)=>t=>({p:[p[0]+dir[0]*pos(0,u,a,t),p[1]+dir[1]*pos(0,u,a,t)],v:[dir[0]*(u+a*t),dir[1]*(u+a*t)]});
const elastic=(u,v,m,n,e=1)=>[(m*u+n*v-n*e*(u-v))/(m+n),(m*u+n*v+m*e*(u-v))/(m+n)];
function belt(x0,x1,u,b,mu,limit=Infinity,base=0) {
  const L=x1-x0, a=Math.sign(b-u)*g*mu, sync=Math.abs(u-b)/(g*mu), endSlip=pos(0,u,a,sync);
  const stages=[];
  if (endSlip>=L) {
    const end=T(L,u,a),dt=Math.min(end,limit);
    stages.push(during(a===0?'与传送带共速':'传送带相对滑动',motion([x0,base],[u,0],[a,0]),dt));
    return {stages,x:pos(x0,u,a,dt),v:u+a*dt,t:dt};
  }
  const t0=Math.min(sync,limit);
  stages.push(during('传送带相对滑动',motion([x0,base],[u,0],[a,0]),t0));
  if(limit<=sync || b===0) return {stages,x:pos(x0,u,a,t0),v:u+a*t0,t:t0};
  const t1=Math.min((L-endSlip)/b,limit-t0);
  stages.push(during('传送带上共速',uniform([x0+endSlip,base],[b,0]),t1));
  return {stages,x:x0+endSlip+b*t1,v:b,t:t0+t1};
}

add('2026-henan:15','共同上抛、撞顶与球壳内反弹','从离地开始。球壳和小球碰撞按一维弹性碰撞计算；壳的质量比可调，内径与小球直径之差按原题第一问的碰撞条件取 0.1 m。',[P('v','上抛初速 (m/s)',10.97,11.9,.01,11),P('m','球壳 / 小球质量',1,8,.05,4)],({v,m})=>{
  const gap=.1,h=6,t0=(v-Math.sqrt(Math.max(0,v*v-2*g*h)))/g,V=v-g*t0;
  const stages=[during('球壳和小球一起上抛',t=>{const s=falling([0,0],[0,v])(t);return {...s,extra:[[0,s.p[1]]]};},t0)];
  let shell=h, ball=h, U=-V,W=V;
  for(let i=0;i<12;i++){
    const rel=W-U, boundary=rel>0?gap:0;
    const dt=(boundary-(ball-shell))/rel;
    const ground=(U+Math.sqrt(U*U+2*g*shell))/g;
    const hit=Math.min(dt,ground);
    if(!(hit>0&&Number.isFinite(hit)))break;
    const B=ball,S=shell,U0=U,W0=W;
    stages.push(during(i?'壳内往返':'球壳撞顶后小球继续向上',t=>{const s=falling([0,B],[0,W0])(t);return {...s,extra:[[0,pos(S,U0,-g,t)]]};},hit));
    shell=pos(shell,U,-g,hit);ball=pos(ball,W,-g,hit);
    U-=g*hit;W-=g*hit;
    if(ground<=dt)break;
    [W,U]=elastic(W,U,1,m);
  }
  return {paths:[states(stages,shell<1e-6?'球壳首次碰地':'达到演示碰撞次数')],guides:[flat(-.65,.65,6.25,'天花板'),flat(-.65,.65,0,'地面')]};
});

add('2026-hubei:15','两斜面与首次、再次弹性碰撞','左右坡均为 30°，乙放在长度 2h 的水平段中间。在同一光滑轨道的弧长坐标中判断两物块相撞；止于第二次碰撞或演示时限。',[P('h','起点高 h (m)',.5,2,.01,1),P('k','乙 / 甲质量',.2,4,.02,.75)],({h,k})=>{
  const c=Math.sqrt(3)/2, route=s=>s<0?[c*s,-s/2]:s>2*h?[2*h+c*(s-2*h),(s-2*h)/2]:[s,0];
  // Piecewise ballistic motion in arc length; next collision is localized by bisection.
  let ss=[-2*h,h], vv=[0,0], n=0,t=0;
  const samples=[[],[]];
  const push=(i,stage)=>samples[i].push({t,p:route(ss[i]),v:[vv[i],0],name:stage});
  for(let i=0;i<2;i++)push(i,'释放');
  while(t<10 && n<2){
    const a=ss.map((s,i)=>s<0||Math.abs(s)<1e-9&&vv[i]<0?g/2:s>2*h||Math.abs(s-2*h)<1e-9&&vv[i]>0?-g/2:0);
    let dt=.003;
    for(let i=0;i<2;i++)for(const b of [0,2*h]){
      if((ss[i]-b)*(pos(ss[i],vv[i],a[i],dt)-b)<0){let l=0,r=dt;for(let j=0;j<25;j++){const m=(l+r)/2;if((ss[i]-b)*(pos(ss[i],vv[i],a[i],m)-b)>0)l=m;else r=m;}dt=r;}
    }
    const q=d=>pos(ss[1],vv[1],a[1],d)-pos(ss[0],vv[0],a[0],d);
    const collision=q(dt)<0;
    if(collision){let l=0,r=dt;for(let j=0;j<25;j++){const m=(l+r)/2;if(q(m)>0)l=m;else r=m;}dt=r;}
    ss=ss.map((s,i)=>pos(s,vv[i],a[i],dt));vv=vv.map((v,i)=>v+a[i]*dt);t+=dt;
    if(collision){ss[1]=ss[0]+1e-9;vv=elastic(vv[0],vv[1],1,k);n++;}
    for(let i=0;i<2;i++)push(i,collision?`第 ${n} 次弹性碰撞`:ss[i]<0?'左斜面':ss[i]>2*h?'右斜面':'水平段');
  }
  return {paths:samples.map(s=>({samples:s,reason:n===2?'发生第二次碰撞':'达到演示时限'})),guides:[poly([route(-2.15*h),route(0),route(2*h),route(4.15*h)],'光滑轨道')]};
});

add('2025-tianjin:11','过圆弧、粘碰与粗糙面制动','半径基准 0.45 m，C 点前光滑。调整质量比和摩擦因数，观察组合体速度和在 CD 的停止位置。',[P('r','圆弧半径 (m)',.25,.8,.01,.45),P('m','物块 / 小车质量',.5,3,.01,1.5),P('mu','CD 动摩擦因数',.15,.65,.01,.36)],({r,m,mu})=>{
  const drop=roll([0,r],r,-Math.PI/2,0,0), v=Math.sqrt(2*g*r), C=.6, w=v/(1+m);
  const first=drop.stage('圆弧下滑'), sample=first.fn;
  first.fn=t=>({...sample(t),extra:[[C,0]]});
  const approach=uniform([0,0],[v,0]);
  return {paths:[states([first,during('B → C',t=>({...approach(t),extra:[[C,0]]}),C/v),during('粘在一起后制动',motion([C,0],[w,0],[-mu*g,0]),w/(mu*g))],'组合体停止')],guides:[arcGuide(r),flat(0,C,0,'光滑桌面'),flat(C,C+1.5,0,'粗糙 CD'),mark([C,0],'C')]};
});

add('2025-zhejiang-6:17','沿斜面下滑并与传送带共速','演示 (1)–(3) 的 P→B→C：斜面 30°、L=1.6 m，传送带示意长度为 4 m。动画止于可动圆弧入口。',[P('u','带速 (m/s)',3,6,.02,5),P('mu','动摩擦因数',.1,.55,.01,.25)],({u,mu})=>{
  const L=1.6,c=Math.sqrt(3)/2,v=Math.sqrt(g*L), start=[-c*L,L/2],t=v/(g/2), f=belt(0,4,v,u,mu);
  return {paths:[states([during('光滑斜面 P → B',onLine(start,[c,-.5],0,g/2),t),...f.stages],'到达 C · 圆弧入口')],guides:[segment(start,[0,0],'P'),flat(0,4,0,'BC'),mark([0,0],'B'),mark([4,0],'C')]};
});

add('2025-guangxi:12','斜传送带、平抛与传感器碰撞','散货由静止放入 30° 传送带；撞传感器时仅失去水平速度。传感器和货箱用示意尺寸。',[P('u','斜带速率 (m/s)',1.4,3,.01,2),P('mu','动摩擦因数',.7,1.2,.01,Math.sqrt(3)/2)],({u,mu})=>{
  const c=Math.sqrt(3)/2, l=3, top=[c*l,l/2], acc=g*(mu*c-.5), sync=u/acc, s=u*sync/2, t1=s<l?sync:T(l,0,acc), out=acc*t1, end=Math.max(0,l-s)/out;
  const dx=.55, fly=dx/out, y0=top[1]-g*fly*fly/2, fall=(Math.sqrt((g*fly)**2+2*g*y0)-g*fly)/g;
  return {paths:[states([during('斜带上滑动',onLine([0,0],[c,.5],0,acc),t1),during('与斜带共速',onLine([c*s,.5*s],[c,.5],out,0),end),during('B 点水平抛出',falling(top,[out,0]),fly),during('受撞击后竖直下落',falling([top[0]+dx,y0],[0,-g*fly]),fall)],'落入货箱')],guides:[segment([0,0],top,'斜带 AB'),mark(top,'B'),segment([top[0]+dx,y0-.18],[top[0]+dx,y0+.18],'传感器'),flat(top[0]+dx-.35,top[0]+dx+.35,0,'货箱')]};
});

add('2025-chongqing:12','传送带加速、两物块弹碰与制动','B 的碰前速率为 A 的一半。碰撞点到 O 的距离示意；粗糙段按题设使用和传送带相同的摩擦因数。',[P('mu','动摩擦因数',.15,.65,.01,.3),P('m','B / A 质量比',.3,2.6,.01,.6)],({mu,m})=>{
  const d=1,a=g*mu,t1=T(d,0,a), u=a*t1,w=u/2,C=d+.6,O=C+.45, hit=.6/u;
  const [vA,vB]=elastic(u,w,1,m);
  const calc=(v)=>{const dt=(O-C)/v;return [during('光滑区滑动',uniform([C,0],[v,0]),dt),during('粗糙地面制动',motion([O,0],[v,0],[-a,0]),v/a)];};
  const B=states([during('碰前的 B',uniform([C-w*(t1+hit),0],[w,0]),t1+hit),...calc(vB)],'B 停止');
  const A=states([during('传送带上加速',motion([0,0],[0,0],[a,0]),t1),during('进入光滑面、追上 B',uniform([d,0],[u,0]),hit),...calc(vA)],'A 停止');
  return {paths:[A,B],guides:[flat(0,d,0,'MN 传送带'),flat(d,O,0,'NO 光滑面'),flat(O,O+Math.max(vA*vA,vB*vB)/(2*a)+.3,0,'粗糙面'),mark([C,0],'碰撞'),mark([O,0],'O')]};
});

add('2024-hunan:15','圆环内的多次对心碰撞','两球始终在固定光滑圆环内。每次碰撞改变量由动量守恒和恢复系数决定，调到 1 即完全弹性。',[P('m','A / B 质量比',1.05,5,.01,3),P('e','恢复系数',.25,1,.01,1),P('v','A 的初速度 (m/s)',.6,2,.01,1)],({m,e,v})=>{
  const sa=[],sb=[], point=s=>[Math.cos(s),Math.sin(s)], V=(s,u)=>[-u*Math.sin(s),u*Math.cos(s)];
  let a=-.65,b=0,u=v,w=0,finished=true;
  for(let n=0;n<=5;n++){
    const gap=n===0?.65:TAU;
    const required=gap/Math.abs(u-w),dt=Math.min(24,required);
    const step=(start,z)=>t=>({p:point(start+z*t),v:V(start+z*t,z)});
    sa.push(during(`第 ${n+1} 次碰撞前`,step(a,u),dt)); sb.push(during(`第 ${n+1} 次碰撞前`,step(b,w),dt));
    if(dt<required){finished=false;break;}
    a=(a+u*dt)%TAU;b=(b+w*dt)%TAU;[u,w]=elastic(u,w,m,1,e);
  }
  return {paths:[states(sa,finished?'达到演示碰撞次数':'相对速度过低，停止演示'),states(sb,finished?'达到演示碰撞次数':'相对速度过低，停止演示')],guides:[ring(0,0,1,'圆环 R=1 m')]};
});

add('2024-liaoning:12','压缩弹簧释放，A 平抛、B 滑停','两块等质量，压缩阶段受大小相同的动摩擦。模型保留初始对称位置；参数变化后，比较两个物体的运动和落点。',[P('k','劲度 / 单块质量 (s⁻²)',150,500,1,240),P('mu','动摩擦因数',.1,.35,.01,.2)],({k,mu})=>{
  const delta=.1,w=Math.sqrt(2*k),A=delta/2-mu*g/(2*k),qE=mu*g/(2*k), t0=Math.acos(-qE/A)/w, u=A*w*Math.sin(w*t0), h=.8;
  const tFall=Math.sqrt(2*h/g),tB=u/(mu*g);
  const p=(s,t)=>({p:[s*(qE+A*Math.cos(w*t)),h],v:[-s*A*w*Math.sin(w*t),0]});
  const setup=(n)=>during('弹簧恢复原长',t=>{const s=p(n,t);s.p[0]+=n*(-.12);return s;},t0);
  // A at the left edge when the spring regains its natural length; motion directions are mirrored.
  return {paths:[states([setup(1),during('A 离桌平抛',falling([-.12,h],[-u,0]),tFall)],'A 落地'),states([setup(-1),during('B 在桌面减速',motion([.12,h],[u,0],[-mu*g,0]),tB)],'B 停止')],guides:[flat(-.12,1.3,h,'桌面'),flat(-1.6,1.4,0,'地面')]};
});

add('2023-zhejiang-6:21','粘碰后，组合体和第三滑块拉压弹簧','对应 (3)。动画从 a、b 碰撞起算；a、b 粘在一起，c 质量为 2m。圆弧前段只用于确定输入速度，不在图中展开。',[P('v','a 碰前速度 (m/s)',3.8,11,.01,10),P('k','弹簧劲度 (N/m)',45,180,1,100)],({v,k})=>{
  const a=.48,b=.24, w=Math.sqrt(k*(1/a+1/b)), L=.3, u=v/4, com=a*u/(a+b), amp=u/w, dt=TAU/w*1.15;
  const center=t=>com*t, comp=t=>amp*Math.sin(w*t), drift=t=>u*Math.cos(w*t);
  return {paths:[states([during('碰后弹簧压缩和伸长',t=>({p:[center(t)+b/(a+b)*comp(t),0],v:[com+b/(a+b)*drift(t),0],extra:[[center(t)+L-a/(a+b)*comp(t),0]]}),dt)],'完成一次振动')],guides:[flat(0,com*dt+L+.15,0,'FG 水平轨道')]};
});

add('2020-standard-3:12','传送带共速、突然停带和再滑动','有「不停车」到中途瞬时停带两种情形；停带时刻设为 4 s 即不在本次通过中停车（题设基准速率下）。',[P('u','带速 (m/s)',2.6,7,.02,6),P('t','带速变零时刻 (s)',.2,4,.01,1)],({u,t})=>{
  const L=11.5, before=belt(0,L,5,u,.10,t), next=before.x<L-1e-7?belt(before.x,L,before.v,0,.10):null;
  return {paths:[states([...before.stages,...next?.stages||[]],!next||next.x>=L-1e-7?'箱子到达右台':'箱子在带上停止')],guides:[flat(-1.4,0,0,'左平台'),flat(0,L,0,'传送带'),flat(L,L+1.4,0,'右平台'),mark(before.x<L?[before.x,0]:[L,0],before.x<L?'停带':'终点')]};
});

add('2020-hainan:17','圆弧滑落、弹性碰撞与传送带共速','a 从 P 滑到 Q 与 b 正碰，b 进入传送带，a 在其反向时沿圆弧回升。两物块质量比可调。',[P('m','b / a 质量比',1.1,4,.01,3),P('b','传送带速率 (m/s)',.45,3,.01,1)],({m,b})=>{
  const R=.8, drop=roll([0,R],R,-Math.PI/2,0,0),t=drop.last.t,u=Math.sqrt(2*g*R);
  const [A,B]=elastic(u,0,1,m), up=roll([0,R],R,0,-Math.PI/2,-A), f=belt(0,1.25,B,b,.2);
  return {paths:[states([drop.stage('a 从 P 到 Q'),up.stage('a 碰后沿圆弧回升')],'a 到达最高点'),states([during('b 等待碰撞',uniform([0,0],[0,0]),t),...f.stages],'b 通过传送带')],guides:[arcGuide(R),flat(0,1.25,0,'传送带'),mark([0,0],'Q')]};
});

add('2019-standard-3:12','弹簧释放后，A 反弹并追上 B','墙面反射、两物块碰撞均为完全弹性；地面摩擦总与瞬时速度反向。初始瞬间总动量为零。',[P('e','弹簧释放总能量 (J)',7,11,.05,10),P('mu','动摩擦因数',.2,.42,.01,.2)],({e,mu})=>{
  const u=Math.sqrt(1.6*e),wall=1,drag=mu*g;
  let A={x:0,v:u},B={x:0,v:-u/4};
  const sa=[],sb=[];
  const acc=v=>-Math.sign(v)*drag;
  const breakAt=v=>v?Math.abs(v)/drag:Infinity;
  for(let n=0;n<16&&(A.v||B.v);n++){
    let dt=Math.min(breakAt(A.v),breakAt(B.v)),event='某物块停止';
    if(A.v>0&&A.x<wall&&pos(A.x,A.v,acc(A.v),dt)>=wall){dt=T(wall-A.x,A.v,-drag);event='A 碰墙';}
    const relative=t=>pos(A.x,A.v,acc(A.v),t)-pos(B.x,B.v,acc(B.v),t);
    if(relative(dt)<0){let l=0,r=dt;for(let j=0;j<28;j++){const m=(l+r)/2;if(relative(m)>0)l=m;else r=m;}dt=r;event='两块弹性碰撞';}
    for(const [o,st] of [[A,sa],[B,sb]]) {
      const a=acc(o.v); st.push(during(n?'墙面、滑块与摩擦作用':'弹簧释放后滑动',motion([o.x,0],[o.v,0],[a,0]),dt));
      o.x=pos(o.x,o.v,a,dt);o.v+=a*dt;if(Math.abs(o.v)<1e-7)o.v=0;
    }
    if(event==='A 碰墙')A.v*=-1;
    if(event==='两块弹性碰撞'){A.x=B.x+1e-8;[A.v,B.v]=elastic(A.v,B.v,1,4);}
  }
  return {paths:[states(sa,'A 停止'),states(sb,'B 停止')],guides:[flat(-2,wall),segment([wall,0],[wall,.5],'墙壁')]};
});

add('2014-anhui:24','凹槽与物块之间的往复碰撞','光滑地面上总动量守恒，槽内相对滑动耗散能量。用红色标记物块，方点标记随槽平移的左右槽壁。',[P('v','槽初始速度 (m/s)',3.4,8,.01,6),P('mu','动摩擦因数',.25,.7,.01,.5)],({v,mu})=>{
  let gap=0,rel=-v,now=0;
  const L=1,A=2*mu*g,st=[];
  for(let i=0;i<12&&Math.abs(rel)>1e-7;i++){
    const s=Math.sign(rel), wall=s*L, dist=(wall-gap)*s, u=Math.abs(rel), can=u*u>2*A*dist;
    const dt=can?T(dist,u,-A):u/A;
    const gap0=gap,R=rel,t0=now;
    st.push(during(i?'反弹后相对滑动':'初始相对滑动',t=>{const d=gap0+R*t-s*A*t*t/2,C=v*(t0+t)/2;return {p:[C+d/2,0],v:[(v+R-s*A*t)/2,0],extra:[[C-d/2-L,0],[C-d/2+L,0]]};},dt));
    gap+=rel*dt-s*A*dt*dt/2;now+=dt;rel=can?-(rel-s*A*dt):0;
  }
  return {paths:[states(st,'槽与物块共速')],guides:[flat(-1.2,Math.max(2,v*now/2+1.2),0,'水平地面')]};
});

add('2013-standard-2:18','先压缩弹簧，再与第三物块粘碰','原题三块等质量。B 在 A、B 共速时与 C 粘碰；改变入射速率或劲度，不改变该触发条件。',[P('v','A 初速 (m/s)',1,4,.01,2),P('k','劲度 / 单块质量 (s⁻²)',12,65,.1,25)],({v,k})=>{
  const L=.65,w=Math.sqrt(2*k), t1=Math.PI/(2*w), peak=v/w, X=v*t1/2, d0=L+X-peak/2;
  const w2=Math.sqrt(1.5*k), relative=v/4, COM=v/3;
  const d=t=>peak*Math.cos(w2*t)+relative/w2*Math.sin(w2*t), td=(Math.PI/2+Math.atan(relative/(w2*peak)))/w2;
  const stages=[during('A 与 B 压缩弹簧',t=>{const s=v*Math.sin(w*t)/w,C=v*t/2;return {p:[C+s/2,0],v:[v/2+v*Math.cos(w*t)/2,0],extra:[[L+C-s/2,0],[d0,0]]};},t1),during('B、C 粘合后弹簧改变形变量',t=>{const C=X+peak/2-2*peak/3+COM*t;return {p:[C+2*d(t)/3,0],v:[COM+2*(-peak*w2*Math.sin(w2*t)+relative*Math.cos(w2*t))/3,0],extra:[[C+L-d(t)/3,0]]};},td)];
  return {paths:[states(stages,'A 与弹簧分离')],guides:[flat(0,L+X+v*td,0,'光滑轨道')]};
});

add('2013-chongqing:9','子母球：自由落体、碰地反弹和两球碰撞','球均看作质点，所有碰撞完全弹性。调节两球质量比和初高度比，比较上球是否弹到原高度以上。',[P('p','初高度比 p',1.2,6,.02,2),P('m','下球 / 上球质量',1.1,6,.02,3)],({p,m})=>{
  const H=1,T0=Math.sqrt(2*H/g),v=g*T0,T1=(p-1)*H/(2*v), t=Math.min(T1,v/g), ya=(p-1)*H-v*t-g*t*t/2,yb=v*t-g*t*t/2;
  const [u,w]=elastic(-v-g*t,v-g*t,1,m);
  const first=(h)=>during('两球自由下落',falling([0,h],[0,0]),T0),sa=[first(p*H),during('下球反弹、上球下行',falling([0,(p-1)*H],[0,-v]),t)],sb=[first(H),during('下球反弹',falling([0,0],[0,v]),t)];
  if(T1<=v/g){sa.push(during('两球弹性碰撞后',falling([0,ya],[0,u]),Math.max(.01,(u+Math.sqrt(u*u+2*g*ya))/g)));sb.push(during('两球弹性碰撞后',falling([0,yb],[0,w]),Math.max(.01,(w+Math.sqrt(w*w+2*g*yb))/g)));}
  return {paths:[states(sa,T1>v/g?'下球首次升至最高点前未相撞':'上球落地'),states(sb,'下球阶段结束')],guides:[flat(-.35,.35,0,'地面'),mark([0,p*H],'A 起点')]};
});

add('2013-anhui:24','斜面上的重力分量与弹簧振动','保持斜面体静止的前提下，只演示滑块沿光滑斜面振动。初始弹簧比自然长度缩短 l/4。',[P('k','劲度 / 质量 (s⁻²)',12,42,.1,20),P('a','倾角（°）',22,58,1,37)],({k,a})=>{
  const L=1, w=Math.sqrt(k),t=TAU/w, dir=speed(1,-a),xt=L+g*(-dir[1])/k,q=.75-xt;
  const state=s=>at([dir[0]*s,dir[1]*s],dir,0);
  return {paths:[states([during('绕重力—弹力平衡位置往复',t=>{const s=state(xt+q*Math.cos(w*t));return {...s,v:dir.map(u=>u*(-q*w*Math.sin(w*t)))};},2*t)],'完成两次振动')],guides:[segment([0,0],state(2.5).p,'光滑斜面'),mark(state(L).p,'原长'),mark(state(xt).p,'平衡位置')]};
});

add('2011-jiangsu:16','连接体加速、落地解约束与平抛','30° 直管长度取 1 m，示意设定悬物下落距离。悬物落地后细绳松弛，小球继续减速上滑；能到管口才转为水平抛出。',[P('m','悬物 / 小球质量',.7,6,.02,4),P('d','悬物下落距离 (m)',.25,.5,.01,.45)],({m,d})=>{
  const L=1, dir=[Math.sqrt(3)/2,.5],top=[dir[0]*L,.5],a=g*(m-.5)/(1+m),u=Math.sqrt(2*a*d),t=u/a;
  const runner=onLine([0,0],dir,0,a), phases=[during('悬物下落，管内小球加速',t=>({...runner(t),extra:[[top[0],d-a*t*t/2]]}),t)];
  const able=u*u>=g*(L-d), dt=able?T(L-d,u,-g/2):2*u/g;
  phases.push(during('悬物落地，小球单独上滑',onLine([dir[0]*d,dir[1]*d],dir,u,-g/2),dt));
  if(able)phases.push(during('经过管口转向后平抛',falling(top,[Math.max(0,u-g*dt/2),0]),Math.sqrt(1/g)));
  return {paths:[states(phases,able?'小球落地':'小球未到达管口即回转')],guides:[segment([0,0],top,'直管'),segment(top,[top[0],0],'悬物'),flat(-.25,2.4,0,'地面')]};
});

export const mechanicsDemos=spec;
