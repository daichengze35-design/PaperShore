import {demo,param,field,space,world,x,y,disk,linear,time,rect,ring,segment,poly,mark,fromLeft,fromRight,advance,states,during,speed,TAU} from './engine.js';
const vm=(initial=1,min=.55,max=1.8)=>param('v','入射速率 v',min,max,.01,initial);
const bm=(initial=1,min=.35,max=2.5)=>param('b','磁场强度倍率',min,max,.01,initial);
const em=(initial=1,min=.25,max=2.5)=>param('e','电场强度倍率',min,max,.01,initial);
const angle=(initial,min,max)=>param('a','入射角（°）',min,max,1,initial);
const voltage=(initial=1,min=.3,max=2.5)=>param('u','加速电压倍率',min,max,.01,initial);
const H=(w,name='磁场')=>field(name,w);
const E=(ax,ay,name='电场')=>field(name,0,ax,ay);
const C=(w,ax,ay)=>field('电场与磁场叠加',w,ax,ay);
const vertical=(k,b=-4,t=4,name='')=>segment([k,b],[k,t],name);
const horizontal=(k,a=-4,b=4,name='')=>segment([a,k],[b,k],name);
const hitX=(k,label='到达右边界')=>x(k,label,fromLeft);
const hitY=(k,label='到达分界线')=>y(k,label);
const track=(p,v,zone,edges,events,horizon=12)=>world({p,v,zone,edges,events,horizon});
const one=(p,v,zone,edges,events,horizon,guides)=>({paths:[track(p,v,zone,edges,events,horizon)],guides});
const normalized='长度和时间均采用归一化单位。';
const make=(key,title,note,ps,fn)=>demo(key,title,normalized+note,ps,fn);
const spec=[];
const add=(...args)=>spec.push(make(...args));

add('2026-shandong:18','粒子穿过三个磁场区','从速度选择器出口起画甲粒子，磁场Ⅱ、Ⅲ保持题设的 5∶12。只演示甲，不叠加乙。',[vm(),bm()],({v,b})=>one([-1,1], [v,0], ([x,y])=>y<0?H(5*b/2,'区域Ⅱ'):x>0?H(6*b,'区域Ⅲ'):x+y>=0?H(-b,'区域Ⅰ'):space,[x(0),y(0),linear(1,1,0)],[],8,[horizontal(0,-2,4,'x 轴'),vertical(0,-2,2,'y 轴'),segment([-2,2],[0,0],'Ⅰ区入口'),mark([-1,1],'出口')]));

add('2026-hubei:14','电场下落、无场穿越与磁场返回','用半圆半径作长度单位。场强可调，N 的位置仅作题设标记。',[em(),bm(1,.4,2)],({e,b})=>one([0,25/12],[0,0],([x,y])=>y>0?E(0,-e):x*x+y*y<1?space:H(Math.sqrt(8/3)*b,'半圆外磁场'),[y(0),disk(0,0,1)],[],12,[horizontal(0,-2,3,'场区分界'),ring(0,0,1,'半圆边界（下半部）'),mark([2,0],'N')]));

add('2025-yunnan:14','磁屏蔽区改变粒子偏转','从速度选择器出口射入外磁场；初始速率令粒子从 ON 中点进入屏蔽区。',[vm(1,.6,2),param('b','屏蔽区 / 外部磁场',.1,.95,.01,.5)],({v,b})=>one([0,-1],[v,0],([x,y])=>x<0?space:x<2&&y>0&&y<2?H(b,'屏蔽区'):H(1,'外部磁场'),[x(0),x(2),y(0),y(2)],[x(0,'返回 y 轴',fromRight)],10,[rect(0,0,2,2,'屏蔽区'),vertical(0,-1,4,'探测边界')]));

add('2025-tianjin:12','从电场入射并返回磁场分界线','初始值对应一个满足 P 与 Q 对齐的归一化取值；改变场强后 Q 不再是强制经过点。',[em(),bm()],({e,b})=>one([-1,-.5],[1,0],([,y])=>y<0?E(0,e):H(2*b),[y(0)],[y(0,'返回下方电场',(_p,_v,_t,s)=>s>0)],10,[horizontal(0,-2,3,'P 所在分界线'),mark([0,1],'Q'),mark([-1,-.5],'O')]));

add('2024-standard:13','速度平面中的直线、圆弧和闭合回路','此图横纵轴是速度分量，不是实际空间位置。a→b、c→a 为电场段；中间磁场段沿等速圆弧。位移可由速度随时间积分。',[vm(),bm()],({v,b})=>{
  const start=[0,v], right=[v,v], left=[-v,v], r=Math.hypot(...right), accel=b*r, dt=v/accel, arc=1.5*Math.PI/b;
  return {paths:[states([during('a → b · 电场',t=>({p:[t*accel,v],v:[t*accel,v]}),dt),during('b → c · 磁场',t=>{const q=speed(r,45-b*t*180/Math.PI);return {p:q,v:q};},arc),during('c → a · 电场',t=>({p:[-v+t*accel,v],v:[-v+t*accel,v]}),dt)],'回到 a')],guides:[horizontal(0,-2,2,'vₓ'),vertical(0,-2,2,'vᵧ'),mark(start,'a'),mark(right,'b'),mark(left,'c')]};
});

add('2024-zhejiang-6:22','不同电荷质量比的离子落点','绘制两束离子首次穿过上方磁场回到 x 轴的过程。P 区内的落点对应板上表面；栅极再加速到下表面的过程不画入。',[voltage(2.25,.4,4),bm()],({u,b})=>{
  const B=H(-b,'上方磁场'), paths=[1,1/4].map(m=>track([0,0],[0,.5*Math.sqrt(u*m)],()=>H(B.w*m,B.name),[],[y(0,([x])=>x>=1&&x<=2?'落到喷镀板上表面':'落到 P 外',(_p,_v,_t,s)=>s>0)],20));
  return {paths,guides:[horizontal(0,0,4,'离子源'),segment([1,0],[2,0],'喷镀板 P'),mark([1.5,0],'Q'),segment([2.5,0],[3.5,0],'栅极')]};
});

add('2024-hainan:19','圆形磁场与半圆形磁场连续偏转','采用区域Ⅰ半径为单位。显示进入两区、离开半圆的过程；可微调发射器的横坐标。',[param('s','发射器横坐标 / R',.6,1.4,.01,1),bm()],({s,b})=>{
  const D1=disk(1,1,1),D2=disk(4,1,2);
  return one([s,-.5],[0,1],(p)=>D1.at(p)<0?H(-b,'区域Ⅰ'):p[0]<4&&D2.at(p)<0?H(-b/2,'区域Ⅱ'):space,[D1,D2,x(4)],[hitX(4,'到达区域Ⅲ')],8,[ring(1,1,1,'Ⅰ'),poly(Array.from({length:37},(_,i)=>[4-2*Math.sin(i*Math.PI/36),1-2*Math.cos(i*Math.PI/36)]),'Ⅱ'),vertical(4,-1,3,'Ⅲ边界'),mark([2,1],'Q')]);
});

add('2024-gansu:15','加速、速度选择与磁偏转','几何用示意比例。选择器内保留两种力；未通过出口的粒子不能进入分离器。',[voltage(),em(),bm()],({u,e,b})=>{
  const slot=.30;
  return one([-1,0],[0,0],([x])=>x<0?E(u/2,0,'加速器'):x<2?C(1,0,-e):H(b,'偏转分离器'),[x(0),x(2)],[y(slot,'碰到选择器极板',p=>p[0]>0&&p[0]<2),y(-slot,'碰到选择器极板',p=>p[0]>0&&p[0]<2),x(2,'被出口挡板吸收',(p,_v,_t,s)=>s<0&&Math.abs(p[1])>.13),x(2,'打到照相底片',fromRight)],14,[rect(-1,-.4,0,.4,'加速'),rect(0,-slot,2,slot,'速度选择'),vertical(2,-slot,2.8,'底片')]);
});

add('2024-fujian:15','两组电容器与第一象限磁偏转','加速区和偏转区电压仍取相等。极板间距取 1；改变长度时粒子可能先碰上板。',[voltage(),bm(),param('l','偏转极板长度 / d',1,3.5,.01,2)],({u,b,l})=>one([-l-1,0],[0,0],([x,y])=>x<-l?E(u,0,'C₁ 加速'):x<0?E(0,u,'C₂ 偏转'):y>=0?H(-Math.sqrt(2*u)*b,'Ⅰ象限磁场'):space,[x(-l),x(0),y(0)],[y(1,'碰到 C₂ 上极板',p=>p[0]>-l&&p[0]< -1e-6),y(0,'从 x 轴射出',(p,_v,_t,s)=>s>0&&p[0]>0)],10,[rect(-l-1,-.25,-l,.25,'C₁'),rect(-l,0,0,1,'C₂'),horizontal(0,0,4,'x 轴'),mark([0,1],'P')]));

add('2024-liaoning:13','两个反向磁场及后续加速','绘制甲、乙通过Ⅰ、Ⅱ、Ⅲ区的轨迹，从甲进入Ⅰ区起算；不画随时间和位置变化的Ⅳ区。',[vm(),bm(.5,.2,.95),em()],({v,b,e})=>{
  const zone=([x])=>x<0?space:x<1?H(-b,'区域Ⅰ'):x<2?H(b,'区域Ⅱ'):E(9*e/(4*Math.PI),0,'区域Ⅲ');
  const right=2+1.5*2*Math.PI/3+Math.PI/2;
  const edges=[x(0),x(1),x(2)],events=[hitX(right,'到达 O 所在边界')],delay=2*Math.asin(Math.min(1,b/(v*1.5)))/b;
  const offset=u=>2*(u-Math.sqrt(Math.max(0,u*u-b*b)))/b;
  return {paths:[track([0,offset(1.5*v)],[1.5*v,0],zone,edges,events,12),track([-v*delay,offset(v)],[v,0],zone,edges,events,12)],guides:[rect(0,-.6,1,1.5,'Ⅰ'),rect(1,-.6,2,1.5,'Ⅱ'),rect(2,-.6,right,1.5,'Ⅲ'),mark([right,0],'O')]};
});

add('2024-tianjin:9','半圆内电力和磁力的竞争','半圆的平直边界在 y=R，M=(R,0)。分别把电场或磁场倍率拨到零，可观察题设的单场情形。',[vm(),param('b','磁场倍率',0,1.8,.01,1),param('e','电场倍率',0,1.8,.01,1)],({v,b,e})=>{
  const D=disk(1,1,1);
  return one([1,0],[0,v],p=>p[0]<0||p[1]<0?space:p[1]<=1&&D.at(p)<0?C(-b,-e,0):E(-e,0),[D,y(1),x(0),y(0)],[x(0,'到达 y 轴',fromRight),y(0,'返回 x 轴',fromRight)],7,[poly(Array.from({length:41},(_,i)=>[1+Math.cos(i*Math.PI/40),1-Math.sin(i*Math.PI/40)]),'半圆区'),segment([0,1],[2,1]),mark([1,0],'M'),vertical(0,0,3,'y 轴')]);
});

add('2023-jiangsu:16','电子在霍尔推进器局部的漂移','v=E/B 时两力抵消；偏离该速率时，轨迹由匀速漂移和回旋叠加。',[vm(.25,.05,1.5),em(),bm()],({v,e,b})=>one([0,0],[v,0],()=>C(-b,0,e),[],[],TAU/b*1.4,[mark([0,0],'O')]));

add('2023-zhejiang-6:23','不同磁感应强度的两条磁带','L=1。两磁场同向；调节速度和下方磁带场强，观察是否进入第四象限。',[vm(3.4,.45,4.5),bm(.7,.15,1.6),angle(-60,-80,-25)],({v,b,a})=>one([0,3],speed(v,a),([,y])=>y>2||y<0?space:y>1?H(1,'区域Ⅰ'):H(b,'区域Ⅱ'),[y(2),y(1),y(0)],[y(0,'进入第四象限',fromRight),y(2,'从上边界离开',fromLeft)],8,[rect(0,1,4,2,'Ⅰ'),rect(0,0,4,1,'Ⅱ'),mark([0,3],'离子源')]));

add('2023-liaoning:14','极板间偏转后进入圆形磁区','板间距 1、板长 3。以题设出射方向摆放圆形磁区；改变电场后允许粒子漏过磁区或先打到极板。',[em(1,.25,1.6),bm()],({e,b})=>{
  const cx=4.8,cy=-1.1,D=disk(cx,cy,2/3);
  return one([0,0],[1,0],p=>p[0]<3?E(0,-e/9,'平行板'):D.at(p)<0?H(-b,'圆形磁场'):space,[x(3),D],[y(-.5,'打到下极板',p=>p[0]<3-1e-7),{...D,stop:'飞出圆形磁场',when:fromLeft}],9,[rect(0,-.5,3,.5,'平行板'),ring(cx,cy,2/3,'磁区'),mark([3,-.5],'P')]);
});

add('2022-tianjin:9','极板加速后穿过圆形磁场','用圆半径作长度单位。基准轨迹由 C 到直径另一端 D，调整入射角或偏转场强后不强制经过 D。',[voltage(),bm(.5,.22,1.2),angle(30,10,66)],({u,b,a})=>{
  const theta=a*Math.PI/180, C0=[-Math.cos(theta),Math.sin(theta)], D0=C0.map(x=>-x), f=H(-b), D=disk(0,0,1), right=C0[0]-.4, left=right-.7;
  return one([left,C0[1]],[0,0],p=>p[0]<right?E(u/1.4,0,'加速极板'):D.at(p)<0?f:space,[x(right),D],[{...D,stop:'射出圆面',when:fromLeft}],12,[ring(0,0,1,'圆形磁区'),segment(C0,D0,'CD'),vertical(left,C0[1]-.45,C0[1]+.45,'M'),vertical(right,C0[1]-.45,C0[1]+.45,'N'),mark(C0,'C'),mark(D0,'D')]);
});

add('2021-beijing:18','质量改变后能否通过速度选择器','对比题设质量与可调质量粒子，同电荷、同加速电压。极板长度取示意值。',[param('m','第二粒子质量 / m',1,3,.05,2),voltage(),em()],({m,u,e})=>{
  const paths=[1,m].map(k=>track([-1,0],[0,0],([x])=>x<0?E(u/(2*k),0,'加速器'):C(1/k,0,-e/k),[x(0)],[y(.55,'被极板截获',p=>p[0]>0),y(-.55,'被极板截获',p=>p[0]>0),hitX(3,'离开速度选择器')],15));
  return {paths,guides:[rect(-1,-.3,0,.3,'M'),rect(0,-.55,3,.55,'N'),horizontal(0,-1,3,'基准轨迹')]};
});

add('2021-shandong:17','先磁偏转、后电场校正','演示原图甲：试验离子经过 I、II 区，最终到测试板。图乙中的三维改场不画入。',[vm(2,1.05,3),bm(),em(2.134,.25,3)],({v,b,e})=>one([0,0],[v,0],([x])=>x<1?H(b,'I 区磁场'):E(0,-e,'II 区电场'),[x(1)],[hitX(3,'到达测试板'),x(0,'退回入口',fromRight)],8,[rect(0,-.8,1,1,'I'),rect(1,-.8,3,1,'II'),vertical(3,-1.2,1.2,'测试板'),mark([3,0],'C')]));

add('2021-chongqing:16','不同释放时刻的粒子在交变电场中偏转','模拟 A 和延后发射的同速粒子。电场依次为向下、关闭、向上；磁区入口 x=L。',[vm(1,.4,1.8),param('s','延后发射时刻 / t₀',0,2,.02,.5),bm()],({v,s,b})=>{
  function lane(delay){
    const p=track([0,0],[v,0],([x],t)=>x>=1?H(b):t+delay<1?E(0,-1,'向下电场'):t+delay<2?field('电场关闭'):E(0,1,'向上电场'),[x(1),time(1-delay),time(2-delay)],[x(1,'返回收集器所在直线',fromRight)],9);
    if(delay>0)p.samples=[{...p.samples[0]},...p.samples.map(q=>({...q,t:q.t+delay}))];
    return p;
  }
  return {paths:[lane(0),lane(s)],guides:[vertical(1,-2,3,'x=L'),mark([0,0],'O')]};
});

add('2020-jiangsu:16','两种比荷在双磁区中的回旋','两粒子同速从 O 射入；磁场方向相同、大小分别为 2B、3B。改变乙的比荷时，不强制它与甲在边界同时经过。',[vm(),param('ratio','乙 / 甲比荷',.4,4,.01,2)],({v,ratio})=>{
  const paths=[1,ratio].map(k=>track([0,0],[v,0],([x])=>x>=0?H(2*k,'右侧 2B'):H(3*k,'左侧 3B'),[x(0)],[],10));
  return {paths,guides:[vertical(0,-4,2,'y 轴'),mark([0,0],'O')]};
});

add('2020-zhejiang-7:23','三束离子与移动探测板','用题设基准轨迹半径 R 归一化。板宽固定 0.5R，三束间距 0.6R；移动板看哪束被截获。',[vm(),bm(),param('d','探测板距下边界 / R',.08,1.45,.01,.35)],({v,b,d})=>{
  const left=.5,right=1;
  const paths=[1,1.6,.4].map(h=>track([0,h],[v,0],([x,y])=>x>=0&&x<=3&&y>=0&&y<=2?H(-b,'矩形磁区'):space,[y(0),x(0),x(3)],[y(-d,p=>p[0]>=left&&p[0]<=right?'被探测板吸收':'未落到探测板',fromRight),x(0,'从入口侧射出',fromRight),hitX(4,'离开装置')],9));
  return {paths,guides:[rect(0,0,3,2,'EFGH'),segment([left,-d],[right,-d],'CD'),mark([0,1],'b 束')]};
});

add('2019-jiangsu:23','粒子撞板反弹后继续回旋','薄板处只反转竖直速度，速率不变。改变入射点高度和轨道半径，观察是否从右边界出射。',[param('h','入射点高度 / d',.15,1.8,.01,1),bm()],({h,b})=>{
  const bounce={...y(0),when:fromRight,bounce:(_p,[vx,vy])=>[vx,-vy]};
  return one([0,h],[1,0],()=>H(-b),[],[bounce,x(0,'从左边界离开',fromRight),hitX(3,'从右边界离开'),y(0,'到达 N 点',(p,_v,_t,s)=>s>0&&p[0]>=3-1e-6)],16,[segment([0,0],[3,0],'绝缘板 MN'),vertical(0,0,2.6,'左边界'),vertical(3,0,2.6,'右边界')]);
});

add('2018-tianjin:13','电场上升与半圆环磁场过渡','画负粒子在电场、磁场中的连续轨迹，并标出用来约束路径的同心圆环。场强变化后不保证从 N 射出。',[em(),bm(),param('u','电场初始水平速率',0,.7,.01,0)],({e,b,u})=>one([-1-u*Math.sqrt(2/e),-1],[u,0],([,y])=>y<0?E(0,e):H(-Math.sqrt(2)*b),[y(0)],[y(0,'离开上半平面',fromRight)],9,[ring(0,0,1,'外圆'),ring(0,0,.63,'内圆'),horizontal(0,-1.5,1.5,'ab'),mark([-1,0],'M'),mark([1,0],'N')]));

add('2018-standard-2:12','电场—磁场—电场三层穿越','磁场方向取使粒子有机会复原原入射方向的那一侧。比较出射方向和 N 点位置。',[vm(),bm(),em(.5,.1,1.5)],({v,b,e})=>one([0,0],[0,v],([,y])=>y<1?E(e,0,'下侧电场'):y<2?H(b,'中间磁场'):E(e,0,'上侧电场'),[y(1),y(2)],[y(3,'从上边界射出',fromLeft),y(0,'返回入口侧',fromRight)],10,[rect(-2,0,2,1,'下电场'),rect(-2,1,2,2,'磁场'),rect(-2,2,2,3,'上电场'),mark([0,0],'M'),mark([0,3],'N')]));

add('2018-jiangsu:23','四段磁区与中间无场通道','按题设矩形宽度 d、高度 4d；中间两个磁场可同时平移。相邻反向的布置让粒子速率足够大时可沿轴线出射。',[vm(5,1,7),bm(4,1,4.8),param('s','中间磁区各向中心平移 / d',0,1,.02,0)],({v,b,s})=>{
  const under=[0,1+s,4-s,5];
  const iOf=([x,y])=>Math.abs(y)>2?-1:under.findIndex(l=>x>=l&&x<l+1);
  const f=[H(b,'磁区 1'),H(-b,'磁区 2'),H(-b,'磁区 3'),H(b,'磁区 4')];
  return one([0,0],[v,0],p=>f[iOf(p)]||space,[...under.flatMap(l=>[x(l),x(l+1)]),y(-2),y(2)],[hitX(6,'到达出口边界'),x(0,'返出入口',fromRight)],9,under.map((l,i)=>rect(l,-2,l+1,2,`磁区 ${i+1}`)));
});

add('2017-tianjin:13','第三象限电场与第一象限磁场','原题 Q 到两轴的距离比 2∶1。默认电场对应经过 O，修改场强后可以先离开第三象限而不进入磁区。',[vm(),em(),bm()],({v,e,b})=>one([-2,-1],[v,0],([x,y])=>x<0&&y<0?E(0,e/2,'第三象限电场'):x>=0&&y>=0?H(-b,'第一象限磁场'):space,[x(0),y(0)],[y(0,'离开磁场进入第四象限',(p,_v,_t,s)=>s>0&&p[0]>0)],9,[horizontal(0,-3,3,'x 轴'),vertical(0,-2,2,'y 轴'),mark([-2,-1],'Q'),mark([2,0],'P')]));

add('2015-tianjin:14','多层电场与磁场交替','从静止释放，示意绘制四组等宽层；磁场过强时粒子会折回，未必逐层穿过。',[em(),bm(.32,.08,1.2)],({e,b})=>one([0,0],[0,0],([x])=>x<0||x>=8?space:Math.floor(x)%2===0?E(e,0,`电场 ${Math.floor(x/2)+1}`):H(b,`磁场 ${Math.floor(x/2)+1}`),Array.from({length:8},(_,i)=>x(i+1)),[hitX(8,'穿过第四层磁场'),x(0,'返回入口',fromRight)],14,Array.from({length:8},(_,i)=>rect(i,-1,i+1,2,i%2?'磁':'电'))));

add('2014-jiangsu:20','上、下反向磁区与收集板','粒子以 30° 入射，间隔区无场。调节速率和磁区高度，观察右端板上的落点。',[vm(1,.3,2),bm(),param('h','上下磁区高度',.05,1.4,.01,.7)],({v,b,h})=>one([0,0],speed(v,30),([x,y])=>x<0||x>5?space:y>.5&&y<.5+h?H(-b,'上磁区'):y<-.5&&y>-.5-h?H(b,'下磁区'):space,[y(.5),y(.5+h),y(-.5),y(-.5-h)],[hitX(5,'到达收集板'),x(0,'返回左端',fromRight)],11,[rect(0,.5,5,.5+h,'上磁区'),rect(0,-.5-h,5,-.5,'下磁区'),vertical(5,-.5-h,1.2,'收集板'),mark([5,0],'M'),mark([5,-.5],'N'),mark([5,-.5-h],'P')]));

add('2014-chongqing:9','粒子在上下异向磁场中的分段圆周运动','电场抵消重力，故每个磁区内的速率保持不变；上下磁场强度比为 1∶2。',[vm(1.35,.45,2.4),bm()],({v,b})=>one([0,1],[v,0],([,y])=>y>=0?H(-b,'上半区 B'):H(2*b,'下半区 2B'),[y(0)],[hitX(1.8,'从 MT 边界射出'),x(0,'从 NS 边界射出',fromRight)],13,[horizontal(0,0,1.8,'KL'),vertical(0,-1,1.4,'NS'),vertical(1.8,-1,1.4,'MT'),mark([0,1],'P'),mark([1.8,1],'Q')]));

add('2013-shandong:23','电场撤去后的象限穿越','在第一次穿过 x 轴时撤去电场。Ⅰ、Ⅲ象限同向磁场，Ⅱ、Ⅳ其后均无场。',[vm(),em(),bm(.5,.15,1.1)],({v,e,b})=>{
  const entry=Math.sqrt(4/e);
  return one([0,-1],[v,0],([x,y],t)=>x*y>0?H(b,'Ⅰ／Ⅲ象限磁场'):t<entry?E(0,e/2,'Ⅳ象限初始电场'):space,[x(0),y(0),time(entry)],[],14,[horizontal(0,-3,5,'x 轴'),vertical(0,-2,3,'y 轴'),mark([0,-1],'P'),mark([2,0],'Q')]);
});

add('2013-fujian:22','磁场回旋与复合场漂移','对应第 (3) 问：粒子沿 +y 发射，匀强电场沿 +y，磁场向外。场强调到零可对比纯磁场情形。',[vm(),param('e','电场加速度 qE/m',0,1.6,.02,.55),bm()],({v,e,b})=>one([0,0],[0,v],()=>C(-b,0,e),[],[],TAU/b*1.15,[mark([0,0],'O')]));

add('2012-jiangsu:23','平移器的两段反向电偏转','在加速区后进入等宽、等强、方向相反的两段电场。动画止于待测区入口，不推定第三问的场方向。',[voltage(),em()],({u,e})=>one([-1,0],[0,0],([x])=>x<0?E(u/2,0,'加速区'):x<1?E(0,e/2,'第一组极板'):E(0,-e/2,'第二组极板'),[x(0),x(1)],[hitX(2,'射入待测区'),y(1,'碰到上极板',p=>p[0]>0),y(-1,'碰到下极板',p=>p[0]>0)],10,[rect(-1,-.35,0,.35,'加速区'),rect(0,-1,1,1,'偏转Ⅰ'),rect(1,-1,2,1,'偏转Ⅱ'),vertical(2,-1,1,'待测区')]));

add('2011-anhui:23','半圆中的复合场、纯电场与纯磁场','初始电力与磁力恰好平衡。任一倍率调到零即可切换到另一种场，虚线圆形轮廓仅用来标示半圆弧。',[vm(),param('b','磁场倍率',0,2,.02,1),param('e','电场倍率',0,2,.02,1)],({v,b,e})=>{
  const D=disk(0,0,1);
  return one([0,0],[0,v],()=>C(b,e,0),[],[{...D,stop:'从半圆弧射出',when:fromLeft},y(0,'从直径射出',fromRight)],10,[poly(Array.from({length:45},(_,i)=>[Math.cos(i*Math.PI/44),Math.sin(i*Math.PI/44)]),'半圆区'),segment([-1,0],[1,0]),mark([0,0],'O'),mark([0,1],'P')]);
});

add('2011-shandong:11','扭摆器两个反向磁区','两区之间留一段无场间隔。调节第二磁场强度或宽度，观察同向出射、反向返回等变化。',[vm(),param('b','第二磁区 / 第一磁区',.4,2.2,.01,1),param('d','第二区宽度 / L',.5,1.6,.01,1)],({v,b,d})=>one([0,0],speed(v,30),([x])=>x<0?space:x<1?H(-1,'I 区'):x<2?space:x<2+d?H(b,'II 区'):space,[x(0),x(1),x(2),x(2+d)],[hitX(2+d,'离开 II 区'),x(0,'返回 I 区入口',fromRight)],12,[rect(0,-1,1,1,'I'),rect(2,-1,2+d,1,'II')]));

add('2010-national-1:13','条带内不同发射角的粒子','选取可调角度和沿 +y 的参考粒子。观察首次穿过左右边界的时刻和位置。',[vm(),bm(),angle(30,-80,90)],({v,b,a})=>{
  const paths=[a,90].map(deg=>track([0,0],speed(v,deg),()=>H(-b),[],[hitX(1,'从右边界离开'),x(0,'从左边界离开',fromRight)],TAU/b));
  return {paths,guides:[rect(0,-2,1,2,'条带'),mark([0,0],'O'),mark([1,1],'P')]};
});

add('2010-national-2:13','速度选择后射入三角磁区','展示通过速度选择器的离子；选择段的场强比随入射速率维持平衡。改变三角区场强或粒子比荷，看从哪条边射出。',[vm(),bm(),param('k','比荷倍率',.5,2,.01,1)],({v,b,k})=>{
  const h=Math.sqrt(3)/2;
  const cap=linear(1/Math.sqrt(3),1,.5,'从 EG 边射出',fromLeft), low=linear(1/Math.sqrt(3),-1,.5,'从 FG 边射出',fromLeft);
  return one([-2,0],[v,0],([x])=>x< -1?C(k,0,-v*k):x<0?space:H(b*k,'三角形磁场'),[x(-1),x(0)],[cap,low,x(0,'从 EF 边返回',fromRight)].map(q=>({...q,when:(p,vel,t,s)=>p[0]>=-1e-7&&q.when(p,vel,t,s)})),10,[rect(-2,-.3,-1,.3,'速度选择'),poly([[0,.5],[h,0],[0,-.5],[0,.5]],'EFG'),mark([0,0],'H')]);
});

add('2008-tianjin:10','从电场抛物线转入第四象限磁场','标出 N 与 P 所在的两条坐标轴。调整电场与磁场后，可能先返回 x 轴而不是从 y 轴射出。',[vm(),em(),bm()],({v,e,b})=>one([0,1],[v,0],([,y])=>y>=0?E(0,-1.5*e):H(-1.5*b),[y(0)],[x(0,'从 y 轴射出',fromRight),y(0,'返回第一象限',fromLeft)],10,[horizontal(0,0,3,'x 轴'),vertical(0,-3,1.2,'y 轴'),mark([0,1],'M')]));

export const fieldDemos=spec;
