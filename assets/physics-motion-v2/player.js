/* PaperShore physics: normalized, piecewise models bound to verified gaokao questions. */
import { fieldDemos } from './fields.js';
import { mechanicsDemos } from './mechanics.js';

const player = (() => {
  'use strict';
  const TAU = 2 * Math.PI;
  const EPS = 1e-8;
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const mod = (v, n) => (v % n + n) % n;
  const norm = p => Math.hypot(...p);
  const num = (v, digits = 3) => Math.abs(v) < .000001 ? '0' : String(Number(v.toPrecision(digits)));
  const easeTable = (end, derivative, samples = 260) => {
    let t = 0;
    const ts = [0];
    const dx = end / samples;
    for (let i = 0; i < samples; i += 1) {
      const x = i * dx;
      t += dx * (derivative(x) + 4 * derivative(x + dx / 2) + derivative(x + dx)) / 6;
      ts.push(t);
    }
    return { end: t, at: (time) => {
      let lo = 0, hi = samples;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (time < ts[mid]) hi = mid;
        else lo = mid;
      }
      return dx * (lo + clamp((time - ts[lo]) / (ts[hi] - ts[lo]), 0, 1));
    } };
  };
  const trajectory = (model, time) => {
    const last = model.segments.at(-1);
    const s = model.segments.find(s => time < s.end - EPS) || last;
    return { stage: s.stage, state: s.at(clamp(time - s.start, 0, s.end - s.start)) };
  };
  function pieces() {
    const segments = [];
    return { segments, add(dt, stage, at, lane = 'a') {
      const start = segments.at(-1)?.end || 0;
      segments.push({ start, end: start + dt, stage, at, lane });
    } };
  }
  function arc(p, v, w) {
    const speed = norm(v);
    const c = [p[0] - v[1] / w, p[1] + v[0] / w];
    const r = speed / Math.abs(w);
    const a = Math.atan2(p[1] - c[1], p[0] - c[0]);
    const at = t => {
      const x = r * Math.cos(a + w * t), y = r * Math.sin(a + w * t);
      return { p: [c[0] + x, c[1] + y], v: [-w * y, w * x] };
    };
    return { c, r, at, period: TAU / Math.abs(w), time(q) {
      const angle = Math.atan2(q[1] - c[1], q[0] - c[0]);
      return mod(Math.sign(w) * (angle - a), TAU) / Math.abs(w);
    } };
  }
  function intersectCircle(a, radius) {
    const d = norm(a.c);
    if (d < EPS || d > radius + a.r + EPS || d < Math.abs(radius - a.r) - EPS) return [];
    const x = (radius ** 2 - a.r ** 2 + d ** 2) / (2 * d);
    const h = Math.sqrt(Math.max(0, radius ** 2 - x ** 2));
    return [-1, 1].map(sign => [(x * a.c[0] - sign * h * a.c[1]) / d, (x * a.c[1] + sign * h * a.c[0]) / d]);
  }
  function intersectSquare(a, side) {
    const hits = [];
    for (const x of [-side, side]) {
      const h2 = a.r ** 2 - (x - a.c[0]) ** 2;
      if (h2 < -EPS) continue;
      for (const s of [-1, 1]) {
        const y = a.c[1] + s * Math.sqrt(Math.max(0, h2));
        if (Math.abs(y) <= side + EPS) hits.push([x, y]);
      }
    }
    for (const y of [-side, side]) {
      const h2 = a.r ** 2 - (y - a.c[1]) ** 2;
      if (h2 < -EPS) continue;
      for (const s of [-1, 1]) {
        const x = a.c[0] + s * Math.sqrt(Math.max(0, h2));
        if (Math.abs(x) <= side + EPS) hits.push([x, y]);
      }
    }
    return hits;
  }
  function magnetic(p, v, hz, shapes, max = 16) {
    const { segments, add } = pieces();
    const outside = q => norm(q) > shapes.outer;
    const region = q => outside(q) ? 0 : shapes.inner && Math.max(Math.abs(q[0]), Math.abs(q[1])) < shapes.inner ? 1 : 2;
    let stage = region(p.map((x, i) => x + v[i] * EPS * 10));
    let outcome = '边界内继续运动';
    for (let i = 0; i < max && stage; i += 1) {
      const a = arc(p, v, hz[stage]);
      const hits = intersectCircle(a, shapes.outer).concat(shapes.inner ? intersectSquare(a, shapes.inner) : []);
      const intersections = hits.map(q => a.time(q)).filter(t => t > 1e-6 && t < a.period - 1e-6).sort((x, y) => x - y);
      let end = a.period, target = stage;
      for (const t of intersections) {
        const after = region(a.at(t + Math.min(1e-5, a.period * 1e-5)).p);
        if (after !== stage) { end = t; target = after; break; }
      }
      const label = shapes.inner ? `区域 ${stage === 1 ? 'Ⅰ' : 'Ⅱ'}` : '匀强磁场内';
      add(end, label, a.at, stage === 1 ? 'b' : 'a');
      ({ p, v } = a.at(end));
      if (target === stage) {
        if (i === 0) outcome = '完成一周';
        break;
      }
      stage = target;
      if (stage === 0) outcome = '到达外边界';
    }
    return { segments, end: segments.at(-1).end, outcome, last: p };
  }
  const projection = (x0, y0, scale, rotated = false) => p => rotated
    ? [x0 + scale * p[1], y0 - scale * p[0]]
    : [x0 + scale * p[0], y0 - scale * p[1]];
  const point = (p, size = 2) => p.map(x => x.toFixed(size)).join(' ');
  const path = points => `M ${points.map(p => point(p)).join(' L ')}`;
  const line = (a, b, cls = 'pm-guide') => `<path class="${cls}" d="${path([a, b])}"/>`;
  const circle = (p, r, cls = 'pm-guide') => `<circle class="${cls}" cx="${p[0]}" cy="${p[1]}" r="${r}"/>`;
  const text = (p, value, align = 'middle') => `<text x="${p[0]}" y="${p[1]}" text-anchor="${align}">${value}</text>`;
  const named = (p, value, dx = 0, dy = -12) => circle(p, 3, 'pm-anchor') + text([p[0] + dx, p[1] + dy], value);
  const tracer = (p, second = false, r = 6) => second
    ? `<rect class="pm-tracer pm-b" x="${p[0] - r}" y="${p[1] - r}" width="${r * 2}" height="${r * 2}" rx="1"><title>物体 B</title></rect>`
    : `<circle class="pm-tracer pm-a" cx="${p[0]}" cy="${p[1]}" r="${r}"><title>当前物体</title></circle>`;
  function plotted(model, map, key = 'p') {
    return model.segments.filter(s => s.end - s.start > EPS).map(s => {
      const coords = Array.from({ length: 95 }, (_, i) => map(s.at((s.end-s.start) * i / 94)[key]));
      return `<path class="pm-path pm-${s.lane}" d="${path(coords)}"><title>${s.stage}</title></path>`;
    }).join('');
  }
  const fixed = (id, label, min, max, step, initial) => ({ id, label, min, max, step, initial });

  const doubleMagnet = {
    id: 'split-magnet', year: 2025, region: '四川', n: '10', stem: /外边界为圆形.*正方形/s,
    subject: '双区域磁场中的轨迹', legend: [['a', '区域 Ⅱ'], ['b', '区域 Ⅰ']],
    note: '题设磁场强度比为 4∶1。外圆和正方形的尺寸取满足原题回到 a 点的一组示意值；改变参数后不强制回到 a。长度用原演示的外区轨道半径作单位，时间用 m/(qB₂)。',
    params: [fixed('speed', '入射速率（归一化）', .6, 1.55, .01, 1), fixed('ratio', '磁感应强度比 |B₁|/|B₂|', 2, 6, .05, 4)],
    model(input) { return magnetic([.9, 0], [-input.speed, 0], [0, input.ratio, -1], { outer: .9, inner: .3 }); },
    scene(model) {
      const map = projection(280, 139, 126), O = map([0, 0]);
      return line(map([-1.05, 0]), map([1.05, 0]), 'pm-axis') + line(map([0, -1.02]), map([0, 1.02]), 'pm-axis') +
        circle(O, .9 * 126) + `<rect class="pm-field" x="242.2" y="101.2" width="75.6" height="75.6"/>` +
        text([267, 114], 'Ⅰ ⊗') + text([209, 78], 'Ⅱ ⊙') + named(O, 'O', -9, 15) + named(map([.9, 0]), 'a', 11) + plotted(model, map);
    },
    frame(model, progress) {
      const t = progress * model.end, { state, stage } = trajectory(model, t);
      return { ink: tracer(projection(280, 139, 126)(state.p)), cells: [progress === 1 ? model.outcome : stage, num(t), `(${state.p.map(v => num(v)).join('，')})`, num(norm(state.v))] };
    },
    labels: ['区段', '时间', '位置 (x, y)', '速率'], height: 285
  };
  const electron = {
    id: 'electron', year: 2026, region: '云南', n: '13', stem: /洛伦兹力演示仪/,
    subject: '电子从 S 到圆面边界',
    note: '用圆面半径 R 作长度单位、用 R/v 作时间单位。题设电子到 P 点；改变磁场强度或发射点后，可能先碰到其他边界，也可能完整绕行。',
    params: [fixed('b', '磁感应强度 |e|BR/(mv)', .65, 1.7, .001, 10 / 9), fixed('d', '发射点距离 OS/R', .35, .9, .01, .8)],
    model(input) {
      const start = [0, -input.d];
      const speed = [-1, 0];
      const orbit = arc(start, speed, -input.b);
      const model = magnetic(start, speed, [0, 0, -input.b], { outer: 1 });
      const tP = orbit.time([0, 1]);
      if (norm([orbit.at(tP).p[0], orbit.at(tP).p[1] - 1]) < 8e-7 && model.outcome === '完成一周') {
        model.end = tP;
        model.segments[0].end = tP;
        model.outcome = '到达 P 点';
        model.last = orbit.at(tP).p;
      } else if (Math.hypot(model.last[0], model.last[1] - 1) < 2e-5 && model.outcome === '到达外边界') {
        model.outcome = '到达 P 点';
      }
      return { ...model, start, radius: orbit.r };
    },
    scene(model) {
      const map = projection(280, 144, 114), O = map([0, 0]);
      return line(map([-1, 0]), map([1, 0]), 'pm-axis') + line(map([0, -1]), map([0, 1]), 'pm-axis') +
        circle(O, 114) + text([210, 76], 'B ⊗') + named(O, 'O', 13, 14) +
        named(map([0, 1]), 'P') + named(map(model.start), 'S', 14, 4) + plotted(model, map);
    },
    frame(model, progress) {
      const t = progress * model.end, { state, stage } = trajectory(model, t);
      return { ink: tracer(projection(280, 144, 114)(state.p)), cells: [progress === 1 ? model.outcome : stage, num(t), `(${state.p.map(v => num(v)).join('，')})`, num(model.radius)] };
    }, labels: ['区段', '时间 t/(R/v)', '位置 (x/R, y/R)', '轨道半径 / R'], height: 285
  };

  const inclined = {
    id: 'inclined-track', year: 2025, region: '四川', n: '15', stem: /半圆挡板/,
    subject: '斜面上的绕行、碰撞与出射', legend: [['a', '小球甲'], ['b', '小球乙']],
    note: '从斜面正上方观察，沿斜面向上朝右。长度单位 R，时间单位 √(R/(g sin θ))。初能量从甲恰好保持接触到达 c 的临界值起调；碰撞后只演示乙。',
    params: [fixed('energy', '初动能 K₀/(m甲gR sin θ)', 8.5, 19, .05, 8.5), fixed('ratio', '质量比 m乙/m甲', .25, 8, .05, 1)],
    model(input) {
      const { segments, add } = pieces();
      const E = input.energy, mu = input.ratio, u = Math.sqrt(2 * E), vB = Math.sqrt(2 * (E - 7));
      const speed = f => Math.sqrt(2 * (E - 7 - Math.sin(f)));
      const curve = easeTable(Math.PI / 2, f => 1 / speed(f));
      const after = 2 * speed(Math.PI / 2) / (1 + mu);
      add(u - vB, '甲沿 a → b', t => ({ p: [-1, -7 + u*t - t*t/2], v: u - t }));
      add(curve.end, '甲沿挡板到 c', t => { const a = curve.at(t); return { p: [-Math.cos(a), Math.sin(a)], v: speed(a) }; });
      let outcome, meet;
      if (after >= 1 - EPS) {
        const off = a => Math.sqrt(after ** 2 + 2 * (1 - Math.cos(a)));
        const guided = easeTable(Math.PI/2, a => 1 / off(a));
        add(guided.end, '乙继续贴挡板到 d', t => { const a = guided.at(t); return { p: [Math.sin(a), Math.cos(a)], v: off(a) }; }, 'b');
        const vd = off(Math.PI/2);
        add(Math.sqrt(vd*vd+14)-vd, '乙沿 d → e', t => ({ p: [1,-vd*t-t*t/2], v: vd+t }), 'b');
        outcome = '乙沿 d → e 到达 e 点'; meet = [1, -7];
      } else {
        const tc = Math.min(4, 1 / after);
        meet = [after * tc, 1 - tc ** 2 / 2];
        add(tc, '乙脱离挡板，作类平抛', t => ({ p: [after*t, 1-t*t/2], v: Math.hypot(after, t) }), 'b');
        outcome = meet[0] < 1-EPS ? '乙未穿过线段 de' : Math.abs(meet[1] + 7) < EPS ? '乙恰到 e 点' : '乙穿过线段 de';
      }
      return { segments, end: segments.at(-1).end, outcome, after, meet };
    },
    scene(model) {
      const map = projection(412, 142, 43, true), a = map([-1, -7]), b = map([-1, 0]), c = map([0, 1]), d = map([1, 0]), e = map([1, -7]);
      const arcTrack = Array.from({ length: 40 }, (_, i) => map([-Math.cos(Math.PI*i/39), Math.sin(Math.PI*i/39)]));
      return `<path class="pm-track" d="${path([a, ...arcTrack])}"/>` + line(d, e, 'pm-axis') + line(a, e) +
        named(a, 'a', 0, 19) + named(b, 'b', 0, 22) + named(c, 'c', 16, 4) + named(d, 'd') + named(e, 'e') + plotted(model, map);
    },
    frame(model, progress) {
      const t = progress * model.end, { state, stage } = trajectory(model, t);
      const map = projection(412, 142, 43, true);
      const after = t >= model.segments[1].end - EPS;
      return { ink: tracer(map(state.p), after) + (after ? '' : tracer(map([0, 1]), true, 5)), cells: [progress === 1 ? model.outcome : stage, num(t), num(state.v), after ? num(model.after) : '—'] };
    }, labels: ['区段', '时间（归一化）', '当前速率（归一化）', '乙刚离开 c 的速率'], height: 270
  };

  const spring = {
    id: 'track-spring', year: 2025, region: '全国', n: '12', stem: /圆弧轨道.*弹簧/s,
    subject: '下落、压缩弹簧与断开薄板', legend: [['a', '小球'], ['b', '薄板 Q']],
    note: '长度用 R、质量用 m、时间用 √(R/g)。落差和解除连接条件按题设；水平段长度是示意值，只改变到达弹簧的时间。小球与弹簧分离后不再绘制。',
    params: [fixed('mass', '质量比 M/m（薄板/小球）', .1, 6, .01, 4), fixed('k', '弹簧劲度 kR/(mg)', 2, 12, .05, 5)],
    model(input) {
      const mu = input.mass, k = input.k, w = Math.sqrt(k), u = Math.sqrt(4.5), h = 1.25;
      const { segments, add } = pieces(), contact = 1.64;
      add(Math.sqrt(2*h), '从 B 自由下落到 A', t => ({ p: [0, 1+h-t*t/2], v: t, delta: 0, board: 0, vBoard: 0 }));
      const cv = a => Math.sqrt(2 * (h + Math.sin(a)));
      const curve = easeTable(Math.PI/2, a => 1 / cv(a));
      add(curve.end, '沿光滑圆弧下滑', t => { const a = curve.at(t); return { p: [1-Math.cos(a), 1-Math.sin(a)], v: cv(a), delta: 0, board: 0, vBoard: 0 }; });
      add((contact-1)/u, '沿薄板到弹簧', t => ({ p: [1+u*t, 0], v: u, delta: 0, board: 0, vBoard: 0 }));
      const unlock = Math.acos(1/3)/w, d0 = u/w * Math.sin(w*unlock), v0 = u/3;
      add(unlock, 'Q 锁定，小球压缩弹簧', t => {
        const delta = u/w * Math.sin(w*t);
        return { p: [contact+delta, 0], v: u*Math.cos(w*t), delta, board: 0, vBoard: 0 };
      });
      const W = Math.sqrt(k*(1+1/mu)), centerV = v0/(1+mu);
      const phase = Math.atan2(v0/W,d0), leave = (phase + Math.PI/2)/W;
      add(leave, 'Q 解除连接，两物体相互作用', t => {
        const delta = d0*Math.cos(W*t) + (v0/W)*Math.sin(W*t);
        const vr = -d0*W*Math.sin(W*t)+v0*Math.cos(W*t);
        const db = centerV*t + (delta-d0)*mu/(1+mu);
        return { p: [contact+d0+db, 0], v: centerV+vr*mu/(1+mu), delta: Math.max(0,delta),
          board: centerV*t-(delta-d0)/(1+mu), vBoard: centerV-vr/(1+mu) };
      }, 'b');
      return { segments, end: segments.at(-1).end, contact, k, mu, outcome: '弹簧恢复原长，小球分离' };
    },
    scene(model) {
      const map = projection(73, 226, 82);
      const curve = Array.from({ length: 50 }, (_, i) => map([1-Math.cos(Math.PI*i/98), 1-Math.sin(Math.PI*i/98)]));
      return line(map([-.35,-.28]), map([5.4,-.28])) + `<path class="pm-track" d="${path([...curve, map([1,-.24]), map([0,-.24]), map([0,1])])}"/>` +
        named(map([0,1]), 'A', -17, 5) + named(map([0,2.25]), 'B', -17, 5) + text(map([.35,.15]), 'P') + plotted(model, map);
    },
    frame(model, progress) {
      const t = progress * model.end, { state, stage } = trajectory(model, t);
      const map = projection(73, 226, 82), right = model.contact + 2.40 + state.board, left = 1 + state.board;
      const q0 = map([left,-.045]), q1 = map([right+.18,-.24]);
      const springLeft = model.contact + state.board + state.delta;
      const coils = Array.from({ length: 26 }, (_, i) => map([springLeft + (right-springLeft)*i/25, i === 0 || i === 25 ? 0 : (i%2 ? .08 : -.08)]));
      const lock = t < model.segments[3].end ? line(map([.9,-.2]),map([1.14,-.2]),'pm-track') : '';
      const ink = `<rect class="pm-board pm-b" x="${q0[0]}" y="${q0[1]}" width="${q1[0]-q0[0]}" height="${q1[1]-q0[1]}" rx="2"/>` + lock +
        line(map([right, -.04]),map([right,.2]),'pm-track') + `<path class="pm-coil" d="${path(coils)}"/>` + text([q0[0]+(q1[0]-q0[0])/2,q1[1]+17],'Q') + tracer(map(state.p));
      return { ink, cells: [progress === 1 ? model.outcome : stage, num(t), num(state.v), num(state.vBoard), num(state.delta), num(model.k*state.delta**2/2)] };
    }, labels: ['区段', '时间（归一化）', '小球速度', 'Q 速度', '压缩量 / R', '弹性势能 / (mgR)'], height: 279
  };

  const ballRadius = .105;
  const chain = {
    id: 'collision-chain', year: 2025, region: '江苏', n: '14', stem: /两列相同的小钢球/,
    subject: '玻璃球与两列钢球的连续正碰', legend: [['a', '玻璃球'], ['b', '钢球']],
    note: '钢球间距和球径取示意值。各次对心弹性碰撞按动量、动能守恒计算；时间轴让每次碰撞都可拖动查看，表中显示实际归一化时间。远离碰撞区域的钢球会离开画面。',
    params: [fixed('n', '每列钢球数 n', 1, 6, 1, 3), fixed('ratio', '质量比 m钢/m玻璃', 1, 4, .05, 3)],
    model(input) {
      const n = input.n, mu = input.ratio, count = n*2 + 1;
      const x = Array.from({ length: count }, (_, i) => i===n ? 0 : Math.sign(i-n)*(.66+(Math.abs(i-n)-1)*.42));
      const v = x.map((_, i) => i===n ? 1 : 0), m = x.map((_, i) => i===n ? 1 : mu);
      const intervals = [];
      let total = 0, collisions = 0;
      for (let event=0; event < 2*count*count; event+=1) {
        const next = x.slice(1).map((x1, i) => v[i] - v[i+1] > EPS ? Math.max(0,(x1-x[i]-2*ballRadius)/(v[i]-v[i+1])) : Infinity);
        const dt = Math.min(...next);
        const drift = !Number.isFinite(dt) || dt > 2000;
        const duration = drift ? .24 : dt;
        intervals.push({ before:x.slice(), velocities:v.slice(), t:total, dt:duration, collisions });
        if (drift) break;
        for (let i=0; i<count; i+=1) x[i] += v[i]*dt;
        total += dt;
        const j = next.indexOf(dt), u=v[j], w=v[j+1];
        v[j] = ((m[j]-m[j+1])*u + 2*m[j+1]*w)/(m[j]+m[j+1]);
        v[j+1] = ((m[j+1]-m[j])*w + 2*m[j]*u)/(m[j]+m[j+1]);
        if (j === n || j === n-1) collisions += 1;
      }
      return { n, intervals, mu, end: intervals.length, collisions, v };
    },
    scene(model) {
      const scale = 225/(.9+.42*(model.n-1)), map = projection(280,124,scale);
      return line([27,143],[533,143],'pm-track') + line(map([0,.06]),map([0,-.12]),'pm-axis') + text([280,173],'初始位置');
    },
    frame(model, progress) {
      const index = Math.min(model.end-1, Math.floor(progress*model.end));
      const iv = model.intervals[index], dt = iv.dt * clamp(progress*model.end-index,0,1);
      const scale = 225/(.9+.42*(model.n-1));
      const r = Math.min(13,scale*ballRadius), n=model.n;
      const coords = iv.before.map((x,i) => 280 + scale*(x+iv.velocities[i]*dt));
      const ink = coords.map((x,i) => x < 17 || x > 543 ? '' : tracer([x,143-r], i!==n,r)).join('');
      return { ink, cells: [num(iv.t+dt), iv.collisions, num(iv.velocities[n]), num(iv.velocities.at(-1)), num(iv.velocities[n]**2/2)] };
    }, labels: ['时间（归一化）', '玻璃球碰撞次数', '玻璃球速度 / v₀', '最右钢球速度 / v₀', '玻璃球动能 / (mv₀²)'], height: 190
  };

  // 2025 河南 15：圆弧和抛物线在场边界处共享位置和速度。
  const fieldDrift = {
    id: 'field-drift', year: 2025, region: '河南', n: '15', stem: /水平虚线上方区域.*水平虚线的夹角为60/s,
    subject: '电场与磁场之间的往返漂移', legend: [['a','磁场：圆弧'],['b','电场：抛物线']],
    note: '长度用 h，时间用 h/v₀。发射方向 0° 对应（1）（2），−90° 对应（3）。显示两次穿过电场后的磁场段；默认水平发射经过 b。',
    params: [fixed('angle','发射方向（°）',-90,0,1,0), fixed('electric','电场强度 / 题设值',.55,1.6,.01,1)],
    model({angle,electric}) {
      const {segments,add}=pieces();
      const alpha=angle*Math.PI/180, acc=electric/2;
      let p=[0,1], v=[Math.cos(alpha),Math.sin(alpha)];
      const entries=[];
      for(let i=0;i<2;i+=1) {
        const a=arc(p,v,-.5);
        const x=a.c[0]+Math.sqrt(4-a.c[1]**2);
        const dt=a.time([x,0]);
        add(dt,'磁场中偏转',a.at);
        ({p,v}=a.at(dt));
        entries.push({x:p[0],t:segments.at(-1).end});
        const [x0]=p, [vx,vy]=v, te=-2*vy/acc;
        const eAt=t=>({p:[x0+vx*t,vy*t+acc*t*t/2],v:[vx,vy+acc*t]});
        add(te,'电场中折返',eAt,'b');
        ({p,v}=eAt(te));
      }
      const a=arc(p,v,-.5);
      add(2*Math.atan2(v[1],v[0]),'再次进入磁场',a.at);
      const drift=(entries[1].x-entries[0].x)/(entries[1].t-entries[0].t);
      const bounds=segments.flatMap(s=>Array.from({length:28},(_,i)=>s.at((s.end-s.start)*i/27).p));
      const min=Math.min(-.28,...bounds.map(p=>p[0]))-.22, max=Math.max(3*Math.sqrt(3)+.22,...bounds.map(p=>p[0]))+.22;
      const scale=Math.min(485/(max-min),40);
      return {segments,end:segments.at(-1).end,drift,entries,map:projection(280-(min+max)*scale/2,148,scale)};
    },
    scene(m) {
      return line([26,148],[534,148],'pm-axis')+text([40,35],'B ⊙','start')+text([40,260],'E ↑','start')+
        named(m.map([0,1]),'a',0,-12)+named(m.map([3*Math.sqrt(3),1]),'b',0,-12)+plotted(m,m.map);
    },
    frame(m,p) {
      const t=p*m.end,{state,stage}=trajectory(m,t);
      return {ink:tracer(m.map(state.p),stage==='电场中折返'),cells:[stage,num(t),num(state.p[0]),num(state.p[1]),num(m.drift)]};
    }, labels:['区段','时间 / (h/v₀)','横坐标 / h','高度 / h','漂移速度 / v₀（右为正）'],height:285
  };

  // 2024 湖北 14：碰后先绕 O，水平时碰钉，绳松弛后不继续画圆。
  const nailSwing = {
    id:'nail-swing',year:2024,region:'湖北',n:'14',stem:/悬点.*钉子/s,
    subject:'传送带碰撞后，轻绳绕钉换圆心',legend:[['a','小球'],['b','传送带上的物块']],
    note:'默认钉距为题中所求的临界值。碰撞后物块退出画面；小球到达 P 正上方或绳张力降至零时停止，不画松绳后的抛体运动。',
    params:[fixed('distance','钉距 OP（m）',.14,.26,.002,.2),fixed('belt','传送带速率（m/s）',4.6,5.6,.05,5)],
    model({distance:d,belt:u}) {
      const L=.3,g=10, r=L-d, tAccel=u/5, xAccel=u*u/10, tCollision=tAccel+(3.6-xAccel)/u;
      const vBall=(u+1)/2, vH2=vBall*vBall-2*g*L;
      const {segments,add}=pieces();
      add(tAccel,'物块在带上加速',t=>({p:[-3.6+2.5*t*t,0],v:5*t, pivot:null,block:true}),'b');
      add(tCollision-tAccel,'物块随传送带匀速',t=>({p:[-3.6+xAccel+u*t,0],v:u,pivot:null,block:true}),'b');
      const speedO=a=>Math.sqrt(vBall*vBall-2*g*L*(1-Math.cos(a)));
      const before=easeTable(Math.PI/2,a=>L/speedO(a));
      add(before.end,'碰撞后小球绕 O 摆动',t=>{const a=before.at(t),v=speedO(a);return {p:[L*Math.sin(a),L*(1-Math.cos(a))],v,pivot:[0,L], tension:.2*(v*v/L+g*Math.cos(a))};});
      const limit=Math.asin(Math.min(1,vH2/(3*g*r)));
      const speedP=a=>Math.sqrt(vH2-2*g*r*Math.sin(a));
      const after=easeTable(limit,a=>r/speedP(a));
      add(after.end,'轻绳碰钉：小球绕 P',t=>{const a=after.at(t),v=speedP(a);return {p:[d+r*Math.cos(a),L+r*Math.sin(a)],v,pivot:[d,L], tension:Math.max(0,.2*(v*v/r-g*Math.sin(a)))};});
      const outcome=limit<Math.PI/2-EPS?'张力降至 0，轻绳松弛':(Math.abs(vH2-3*g*r)<EPS?'恰好到达 P 正上方，张力为 0':'到达 P 正上方，轻绳仍拉紧');
      return {segments,end:segments.at(-1).end,outcome,d,r,L,tCollision,vBall,limit};
    },
    scene(m) {
      const map=projection(375,189,91), detail=projection(474,139,188);
      return line(map([-3.6,0]),map([0,0]),'pm-track')+circle(map([-3.6,-.20]),18)+circle(map([0,-.20]),18)+
        line(map([-3.6,-.4]),map([0,-.4]))+text([180,160],'v →')+line([400,44],[400,223],'pm-axis')+
        named(detail([0,m.L]),'O',-8,-14)+named(detail([m.d,m.L]),'P',-5,19)+
        plotted({...m,segments:m.segments.slice(2)},detail);
    },
    frame(m,p) {
      const t=m.end*p,{state,stage}=trajectory(m,t);
      const map=projection(375,189,91), detail=projection(474,139,188);
      const ball=state.block?[0,0]:state.p, pivot=state.pivot||[0,m.L];
      return {ink:line(detail(pivot),detail(ball),'pm-guide')+tracer(detail(ball))+(state.block?tracer(map(state.p),true):''),
        cells:[p===1?m.outcome:stage,num(t),num(state.v),state.tension==null?'—':num(state.tension)]};
    },labels:['区段','时间（s）','当前速率（m/s）','绳张力（N）'],height:255
  };

  // Locate the next belt edge before changing friction or applying an impulse.
  function firstEdge(x,v,a,limit,length) {
    const events=[];
    for (const edge of [0,length]) {
      if (Math.abs(a)<EPS) {
        if (Math.abs(v)>EPS) events.push({t:(edge-x)/v,edge,v});
      } else {
        const root=v*v+2*a*(edge-x);
        if(root>=-EPS) for(const sign of [-1,1]) {
          const w=sign*Math.sqrt(Math.max(0,root));
          events.push({t:(w-v)/a,edge,v:w});
        }
      }
    }
    return events.filter(e=>e.t>EPS && e.t<=limit+EPS && (e.edge===0?e.v<-EPS:e.v>EPS)).sort((a,b)=>a.t-b.t)[0];
  }
  const pulseBelt = {
    id:'pulse-belt',year:2024,region:'贵州',n:'15',stem:/给\s*b\s*一水平.*冲量/s,
    subject:'圆轨道下滑、弹性碰撞与传送带上的多次冲量',legend:[['a','物块 a'],['b','物块 b']],
    note:'取向右为正。碰撞后的 a 不再绘制。b 到 N 时受第一次冲量，此后按间隔施加；显示 N 后的累计摩擦热，至 b 离开传送带或达到 18 次冲量。',
    params:[fixed('impulse','每次冲量（N·s）',5.8,8,.05,6),fixed('interval','冲量间隔（s）',.45,.72,.01,.6)],
    model({impulse,interval}) {
      const R=1.8,L=3.3,d=2.7,endGround=L+d,A=5;
      const {segments,add}=pieces();
      const free=easeTable(Math.sqrt(Math.PI/2),s=>s<EPS?Math.sqrt(2*R/10):2*R*s/Math.sqrt(20*R*Math.sin(s*s)));
      add(free.end,'a 沿光滑圆轨道下滑',t=>{const a=free.at(t)**2;return {p:[endGround+R*Math.cos(a),R*(1-Math.sin(a))],v:-Math.sqrt(20*R*Math.sin(a)),heat:0,count:0};});
      add(.6,'a 在粗糙地面滑向 M',t=>({p:[endGround-6*t+2.5*t*t,0],v:-6+5*t,heat:0,count:0}));
      add(.2,'弹性碰撞后，b 在带上减速',t=>({p:[L-2*t+2.5*t*t,0],v:-2+5*t,heat:0,count:0}),'b');
      add(3,'b 与传送带同速驶向 N',t=>({p:[3-t,0],v:-1,heat:0,count:0}),'b');
      let x=0,v=-1,heat=0,count=0,outcome='已显示 18 次冲量，b 尚未离开',maxHeat=0;
      for(let i=0;i<18;i+=1) {
        v+=impulse/2; count=i+1;
        let remaining=interval;
        while(remaining>EPS) {
          const dv=v+1, acc=Math.abs(dv)<EPS?0:-A*Math.sign(dv);
          const dt=acc===0?remaining:Math.min(remaining,Math.abs(dv)/A);
          const event=firstEdge(x,v,acc,dt,L), length=event?event.t:dt;
          const x0=x,v0=v,h0=heat,k=count;
          const at=t=>({p:[x0+v0*t+acc*t*t/2,0],v:v0+acc*t,heat:h0+10*Math.abs((v0+1)*t+acc*t*t/2),count:k});
          add(length,acc?'b 相对带面滑动':'b 与传送带同速',at,'b');
          const s=at(length); x=s.p[0]; v=s.v; heat=s.heat; maxHeat=heat; remaining-=length;
          if(event) {
            outcome=event.edge===L?'b 到达 M，离开传送带':'b 从 N 端向左离开';
            return {segments,end:segments.at(-1).end,outcome,count,maxHeat};
          }
        }
      }
      return {segments,end:segments.at(-1).end,outcome,count,maxHeat};
    },
    scene(m) {
      const map=projection(63,192,52);
      const pts=Array.from({length:48},(_,i)=>{const a=i*Math.PI/94;return map([6+1.8*Math.cos(a),1.8*(1-Math.sin(a))]);});
      return `<path class="pm-track" d="${path([map([0,0]),map([6,0]),...pts.reverse()])}"/>`+line(map([0,-.52]),map([3.3,-.52]))+
        circle(map([0,-.26]),13.5)+circle(map([3.3,-.26]),13.5)+text([147,238],'← v₀')+
        named(map([0,0]),'N')+named(map([3.3,0]),'M')+named(map([6,0]),'P')+plotted(m,map);
    },
    frame(m,p) {
      const t=m.end*p,{state,stage}=trajectory(m,t);
      return {ink:tracer(projection(63,192,52)(state.p),t>=m.segments[1].end-EPS),cells:[p===1?m.outcome:stage,num(t),num(state.v),state.count,num(state.heat)]};
    },labels:['区段','时间（s）','速度（m/s）','已施加冲量次数','N 后累计摩擦热（J）'],height:255
  };

  // 2026 江苏 16：B、C 对称化为一个质量 6m/5 的自由物体。
  // 用相对伸长的能量积分求第一周期，不把弹簧水平分力近似成线性弹力。
  const twinSpring = {
    id:'twin-spring',year:2026,region:'江苏',n:'16',stem:/两个柱形光滑轨道.*弹簧/s,
    subject:'对称双弹簧的伸缩与再次碰撞',legend:[['a','A、B、C'],['b','来球 D']],
    note:'长度以弹簧原长 ℓ₀、速度以 v₀ 为单位，取 m 为质量单位。仅显示第一次碰撞后的首次伸缩；若 D 提前追上 A，则在再次接触时停止。',
    params:[fixed('ratio','来球质量比 M/m',1,16,1,11),fixed('spring','劲度 kℓ₀²/(mv₀²)',.5,4,.1,1)],
    model({ratio:M,spring:k}) {
      const {segments,add}=pieces();
      const va=2*M/(M+1), vd=(M-1)/(M+1), beta=6/11, cm=va*5/11;
      const U=x=>k*(Math.hypot(1,x)-1)**2;
      const energy=beta*va*va/2, maxLength=1+Math.sqrt(energy/k), xm=Math.sqrt(maxLength*maxLength-1);
      const derivative=2*k*(maxLength-1)*xm/maxLength;
      const q=easeTable(Math.PI/2,a=>{const x=xm*Math.sin(a);return Math.cos(a)<1e-6?Math.sqrt(beta*xm/derivative):xm*Math.cos(a)/Math.sqrt(2*(energy-U(x))/beta);});
      const relative=t=>xm*Math.sin(q.at(Math.min(t,2*q.end-t)));
      const xy=t=>[cm*t+beta*relative(t),cm*t-(1-beta)*relative(t)];
      let time=2*q.end;
      let outcome=M===11?'恢复原长时，D 与 A 恰好再次碰撞':'首次恢复原长，D 未追上 A';
      if(vd>cm+EPS) {
        let a=0,b=time;
        for(let i=0;i<54;i+=1) {const t=(a+b)/2;if(xy(t)[0]>vd*t)a=t;else b=t;}
        time=(a+b)/2; outcome='尚未恢复原长，D 已追上 A';
      }
      add(.65,'D 接近静止的 A',t=>({p:[0,0],bc:0,d:-.65+t,extension:0,elastic:0}));
      const at=t=>{const [x,bc]=xy(t),r=x-bc;return {p:[x,0],bc,d:vd*t,extension:Math.hypot(1,r)-1,elastic:U(r)/2};};
      add(q.end,'碰后弹簧伸长',at);
      add(time-q.end,'弹簧回缩',t=>at(q.end+t));
      const maxX=Math.max(...Array.from({length:35},(_,i)=>xy(time*i/34)[0]),vd*time)+.35;
      const scale=Math.min(62,450/(maxX+.78));
      return {segments,end:.65+time,outcome,energy,cm,vd,qEnd:q.end,map:projection(48+.78*scale,139,scale)};
    },
    scene(m) {
      return line([44,m.map([0,1])[1]],[530,m.map([0,1])[1]],'pm-track')+
        line([44,m.map([0,-1])[1]],[530,m.map([0,-1])[1]],'pm-track')+line([44,139],[530,139],'pm-axis');
    },
    frame(m,p) {
      const t=m.end*p,{state:s,stage}=trajectory(m,t), map=m.map;
      const [ax,ay]=map(s.p),[dx]=map([s.d,0]),[bx,by]=map([s.bc,1]),[,cy]=map([s.bc,-1]);
      const coils=[by,cy].map(y=>{const a=Math.atan2(y-ay,bx-ax);const pts=Array.from({length:17},(_,i)=>{const u=i/16,z=(i===0||i===16)?0:(i%2?3.5:-3.5);return [ax+(bx-ax)*u-z*Math.sin(a),ay+(y-ay)*u+z*Math.cos(a)];});return `<path class="pm-coil" d="${path(pts)}"/>`;}).join('');
      return {ink:coils+tracer([ax,ay])+tracer([bx,by])+tracer([bx,cy])+tracer([dx,ay],true,5)+text([ax+6,ay-12],'A')+text([dx-5,ay+22],'D')+text([bx,by-12],'B')+text([bx,cy+24],'C'),
        cells:[p===1?m.outcome:stage,num(t),num(s.extension),num(s.elastic),num(Math.max(0,s.p[0]-s.d))]};
    },labels:['区段','时间 / (ℓ₀/v₀)','伸长 / ℓ₀','每根弹簧势能 / (mv₀²)','A、D 距离 / ℓ₀'],height:285
  };

  const configs = [doubleMagnet, electron, inclined, spring, chain, fieldDrift, nailSwing, pulseBelt, twinSpring];
  const additions = [...fieldDemos, ...mechanicsDemos];
  const byKey = new Map(additions.map(demo => [demo.id, demo]));
  const select = (paper, question) => byKey.get(`${paper?.id}::${question?.n}`) || configs.find(c => c.year === Number(paper?.year) && c.region === paper?.region && c.n === String(question?.n) && c.stem.test(String(question?.text || '')));
  const defaults = c => Object.fromEntries(c.params.map(p => [p.id, p.initial]));
  function mount(host, paper, question, open = false) {
    const config = select(paper, question);
    if (!config) return undefined;
    const mode = document.createElement('details');
    mode.className = 'pm answer-details';
    const sample = config.params.map(p => `<label class="pm-slider"><span>${p.label} <output data-value="${p.id}"></output></span><input type="range" data-param="${p.id}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.initial}"></label>`).join('');
    const legend = config.legend ? `<ul class="pm-legend" aria-label="图例">${config.legend.map(([lane,name]) => `<li><span class="pm-key pm-${lane}" aria-hidden="true"></span>${name}</li>`).join('')}</ul>` : '';
    mode.innerHTML = `<summary>运动演示 · ${config.subject}</summary><div class="pm-body"><p class="pm-note">${config.note}</p>
      <div class="pm-params">${sample}</div><div data-legend${config.legend ? '' : ' hidden'}>${legend}</div>
      <svg class="pm-view" viewBox="0 0 560 ${config.height}" role="img" aria-label="${config.subject}"><title>${config.subject}</title><g data-guide></g><g data-ink></g></svg>
      <label class="pm-time"><span>演示进度 <output data-progress>0%</output></span><input type="range" min="0" max="1000" step="1" value="0" data-time></label>
      <div class="pm-actions"><button class="small-button" type="button" data-play>播放</button><button class="small-button" type="button" data-reset>恢复初始值</button></div>
      <table class="pm-readout"><caption class="sr-only">当前模拟数值</caption><tbody>${config.labels.map(x=>`<tr><th scope="row">${x}</th><td></td></tr>`).join('')}</tbody></table>
    </div>`;
    host.append(mode);
    const guide = mode.querySelector('[data-guide]'), ink = mode.querySelector('[data-ink]');
    const play = mode.querySelector('[data-play]'), reset = mode.querySelector('[data-reset]'), timeline = mode.querySelector('[data-time]');
    const dynamicLegend = mode.querySelector('[data-legend]');
    const output = mode.querySelector('[data-progress]'), cells = [...mode.querySelectorAll('td')];
    const sliders = [...mode.querySelectorAll('[data-param]')];
    const values = Object.fromEntries([...mode.querySelectorAll('[data-value]')].map(e=>[e.dataset.value,e]));
    let args = defaults(config), model, progress = 0, request = null, playing = false, last = null;
    const duration = config.id === 'collision-chain' ? 9000 : 7000;
    function draw() {
      timeline.value = Math.round(progress*1000);
      output.textContent = `${Math.round(progress*100)}%`;
      const frame = config.frame(model, progress);
      ink.innerHTML = frame.ink;
      frame.cells.forEach((value,i) => { if (cells[i].textContent !== String(value)) cells[i].textContent = value; });
    }
    function rebuild() {
      model = config.model(args);
      guide.innerHTML = config.scene(model);
      if (!config.legend && model.paths?.length > 1) {
        const names = ['圆点','方点','菱形'];
        dynamicLegend.innerHTML = `<ul class="pm-legend" aria-label="图例">${model.paths.map((_,i)=>`<li><span class="pm-key pm-${'abc'[i]}" aria-hidden="true"></span>${names[i]} · ${i+1}</li>`).join('')}</ul>`;
        dynamicLegend.hidden = false;
      }
      for (const k of Object.keys(args)) values[k].textContent = num(args[k], 4);
      draw();
    }
    function pause() {
      playing = false;
      if (request !== null) cancelAnimationFrame(request);
      request = last = null;
      play.textContent = '播放';
    }
    function tick(now) {
      if (!playing || !mode.open || !host.isConnected || document.hidden) { pause(); return; }
      if (last !== null) progress = Math.min(1,progress + Math.min(100,now-last)/duration);
      last = now;
      draw();
      if (progress >= 1) pause();
      else request = requestAnimationFrame(tick);
    }
    play.addEventListener('click', () => {
      if (playing) { pause(); return; }
      if (progress >= 1) { progress=0; draw(); }
      playing = true;
      play.textContent = '暂停';
      request = requestAnimationFrame(tick);
    });
    reset.addEventListener('click', () => {
      pause(); args = defaults(config); progress = 0;
      sliders.forEach(e => { e.value = args[e.dataset.param]; });
      rebuild();
    });
    timeline.addEventListener('input', () => { pause(); progress = Number(timeline.value)/1000; draw(); });
    sliders.forEach(e => e.addEventListener('input', () => { pause(); args[e.dataset.param]=Number(e.value); rebuild(); }));
    const visibility = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', visibility);
    mode.addEventListener('toggle', () => {
      if (!mode.open) pause();
      else if (!model) rebuild();
    });
    if (open) { mode.open = true; rebuild(); }
    return () => { pause(); document.removeEventListener('visibilitychange', visibility); mode.remove(); };
  }
  return { configs, additions, select, has: (paper, question) => Boolean(select(paper, question)), mount, defaults };
})();

export const { configs, additions, select, has, mount, defaults } = player;
