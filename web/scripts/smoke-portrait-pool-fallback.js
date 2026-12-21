#!/usr/bin/env node
// smoke-portrait-pool-fallback.js — 人物画像机制：没匹配到就用同朝代/同身份/同性别大众脸
//
// 只装真实模块跑，不读源码文字做断言：
//   1) 三套官方剧本每个角色的 resolve() 都必须落在磁盘真实存在的 png 上；
//   2) 剧本里写了 portrait 但文件缺失的角色，必须改取 generic/ 下的大众脸；
//   3) onerror 连败时按候选逐个换图，候选耗尽后停止并隐藏，不死循环。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const WEB = path.join(ROOT, 'web');
const SCENARIOS = path.join(ROOT, 'scenarios');
let pass = 0, fail = 0;
function ok(cond, label) {
  if (cond) { pass++; console.log('PASS ' + label); }
  else { fail++; console.error('FAIL ' + label); }
}
function fileExists(rel) { return !!rel && fs.existsSync(path.join(WEB, rel)); }

const poolSrc = fs.readFileSync(path.join(WEB, 'tm-portrait-pools.js'), 'utf8');
const scenarioFiles = fs.readdirSync(SCENARIOS).filter((n) => /（官方）\.json$/.test(n));
ok(scenarioFiles.length >= 3, '三套官方剧本真源都在');

let rescuedTotal = 0;
for (const name of scenarioFiles) {
  const data = JSON.parse(fs.readFileSync(path.join(SCENARIOS, name), 'utf8'));
  globalThis.GM = data;
  globalThis.GM.sid = /天启/.test(name) ? 'tianqi7-1627' : (/晚唐/.test(name) ? 'tang840-840' : 'jianyan-1127');
  delete globalThis.TMPortraitPools;
  vm.runInThisContext(poolSrc, { filename: 'tm-portrait-pools.js' });
  const P = globalThis.TMPortraitPools;
  P.rebuild();

  const chars = Array.isArray(data.characters) ? data.characters : [];
  let missing = 0, bad = [], rescued = 0;
  chars.forEach(function (c) {
    const resolved = P.resolve(c);
    if (!fileExists(resolved)) { bad.push((c && c.name) + ' => ' + resolved); return; }
    if (c && c.portrait && !fileExists(c.portrait)) {
      missing++;
      if (resolved !== c.portrait && resolved.indexOf('/generic/') > 0) rescued++;
    }
  });
  ok(bad.length === 0, name + '：' + chars.length + ' 个角色全部取到在盘画像' + (bad.length ? '（' + bad.slice(0, 3).join('; ') + '）' : ''));
  ok(missing === 0 || rescued === missing, name + '：' + missing + ' 个缺图角色全部转大众脸（实到 ' + rescued + '）');
  rescuedTotal += rescued;
}

// onerror 连败：换图只落在在盘大众脸上，候选耗尽后停止并隐藏。
const tianqi = scenarioFiles.find((n) => /天启/.test(n));
globalThis.GM = JSON.parse(fs.readFileSync(path.join(SCENARIOS, tianqi), 'utf8'));
globalThis.GM.sid = 'tianqi7-1627';
delete globalThis.TMPortraitPools;
vm.runInThisContext(poolSrc, { filename: 'tm-portrait-pools.js' });
const P = globalThis.TMPortraitPools;
const victim = (globalThis.GM.characters || []).find((c) => c.portrait && !fileExists(c.portrait));
const img = {
  _attrs: { src: victim.portrait, 'data-char': victim.name },
  getAttribute(k) { return this._attrs[k] || ''; },
  setAttribute(k, v) { this._attrs[k] = v; },
  style: {}
};
const seen = new Set();
let attempts = 0, stopped = false;
for (let i = 0; i < 60; i++) {
  attempts++;
  if (!P.onError(img, victim.name)) { stopped = true; break; }
  seen.add(img.getAttribute('src'));
}
ok(stopped && attempts < 60, 'onerror 候选耗尽后停止（' + attempts + ' 次）');
ok([...seen].every((p) => p.indexOf('/generic/') > 0 && fileExists(p)), 'onerror 每次都换到在盘大众脸');
ok(rescuedTotal > 0, '确实有缺图角色被大众脸救回（' + rescuedTotal + ' 例）');

console.log('[smoke-portrait-pool-fallback] ' + pass + ' passed / ' + fail + ' failed');
process.exit(fail ? 1 : 0);
