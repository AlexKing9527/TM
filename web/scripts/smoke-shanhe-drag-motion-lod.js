'use strict';
// 拖拽降载回归锁（治「地图挪移很卡」）：
//   ① 运动帧光栅分辨率压到 1x —— dpr 不进 engine 的 _grid/_instances 缓存键，
//      所以降它不会触发网格/实例重建，只减 canvas 像素与三张纹理的重绘量；
//   ② 运动帧跳过标签排版（全量碰撞 + 逐标签 DOM 写），并把 labelStamp 清空，
//      保证落定后第一帧必定重排一次。
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionSource, constSource } = require('./lib-perf-round1');
const src = fs.readFileSync(path.join(__dirname, '../tm-shanhe-runtime.js'), 'utf8');
let passed = 0;

// ① frameDpr：拖拽中一律压到 MOTION_DPR_CAP；非拖拽沿用真实 dpr。
{
  const ctx = vm.createContext({ Math, Number, devicePixelRatio: 2 });
  vm.runInContext('var ' + constSource(src, 'MOTION_DPR_CAP') + ';', ctx);
  const cap = ctx.MOTION_DPR_CAP;
  assert(Number.isFinite(cap) && cap > 0 && cap < 2, 'MOTION_DPR_CAP 应声明为小于 2 的正数（实跑取值）');
  vm.runInContext(functionSource(src, 'frameDpr'), ctx);
  assert.equal(ctx.frameDpr({ drag: { id: 1 } }), cap, '拖动中压到 MOTION_DPR_CAP');
  assert.equal(ctx.frameDpr({}), 2, '静止沿用 devicePixelRatio');
  assert.equal(ctx.frameDpr(null), 2, '无 state 时按静止处理');
  assert.equal(ctx.frameDpr(undefined), 2, '无 state 时按静止处理');
  ctx.devicePixelRatio = 1.5;
  assert.equal(ctx.frameDpr({ drag: { id: 7 } }), cap, '1.5x 屏拖动中同样压到 MOTION_DPR_CAP');
  assert.equal(ctx.frameDpr({ viewMotion: true }), cap, '滚轮/捏合缩放运动中同样压到 MOTION_DPR_CAP');
  assert.equal(ctx.frameDpr({}), 1.5, '静止沿用 1.5x');
  ctx.devicePixelRatio = 1;
  assert.equal(ctx.frameDpr({ drag: { id: 2 } }), cap, '1x 屏无额外损失');
  passed += 7;
}

// ② layoutLabels：运动帧只做一次 #tmf-map-labels 查询，不碰任何标签节点。
function makeCtx(state) {
  const writes = [];
  const svg = {
    style: { setProperty: (...a) => writes.push(['style.setProperty', ...a]) },
    setAttribute: (...a) => writes.push(['setAttribute', ...a]),
    querySelector: () => null,
  };
  const stage = {
    querySelector: (sel) => { assert.equal(sel, '#tmf-map-labels'); return svg; },
  };
  const ctx = vm.createContext({
    Math, Number, DEG: Math.PI / 180,
    activeStage: stage, renderer: { lost: false, width: 1200, height: 720 },
    frame: 7, labelStamp: 'stale-stamp',
    current: { map: { width: 4312, height: 3332 }, p: {}, v: { scale: 1 }, size: { w: 1200, h: 720, ratio: .2 }, state, labelSvg: null },
    labelData: () => { throw new Error('运动帧不应枚举标签'); },
    apply: (m, p) => [p[0], p[1]],
    remember: () => writes.push(['remember']),
  });
  vm.runInContext(functionSource(src, 'layoutLabels'), ctx);
  return { ctx, stage, writes };
}
{
  const moving = makeCtx({ drag: { id: 3 } });
  assert.equal(moving.ctx.layoutLabels(moving.stage), true, '运动帧直接短路返回 true');
  assert.deepEqual(moving.writes, [], '运动帧不得写任何标签节点');
  assert.equal(moving.ctx.labelStamp, '', '运动帧必须清空 labelStamp 以便落定后重排');
  passed += 3;

  // 缩放运动（无 drag、仅 viewMotion）同样跳过标签排版
  const zooming = makeCtx({ viewMotion: true });
  assert.equal(zooming.ctx.layoutLabels(zooming.stage), true, '缩放运动帧直接短路返回 true');
  assert.deepEqual(zooming.writes, [], '缩放运动帧不得写任何标签节点');
  assert.equal(zooming.ctx.labelStamp, '', '缩放运动帧清空 labelStamp 以便落定后重排');
  passed += 3;

  // 非运动帧不得被误短路：拿掉 drag 后应走到真实排版路径（这里让它显式抛错以证明没被拦）。
  const still = makeCtx({});
  assert.throws(() => still.ctx.layoutLabels(still.stage), /运动帧不应枚举标签/, '静止帧必须进入真实排版路径');
  passed += 1;
}

console.log('PASS ' + passed + ' 2.5D drag motion LOD assertions (dpr cap + label layout skip)');
