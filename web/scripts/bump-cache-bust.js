#!/usr/bin/env node
// scripts/bump-cache-bust.js — 把 HTML 与运行时清单里的 ?v= 统一到一个版本标签
//
// 用途：拆分/改文件/发版后跑一次·确保浏览器与 CDN 全部重新拉脚本·避免缓存到旧版
// 用法：
//   node scripts/bump-cache-bust.js [tag]      统一改成 tag（缺省=由 buildVersion 推出·1.3.5.3 → tm1353）
//   node scripts/bump-cache-bust.js --check    只校验·全仓 ?v= 必须只有一种取值·否则退出 1
//
// 覆盖面 = 全部 .html + 两份运行时清单（feature-manifest.js / tm-feature-loader.js）。
// 不扩大到全部 .js：其它文件里的 ?v= 是运行时拼串或注释（tm-changelog / tm-ai-infra-model-detect），改了会坏。
// 只替换 ?v=<token>，不碰只有 hash 的引用（如 https://cdn... 不带 ?v=）。
//
// 2026-12：加 --check 与「替换前后数量一致」断言；tag 禁止带点（1.3.5.3 会被正则会吃到只剩 1）。

'use strict';
const fs = require('fs');
const path = require('path');
// 本脚本在 web/scripts/ 下：WEB = web/，REPO = 仓库根（只用于打印相对路径与定位 web/index.html）
const WEB = path.resolve(__dirname, '..');
const REPO = path.resolve(WEB, '..');

const VER_RE = /\?v=[a-zA-Z0-9_-]+/g;
const SKIP_DIRS = new Set(['.bak-r103', '.bak-r106', '.git', 'node_modules', 'scripts', 'docs']);
const JS_TARGETS = ['feature-manifest.js', 'tm-feature-loader.js'];

function todayVer() {
  const d = new Date();
  return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + 'v';
}

const argv = process.argv.slice(2);
const CHECK = argv.includes('--check');
const explicitTag = argv.find((a) => !a.startsWith('--'));
const newTag = explicitTag || expectedTagFromBuild() || todayVer();

if (!/^[a-zA-Z0-9_-]+$/.test(newTag)) {
  console.error('[bump-cache-bust] tag 只允许 [a-zA-Z0-9_-]（带点会让下次替换残留后缀）：' + newTag);
  process.exit(1);
}

function* walk(dir, ext) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      yield* walk(path.join(dir, e.name), ext);
    } else if (e.isFile() && ext.test(e.name)) {
      yield path.join(dir, e.name);
    }
  }
}

function targets() {
  const html = [...walk(WEB, /\.html$/)];
  const js = JS_TARGETS.map((name) => path.join(WEB, name)).filter((abs) => fs.existsSync(abs));
  return html.concat(js);
}

function scan(text) {
  return text.match(VER_RE) || [];
}

function short(abs) {
  return path.relative(REPO, abs).replace(/\\/g, '/');
}

// buildVersion 1.3.5.3 → 'tm1355'。约定：戳跟着版本走，否则 OTA 后玩家端继续吃旧缓存。
function expectedTagFromBuild() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    const version = String((pkg.build && pkg.build.buildVersion) || pkg.version || '').trim();
    if (!/^\d+(\.\d+)*$/.test(version)) return '';
    return 'tm' + version.replace(/\./g, '');
  } catch (_) {
    return '';
  }
}

function check() {
  const dist = new Map();
  const perFile = [];
  for (const file of targets()) {
    const hits = scan(fs.readFileSync(file, 'utf8'));
    if (!hits.length) continue;
    perFile.push([file, hits.length]);
    hits.forEach((hit) => dist.set(hit, (dist.get(hit) || 0) + 1));
  }
  const indexHtml = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const hardCodedCacheVar = /window\._TM_CACHE_V\s*=\s*['"]/.test(indexHtml);
  if (hardCodedCacheVar) console.error('[bump-cache-bust] FAIL index.html 的 _TM_CACHE_V 仍是硬编码字面量');

  if (dist.size === 0) {
    console.error('[bump-cache-bust] FAIL 一个 ?v= 都没找到，先确认 index.html 是否被改坏');
    process.exit(1);
  }
  const values = [...dist.entries()].sort((a, b) => b[1] - a[1]);
  if (values.length > 1) {
    console.error('[bump-cache-bust] FAIL 存在 ' + values.length + ' 种 ?v= 取值：');
    values.slice(0, 12).forEach(([value, count]) => console.error('    ' + value + '  ×' + count));
    if (values.length > 12) console.error('    …共 ' + values.length + ' 种');
    console.error('    修法：node scripts/bump-cache-bust.js ' + newTag);
    process.exit(1);
  }
  if (hardCodedCacheVar) process.exit(1);
  const total = perFile.reduce((sum, item) => sum + item[1], 0);
  const actualTag = values[0][0].slice(3);
  const expectedTag = expectedTagFromBuild();
  // 只警告不拦：真修法是让 release.js 自己扇出（计划 B.4），那要动发版脚本，得在发版机上验。
  if (expectedTag && actualTag !== expectedTag) {
    console.warn('[bump-cache-bust] WARN 缓存戳 ' + actualTag + ' 与 package buildVersion 推出的 ' + expectedTag + ' 不同步');
    console.warn('                     OTA 后玩家端会继续命中旧缓存。发版前跑：node scripts/bump-cache-bust.js ' + expectedTag);
  }
  console.log('[bump-cache-bust] PASS ?v=' + actualTag + ' · ' + perFile.length + ' 个文件 · ' + total + ' 处');
}

function rewrite() {
  const target = '?v=' + newTag;
  console.log('[bump-cache-bust] 目标版本标签：' + newTag);
  let totalChanges = 0;
  let filesChanged = 0;
  for (const file of targets()) {
    const before = fs.readFileSync(file, 'utf8');
    const hits = scan(before);
    if (!hits.length) continue;
    const after = before.replace(VER_RE, () => target);
    const afterHits = scan(after);
    if (afterHits.length !== hits.length) {
      throw new Error(short(file) + ' 替换前后数量不一致：' + hits.length + ' → ' + afterHits.length);
    }
    if (afterHits.some((hit) => hit !== target)) {
      throw new Error(short(file) + ' 替换后仍有非目标取值（正则未覆盖），中止');
    }
    if (after === before) continue;
    fs.writeFileSync(file, after, 'utf8');
    filesChanged++;
    totalChanges += hits.length;
    console.log('  ✓ ' + short(file) + ': ' + hits.length + ' 处');
  }
  if (filesChanged === 0) {
    console.log('[bump-cache-bust] 无变更（所有版本号已是 ' + newTag + '）');
  } else {
    console.log('[bump-cache-bust] ✓ 改了 ' + filesChanged + ' 个文件·共 ' + totalChanges + ' 处');
  }
}

try {
  if (CHECK) check();
  else rewrite();
} catch (error) {
  console.error('[bump-cache-bust] FAIL ' + (error && error.message ? error.message : error));
  process.exit(1);
}
