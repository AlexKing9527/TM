'use strict';
// 回合等待可观测/可取消回归锁（治「思考时间过长却不知道在等什么、也无法中止」）：
//   ① 加载层暴露 previewText，SC1 流式 onChunk 调用它把正文片段写进现行事文字；
//   ② 加载层中止按钮调用 _aiCancelPendingWaits（与耗时诊断里那枚同一入口）；
//   ③ 阶段文案取自 _aiWaitSnapshot 的 phase（headers/body/native-buffered）。
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const W = path.join(__dirname, '..');
const loading = fs.readFileSync(path.join(W, 'tm-endturn-loading.js'), 'utf8');
const ai = fs.readFileSync(path.join(W, 'tm-endturn-ai.js'), 'utf8');
assert(/TM\.Endturn\.Loading\s*=\s*\{[\s\S]*?previewText\s*:\s*previewText/.test(loading), '加载层应导出 previewText');
assert(/id="tm-etl-cancel"/.test(loading), '加载层应渲染中止按钮');
assert(/window\._aiCancelPendingWaits\s*\(\s*\)/.test(loading.slice(loading.indexOf('_cancelBtn'))), '中止按钮应调用 _aiCancelPendingWaits');
assert(/function waitStatus\(\)[\s\S]*?_aiWaitSnapshot\(\)/.test(loading), '阶段文案应读取 _aiWaitSnapshot');
assert(/row\.phase === 'body'/.test(loading) && /row\.phase === 'headers'/.test(loading), '应区分「等待首响应」与「已收响应·等待正文」');
assert(/TM\.Endturn\.Loading\.previewText\(text\)/.test(ai), 'SC1 onChunk 应驱动首字预览');
assert(/var _streamSC1 = !\(P\.ai && P\.ai\.stream_sc1 === false\)/.test(ai), 'SC1 流式应默认开启且可显式关闭');
console.log('PASS endturn wait feedback: previewText + cancel button + phase status + stream default');
