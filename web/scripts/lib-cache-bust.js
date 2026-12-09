// ============================================================
//  lib-cache-bust.js — 缓存戳的唯一规则（给 bump 工具与 release.js 共用）
//  2026-12：抽出前两边各写一套，结果 release.js 只盖 index.html 的戳，
//  其余 9 个文件停在旧值，--check 立刻红。规则必须只有一份。
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

// 带点会让下次替换残留后缀（1.3.5.3 只会吃到 1），故 tag 只收无点字符。
const VER_RE = /\?v=[a-zA-Z0-9_-]+/g;
const SKIP_DIRS = new Set(['.bak-r103', '.bak-r106', '.git', 'node_modules', 'scripts', 'docs']);
const JS_TARGETS = ['feature-manifest.js', 'tm-feature-loader.js'];

function tagFromVersion(version) {
  const text = String(version || '').trim();
  if (!/^\d+(\.\d+)*$/.test(text)) throw new Error('缓存戳版本必须是纯数字点分格式：' + text);
  return 'tm' + text.replace(/\./g, '');
}

function* walk(dir, ext) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(path.join(dir, entry.name), ext);
    } else if (entry.isFile() && ext.test(entry.name)) {
      yield path.join(dir, entry.name);
    }
  }
}

// 候选文件（含没有 ?v= 的）；调用方用 scan() 过滤。root 可注入，供 release.js 自测的合成仓使用。
function cacheBustTargets(webRoot) {
  const root = path.resolve(webRoot);
  const html = Array.from(walk(root, /\.html$/));
  const js = JS_TARGETS.map((name) => path.join(root, name)).filter((abs) => fs.existsSync(abs));
  return html.concat(js);
}

function scan(text) {
  return String(text).match(VER_RE) || [];
}

// 整段替换并自检：数量不变、且替换后每一处都等于目标值。任何一项不满足就抛，禁止半改。
function rewriteTag(text, tag) {
  const before = scan(text);
  const target = '?v=' + String(tag).trim();
  if (!/^\?v=[a-zA-Z0-9_-]+$/.test(target)) throw new Error('非法缓存戳：' + tag);
  const after = String(text).replace(VER_RE, target);
  const hits = scan(after);
  if (hits.length !== before.length) {
    throw new Error('缓存戳替换前后数量不一致：' + before.length + ' → ' + hits.length);
  }
  if (hits.some((hit) => hit !== target)) {
    throw new Error('缓存戳替换后仍有未覆盖取值，已中止');
  }
  return after;
}

module.exports = { VER_RE, SKIP_DIRS, JS_TARGETS, tagFromVersion, cacheBustTargets, scan, rewriteTag };
