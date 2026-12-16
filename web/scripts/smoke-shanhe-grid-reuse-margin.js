'use strict';
// 山河境网格复用回归锁（治「zoom-out 每帧、平移每 ~200px 就全量重建地形网格」）：
//   把真实的 engine.js 装进沙箱，直接驱动 Renderer.prototype._grid（伪 this + 假 GL），
//   断言同一 step 档位内的缩小（span 变大）与约 0.2 视口宽的平移都不重建，跨档/远平移才重建。
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '../vendor/shanhe25d/engine.js'), 'utf8');
const ctx = { console, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) }, Path2D: function () {}, window: undefined };
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx, { filename: 'engine.js' });
const Renderer = ctx.TMShanhe25D && ctx.TMShanhe25D.Renderer;
assert(Renderer && typeof Renderer.prototype._grid === 'function', '引擎应导出 Renderer._grid');
const gl = { ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, DYNAMIC_DRAW: 3, STATIC_DRAW: 4, bindVertexArray() {}, bindBuffer() {}, bufferData() {} };
const r = {
  _defer: false, gl, lost: false, width: 1200, height: 800,
  view: { center: [109, 32], span: 40, tilt: 40, bearing: 0 },
  gain: 0.6, options: { quality: 'normal' },
  bounds: null, _gridStep: 0, _gridQuality: null, gridRevision: 0,
  work: { gridBuilds: 0 }, terrainVAO: 1, gridBuffer: 2, indexBuffer: 3,
  _rivers() {}, _coast() {}, _uploadOverlay() {}
};
const grid = () => Renderer.prototype._grid.call(r);
assert.equal(grid(), true, '首帧应建网格');
assert.equal(r.work.gridBuilds, 1);
assert.equal(grid(), false, '同一视图重复调用不应重建');
assert.equal(r.work.gridBuilds, 1);
const step = r._gridStep;
r.view.span = 42; // 同一 step 档位内缩小约 5%（档位跨度 √2）
assert.equal(grid(), false, '同一 step 档位内 zoom-out 不应重建网格');
assert.equal(r._gridStep, step, 'span 42 仍应停在原 step 档位');
assert.equal(r.work.gridBuilds, 1);
r.view.span = 40; r.view.center = [117, 32]; // 东移 8 度 = 0.2 * span
assert.equal(grid(), false, '约 0.2 视口宽的平移不应重建网格');
r.view.center = [139, 32]; // 东移 30 度，远超复用余量
assert.equal(grid(), true, '大幅平移后应重建网格');
assert.equal(r.work.gridBuilds, 2);
console.log('PASS shanhe grid reuse margin: same-step zoom-out and 0.2-viewport pan reuse grid; far pan rebuilds (builds=' + r.work.gridBuilds + ')');
