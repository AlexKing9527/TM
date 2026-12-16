#!/usr/bin/env node
// ============================================================
//  verify-release-health.js — 一条命令跑完发版体检（9 道门）
//
//  用法：
//    node scripts/verify-release-health.js           # 全部（ci-smokes 约 20 分钟）
//    node scripts/verify-release-health.js --quick    # 跳过 [G2] 全量 smoke，本地快检
//
//  任一门红即退出 1。只读：不写任何文件、不打包、不发布。
//  版本号从 package.json 的 buildVersion 推导，避免脚本里写死 1.3.5.3。
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const QUICK = process.argv.includes('--quick');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = String((pkg.build && pkg.build.buildVersion) || pkg.version || '').trim();

// 1.3.4.10 已知完好包的资产下限；低于此数就是 1.3.4.9 丢图事故的形状。
// PNG 下限按 916aa4bd（压缩绍宋画像/字体，部分 png→webp）后的全量树校正：png 536 / assets 564。
const MIN_ASSETS = 554;
const MIN_PNG = 536;

const checks = [
  { id: 'G1', label: '架构守卫（伞形）', script: 'web/scripts/lint-arch-all.js' },
  { id: 'G2', label: '全量 smoke', script: 'web/scripts/ci-smokes.js', slow: true },
  { id: 'G3', label: '派生清单一致', script: 'scripts/regen-derived.js', args: ['--check'] },
  { id: 'G4', label: '发布契约', script: 'scripts/verify-release-contract.js' },
  { id: 'G5', label: '官方剧本派生对账', script: 'web/scripts/verify-official-scenario-parity.js', slow: true },
  { id: 'G6', label: '渲染模块产物', script: 'web/scripts/build-renderer-modules.js', args: ['--check'] },
  { id: 'G7', label: '热更基线一致', script: 'scripts/sync-hot-baseline.js', args: ['--check', '--version', VERSION] },
  { id: 'G8', label: '资产完整性基线', inline: true },
  { id: 'G9', label: '缓存戳唯一', script: 'web/scripts/bump-cache-bust.js', args: ['--check'] }
];

function runCheck(check) {
  const start = Date.now();
  if (check.inline) {
    const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', '.hot-update-manifest.json'), 'utf8'));
    const rows = baseline.files || [];
    const assets = rows.filter((row) => String(row.path).startsWith('assets/')).length;
    const png = rows.filter((row) => /\.png$/i.test(String(row.path))).length;
    const ok = assets >= MIN_ASSETS && png >= MIN_PNG;
    const detail = 'assets ' + assets + '/' + MIN_ASSETS + ' · png ' + png + '/' + MIN_PNG;
    return { ok, detail, seconds: (Date.now() - start) / 1000 };
  }
  const result = cp.spawnSync(process.execPath, [path.join(ROOT, check.script)].concat(check.args || []), {
    cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024
  });
  const output = String(result.stdout || '') + '\n' + String(result.stderr || '');
  const ok = !result.error && result.status === 0;
  return { ok, detail: ok ? '' : output.split(/\r?\n/).filter(Boolean).slice(-15), seconds: (Date.now() - start) / 1000 };
}

function main() {
  console.log('[release-health] 版本 ' + VERSION + (QUICK ? ' · --quick（跳过 G2 全量 smoke）' : ' · 全量'));
  const results = [];
  for (const check of checks) {
    if (QUICK && check.slow && check.id === 'G2') {
      results.push({ id: check.id, label: check.label, state: 'SKIP', seconds: 0 });
      console.log('[' + check.id + '] SKIP ' + check.label + '（--quick）');
      continue;
    }
    const result = runCheck(check);
    const state = result.ok ? 'PASS' : 'FAIL';
    results.push({ id: check.id, label: check.label, state, seconds: result.seconds });
    let suffix = '';
    if (result.detail) {
      suffix = result.ok
        ? ' · ' + result.detail
        : '\n    ' + (Array.isArray(result.detail) ? result.detail.join('\n    ') : result.detail);
    }
    console.log('[' + check.id + '] ' + state + ' ' + check.label + ' (' + result.seconds.toFixed(1) + 's)' + suffix);
  }
  const failed = results.filter((row) => row.state === 'FAIL');
  console.log('\n[release-health] ' + (failed.length === 0 ? 'PASS — ' : 'FAIL — ') + failed.length + '/' + results.length + ' 门未过');
  if (failed.length) {
    console.log('失败门：' + failed.map((row) => row.id + ' ' + row.label).join('、'));
    process.exit(1);
  }
}

main();
