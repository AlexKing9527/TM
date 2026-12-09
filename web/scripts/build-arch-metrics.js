#!/usr/bin/env node
// ============================================================
//  build-arch-metrics.js — 架构数字的机器真相（2026-12）
//  人工维护 ARCHITECTURE.md 里的数字必然过期（310/662/159 写了半年，
//  实测是 499/2134/3338）。这里把口径钉死，文档只引用 JSON。
//
//  用法：node web/scripts/build-arch-metrics.js [--check]
//    --check  比对 arch-metrics.json 的 metrics 段，任何字段不一致退出 1；
//             只在 metrics 变化时改文件，避免时间戳造成无意义 diff。
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const WEB = path.resolve(__dirname, '..');
const REPO = path.resolve(WEB, '..');
const OUT = path.join(__dirname, 'arch-metrics.json');
const CHECK = process.argv.includes('--check');

// 口径全写在 JSON 的 rules 段，改口径必须同时改这里的注释与生成的 JSON。
const RULES = {
  source: 'git ls-files -- web（只看已跟踪文件，忽略本机 untracked/generated 垃圾；排除度量脚本自身，避免规则文案里的 GM./DA. 被自己统计）',
  scriptSrcCount: 'web/index.html 中带 src= 的 <script> 标签数',
  inlineScriptCount: 'web/index.html 中不带 src= 的 <script> 开标签数',
  jsFileCount: 'git 跟踪且位于 web/ 下、扩展名为 .js 的文件数',
  totalLines: '上述 js 文件的换行分隔行数之和',
  gmReads: '上述 js 中 GM. 的出现次数（读+写都算，守卫另有 lint-gm-writes 只管写）',
  daCalls: '上述 js 中 DA. 的出现次数',
  windowGlobals: '上述 js 中 window.<名字> = 的唯一名字数',
  duplicateGlobals: '被 2 个及以上不同 js 文件赋值的 window.<名字> 数量',
  emptyCatch: '上述 js 中 catch(...) { } 空块数（允许空白，不允许注释）',
  eagerBytes: 'index.html 里每个 <script src> 指向的文件 size 之和（URL 去掉 ?v= 后）'
};

function trackedJsFiles() {
  const raw = cp.execFileSync('git', ['ls-files', '-z', '--', 'web'], {
    cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024
  });
  const self = path.resolve(__dirname, 'build-arch-metrics.js');
  return raw.split('\0')
    .filter((rel) => rel.endsWith('.js'))
    .map((rel) => path.join(REPO, rel))
    .filter((abs) => path.resolve(abs) !== self);
}

function compute() {
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const srcs = Array.from(html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)/gi), (m) => m[1]);
  const inlineScriptCount = (html.match(/<script\b(?![^>]*\bsrc\s*=)[^>]*>/gi) || []).length;

  const jsFiles = trackedJsFiles();
  let totalLines = 0;
  let gmReads = 0;
  let daCalls = 0;
  let emptyCatch = 0;
  const providers = new Map();
  for (const file of jsFiles) {
    const text = fs.readFileSync(file, 'utf8');
    totalLines += text.split(/\r?\n/).length;
    gmReads += (text.match(/\bGM\./g) || []).length;
    daCalls += (text.match(/\bDA\./g) || []).length;
    emptyCatch += (text.match(/catch\s*\([^)]*\)\s*\{\s*\}/g) || []).length;
    for (const match of text.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=/g)) {
      if (!providers.has(match[1])) providers.set(match[1], new Set());
      providers.get(match[1]).add(file);
    }
  }

  let eagerBytes = 0;
  for (const src of srcs) {
    const file = path.join(WEB, src.split('?')[0]);
    if (fs.existsSync(file)) eagerBytes += fs.statSync(file).size;
  }

  return {
    scriptSrcCount: srcs.length,
    inlineScriptCount,
    jsFileCount: jsFiles.length,
    totalLines,
    gmReads,
    daCalls,
    windowGlobals: providers.size,
    duplicateGlobals: Array.from(providers.values()).filter((files) => files.size > 1).length,
    emptyCatch,
    eagerBytes
  };
}

function main() {
  const metrics = compute();
  const next = { schemaVersion: 1, rules: RULES, metrics };
  if (CHECK) {
    let current;
    try { current = JSON.parse(fs.readFileSync(OUT, 'utf8')); }
    catch (error) { console.error('[arch-metrics] FAIL 读不到 ' + path.relative(REPO, OUT)); process.exit(1); }
    const bad = Object.keys(metrics).filter((key) => !current.metrics || current.metrics[key] !== metrics[key]);
    if (bad.length) {
      bad.forEach((key) => console.error('[arch-metrics] FAIL ' + key + ': 基线 ' + (current.metrics && current.metrics[key]) + ' → 实测 ' + metrics[key]));
      console.error('[arch-metrics] 口径变了就改脚本并写回基线；只是代码变了就跑 node web/scripts/build-arch-metrics.js');
      process.exit(1);
    }
    console.log('[arch-metrics] PASS ' + Object.keys(metrics).length + ' 项指标与基线一致');
    return;
  }
  fs.writeFileSync(OUT, JSON.stringify(next, null, 2) + '\n', 'utf8');
  console.log('[arch-metrics] wrote ' + path.relative(REPO, OUT));
  Object.keys(metrics).forEach((key) => console.log('  ' + key + ': ' + metrics[key]));
}

main();
