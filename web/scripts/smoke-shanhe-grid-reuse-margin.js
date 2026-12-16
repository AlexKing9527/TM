'use strict';
// 山河境网格复用边距回归锁（治「zoom-out 每帧、平移每 ~200px 就全量重建地形网格」）：
//   engine._grid 判旧 bounds 是否仍包含需求矩形的条件是 req ⊆ bounds。
//   req 半宽 = 0.51*ww + 4；bounds 半宽 = 0.51*ww_old + k*ww_old（quantum 对齐只向外扩）。
//   同一 step 档位内 span 最大可扩到 √2 倍 → 要 k >= 0.211 才不重建。
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../vendor/shanhe25d/engine.js'), 'utf8');
const m = src.match(/const quantum=step\*16,px=Math\.max\(ww\*\.(\d+),step\*24\),py=Math\.max\(hh\*\.(\d+),step\*24\);/);
assert(m, 'engine._grid 的 bounds 外扩式应保持可读（px=ww*.<k>, py=hh*.<k>）');
const kx = Number('0.' + m[1]), ky = Number('0.' + m[2]), ww = 1000;
const need = 0.51 * ww * Math.SQRT2 + 4, have = 0.51 * ww + kx * ww;
assert(have >= need, `缩放档位内复用不足：${have} < ${need}（k=${kx}）`);
assert(ky >= 0.211, `纵向边距 k=${ky} 不足以覆盖 √2 档位`);
assert(kx >= 0.2 && ky >= 0.2, '平移复用余量应至少约 0.2 视口宽');
assert(kx <= 0.6 && ky <= 0.6, '边距过大会白白放大每帧三角形数');
console.log(`PASS shanhe grid reuse margin: k=${kx}/${ky}, zoom-out span √2 within one step level stays covered (${Math.round(have)} >= ${Math.round(need)})`);
