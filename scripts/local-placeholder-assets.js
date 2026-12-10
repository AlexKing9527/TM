#!/usr/bin/env node
'use strict';

// 本地占位资产生成器 —— 只在这台缺美术资源的机器上使用，绝不入库、绝不发版。
//
// 背景：web/.hot-update-manifest.json 声明了 554 个 assets（496 张立绘、34 张过场图、
// 10 张 UI、5 段 BGM、4 个字体），但版本库里只有 4 个文本文件。本机跑起来大片空白。
// 本脚本按基线清单把缺的文件补齐成「一眼能看出是占位」的示意图，然后重算派生清单，
// 让 regen-derived --check / GATE-6b 恢复绿。
//
// 用法：
//   node scripts/local-placeholder-assets.js            生成占位资产 + 重算基线
//   node scripts/local-placeholder-assets.js --dry-run  只列出将生成什么，不写盘
//   node scripts/local-placeholder-assets.js --restore  删除生成物 + 还原基线（完全回滚）
//
// 安全约束：
//   - 只写基线声明的路径，不新建路径；已有文件一律跳过，绝不覆盖真资产。
//   - 所有生成物扩展名都在 .gitignore 里（*.png/*.jpg/*.webp/*.mp3/*.ttf）。
//   - 三份派生清单先备份到 *.bak-*（同样被忽略），--restore 原样写回。
//   - 图片用本机 Electron 的 canvas 绘制，能正确渲染中文姓名；不依赖 PIL/ffmpeg/网络。

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const WEB = path.join(REPO, 'web');
const HOT = path.join(WEB, '.hot-update-manifest.json');
const STATE = path.join(REPO, '.bak-placeholder-assets.json');
const DERIVED = [
  'web/.hot-update-manifest.json',
  'web/tm-start-runtime-manifest.json',
  'web/startup-script-phases.json'
];

const IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const MP3_RE = /\.mp3$/i;
const TTF_RE = /\.ttf$/i;

function backupPath(rel) {
  return path.join(REPO, '.bak-placeholder-' + rel.replace(/[\\/]/g, '__'));
}

function baselineRows() {
  const raw = fs.readFileSync(HOT, 'utf8');
  const parsed = JSON.parse(raw);
  return (parsed.files || []).filter((row) => String(row.path).startsWith('assets/'));
}

function classify(rel) {
  if (IMAGE_RE.test(rel)) return 'image';
  if (MP3_RE.test(rel)) return 'audio';
  if (TTF_RE.test(rel)) return 'font';
  return null; // md/json 不是图像资产，留空
}

function collectJobs() {
  const jobs = [];
  for (const row of baselineRows()) {
    const rel = String(row.path); // 形如 assets/portraits/...（相对 web/）
    const abs = path.join(WEB, rel); // 注意：基线路径相对 web/，不是仓库根
    if (fs.existsSync(abs)) continue; // 真资产优先，绝不覆盖
    const kind = classify(rel);
    if (!kind) continue;
    jobs.push({ rel, abs, kind, ext: path.extname(rel).toLowerCase() });
  }
  return jobs;
}

function backupDerived() {
  const backups = {};
  for (const rel of DERIVED) {
    const src = path.join(REPO, rel);
    if (!fs.existsSync(src)) continue;
    const dst = backupPath(rel);
    if (fs.existsSync(dst)) throw new Error('备份已存在，先跑 --restore：' + path.basename(dst));
    fs.copyFileSync(src, dst);
    backups[rel] = path.relative(REPO, dst).replace(/\\/g, '/');
  }
  return backups;
}

// ── 图片：用 Electron 的 canvas 画，中文姓名靠系统字体 ──────────────────────
function renderImages(jobs) {
  const imageJobs = jobs.filter((job) => job.kind === 'image');
  if (!imageJobs.length) return { count: 0, errors: [] };

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-placeholders-'));
  const payload = imageJobs.map((job) => ({
    abs: job.abs.replace(/\\/g, '/'),
    rel: job.rel,
    ext: job.ext
  }));
  const html = buildHelperHtml(payload, tmp.replace(/\\/g, '/'));
  fs.writeFileSync(path.join(tmp, 'index.html'), html, 'utf8');
  fs.writeFileSync(path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'tm-placeholder-renderer', version: '1.0.0', main: 'main.js' }), 'utf8');
  fs.writeFileSync(path.join(tmp, 'main.js'), [
    "const { app, BrowserWindow } = require('electron');",
    "const fs = require('fs');",
    "const path = require('path');",
    "const done = path.join(__dirname, 'done.json');",
    "app.disableHardwareAcceleration();",
    "// 渲染进程写完 done.json 后自己关窗；这里再轮询兜底，避免 window.close() 被拦导致空转。",
    "const poll = setInterval(() => { if (fs.existsSync(done)) { clearInterval(poll); setTimeout(() => app.quit(), 300); } }, 400);",
    "setTimeout(() => { clearInterval(poll); app.quit(); }, 280000).unref();",
    "app.whenReady().then(() => {",
    "  const win = new BrowserWindow({ show: false, width: 64, height: 64,",
    "    webPreferences: { nodeIntegration: true, contextIsolation: false } });",
    "  win.loadFile('index.html');",
    "  win.on('closed', () => app.quit());",
    "});"
  ].join('\n'), 'utf8');

  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const electron = path.join(REPO, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!fs.existsSync(electron)) throw new Error('找不到 Electron：' + electron);

  const run = spawnSync(electron, [tmp], {
    cwd: REPO, env, encoding: 'utf8', timeout: 300000, windowsHide: true
  });
  const donePath = path.join(tmp, 'done.json');
  if (!fs.existsSync(donePath)) {
    throw new Error('Electron 绘图进程未产出结果：' + (run.stderr || run.error || ('exit=' + run.status)));
  }
  const done = JSON.parse(fs.readFileSync(donePath, 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  if (done.errors && done.errors.length) {
    throw new Error('图片生成失败 ' + done.errors.length + ' 个：' + done.errors.slice(0, 5).join(' | '));
  }
  return { count: done.count || 0, errors: [] };
}

function buildHelperHtml(jobs, tmp) {
  const data = JSON.stringify(jobs).replace(/</g, '\\u003c');
  return `<!doctype html><meta charset="utf-8"><body><script>
const fs = require('fs');
const path = require('path');
const JOBS = ${data};
const TMP = ${JSON.stringify(tmp)};
const errors = [];

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

const PALETTE = [
  ['#1b2733', '#4b6472', '#c9a227'], ['#2b1d22', '#71414a', '#e8c07d'],
  ['#172b28', '#3f6e63', '#d9b26a'], ['#231f35', '#595380', '#e0cfa0'],
  ['#2e2418', '#7a5a34', '#e6d5b0'], ['#1a232e', '#3d5873', '#caa97a']
];

function glyphFor(rel) {
  const base = rel.split('/').pop().replace(/\\.[^.]+$/, '');
  if (!/^generic/i.test(base)) {
    const cn = base.match(/[\\u4e00-\\u9fff]/g);
    if (cn && cn.length) return cn.slice(0, 2).join('');
  }
  const rules = [
    [/emperor|emper|huangdi/i, '帝'], [/general|commander|warrior|general|jiang/i, '将'],
    [/civil|official|guan/i, '文'], [/scholar|academy|ru/i, '儒'],
    [/eunuch|宦/i, '宦'], [/empress|lady|woman|妃|后/i, '女'],
    [/monk|僧/i, '僧'], [/merchant|商/i, '商'],
    [/bandit|rebel|寇|叛/i, '寇'], [/priest|巫/i, '巫'],
    [/noble|贵/i, '贵'], [/foreign|jurchen|khitan|joseon|japan|european|夷/i, '夷']
  ];
  for (const [re, g] of rules) if (re.test(base)) return g;
  const latin = base.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return latin || '空';
}

function paper(ctx, w, h, seed) {
  const rnd = rng(seed);
  for (let i = 0; i < Math.min(1400, w * h / 400); i++) {
    ctx.fillStyle = 'rgba(255,255,255,' + (0.015 + rnd() * 0.045).toFixed(3) + ')';
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
  }
}

function drawPortrait(canvas, job) {
  canvas.width = 512; canvas.height = 768;
  const x = canvas.getContext('2d');
  const seed = hash(job.rel), p = PALETTE[seed % PALETTE.length];
  const g = x.createLinearGradient(0, 0, 512, 768);
  g.addColorStop(0, p[1]); g.addColorStop(1, p[0]);
  x.fillStyle = g; x.fillRect(0, 0, 512, 768);
  paper(x, 512, 768, seed);
  x.strokeStyle = p[2]; x.lineWidth = 6; x.strokeRect(26, 26, 460, 716);
  x.fillStyle = 'rgba(0,0,0,.20)'; x.fillRect(52, 126, 408, 430);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 190px "Microsoft YaHei","DengXian","SimHei",sans-serif';
  x.fillStyle = '#f4e7cc'; x.fillText(glyphFor(job.rel), 256, 336);
  const label = job.rel.split('/').pop().replace(/\\.[^.]+$/, '');
  x.font = '30px "Microsoft YaHei","SimHei",sans-serif'; x.fillStyle = '#f4e7cc';
  x.fillText(label.length > 13 ? label.slice(0, 12) + '…' : label, 256, 606);
  x.font = '22px "Microsoft YaHei","SimHei",sans-serif'; x.fillStyle = 'rgba(244,231,204,.72)';
  x.fillText('占位图 · PLACEHOLDER', 256, 700);
}

function drawScene(canvas, job) {
  canvas.width = 1600; canvas.height = 900;
  const x = canvas.getContext('2d');
  const seed = hash(job.rel), p = PALETTE[seed % PALETTE.length];
  const sky = x.createLinearGradient(0, 0, 0, 900);
  sky.addColorStop(0, p[1]); sky.addColorStop(1, '#e8dcc2');
  x.fillStyle = sky; x.fillRect(0, 0, 1600, 900);
  const rnd = rng(seed);
  x.fillStyle = 'rgba(255,240,200,.75)';
  x.beginPath(); x.arc(1220, 220, 92, 0, Math.PI * 2); x.fill();
  for (let layer = 0; layer < 3; layer++) {
    const baseY = 560 + layer * 90;
    x.fillStyle = layer === 0 ? 'rgba(40,55,62,.55)' : layer === 1 ? 'rgba(30,45,52,.72)' : 'rgba(22,34,40,.88)';
    x.beginPath(); x.moveTo(0, 900);
    for (let px = 0; px <= 1600; px += 80) {
      x.lineTo(px, baseY - 90 - rnd() * 170);
    }
    x.lineTo(1600, 900); x.closePath(); x.fill();
  }
  paper(x, 1600, 900, seed);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 56px "Microsoft YaHei","SimHei",sans-serif'; x.fillStyle = '#f6ecd7';
  x.fillText('过场场景占位', 800, 420);
  const label = job.rel.split('/').pop().replace(/\\.[^.]+$/, '');
  x.font = '30px "Microsoft YaHei","SimHei",sans-serif';
  x.fillText(label, 800, 490);
  x.font = '24px "Microsoft YaHei","SimHei",sans-serif'; x.fillStyle = 'rgba(246,236,215,.7)';
  x.fillText('PLACEHOLDER · 非最终美术', 800, 840);
}

function drawUi(canvas, job) {
  const is4k = /4k/i.test(job.rel), isThumb = /thumb/i.test(job.rel);
  canvas.width = is4k ? 1920 : isThumb ? 960 : 1024;
  canvas.height = is4k ? 1080 : isThumb ? 540 : 1024;
  const x = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  const seed = hash(job.rel), p = PALETTE[seed % PALETTE.length];
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#e6d9bd'); g.addColorStop(1, '#c7b694');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.strokeStyle = p[0]; x.lineWidth = 18; x.strokeRect(30, 30, w - 60, h - 60);
  x.fillStyle = 'rgba(27,39,51,.82)';
  x.fillRect(w * 0.12, h * 0.28, w * 0.76, h * 0.44);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold ' + Math.round(h * 0.11) + 'px "Microsoft YaHei","SimHei",sans-serif';
  x.fillStyle = '#f4e7cc'; x.fillText('界面占位', w / 2, h * 0.45);
  x.font = Math.round(h * 0.04) + 'px "Microsoft YaHei","SimHei",sans-serif';
  x.fillText(job.rel.split('/').pop(), w / 2, h * 0.59);
  x.font = Math.round(h * 0.028) + 'px "Microsoft YaHei","SimHei",sans-serif';
  x.fillStyle = 'rgba(244,231,204,.7)';
  x.fillText('PLACEHOLDER · 非最终美术', w / 2, h * 0.84);
  paper(x, w, h, seed);
}

function encode(canvas, ext) {
  if (ext === '.png') return canvas.toDataURL('image/png');
  if (ext === '.webp') return canvas.toDataURL('image/webp', 0.82);
  return canvas.toDataURL('image/jpeg', 0.82);
}

async function run() {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  let count = 0;
  for (const job of JOBS) {
    try {
      const canvas = document.createElement('canvas');
      if (/portraits\\//.test(job.rel)) drawPortrait(canvas, job);
      else if (/etl-scenes\\//.test(job.rel)) drawScene(canvas, job);
      else drawUi(canvas, job);
      const data = encode(canvas, job.ext);
      const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
      fs.mkdirSync(path.dirname(job.abs), { recursive: true });
      fs.writeFileSync(job.abs, buf);
      count++;
    } catch (error) {
      errors.push(job.rel + ': ' + (error && error.message || error));
    }
  }
  fs.writeFileSync(path.join(TMP, 'done.json'), JSON.stringify({ count, errors }), 'utf8');
  window.close();
}
run().catch((error) => {
  fs.writeFileSync(path.join(TMP, 'done.json'), JSON.stringify({ count: 0, errors: [String(error)] }), 'utf8');
  window.close();
});
<\/script></body>`;
}

// ── 非图片资产 ────────────────────────────────────────────────────────────
function silentMp3() {
  // MPEG-1 Layer III / 128kbps / 44.1kHz / stereo → 每帧 417 字节，静音帧全 0 负载。
  const frame = Buffer.alloc(417);
  frame[0] = 0xff; frame[1] = 0xfb; frame[2] = 0x90; frame[3] = 0x00;
  return Buffer.concat(Array.from({ length: 38 }, () => frame));
}

function renderOthers(jobs) {
  const mp3 = jobs.filter((job) => job.kind === 'audio');
  const ttf = jobs.filter((job) => job.kind === 'font');
  const fontSource = 'C:/Windows/Fonts/simhei.ttf';
  if (ttf.length && !fs.existsSync(fontSource)) throw new Error('找不到系统字体：' + fontSource);
  for (const job of mp3) {
    fs.mkdirSync(path.dirname(job.abs), { recursive: true });
    fs.writeFileSync(job.abs, silentMp3());
  }
  for (const job of ttf) {
    fs.mkdirSync(path.dirname(job.abs), { recursive: true });
    fs.copyFileSync(fontSource, job.abs);
  }
  return mp3.length + ttf.length;
}

function rebaseline() {
  const run = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'regen-derived.js')], {
    cwd: REPO, encoding: 'utf8', timeout: 300000
  });
  if (run.status !== 0) {
    throw new Error('重算派生清单失败：\n' + (run.stdout || '') + '\n' + (run.stderr || ''));
  }
}

function restore() {
  if (!fs.existsSync(STATE)) throw new Error('没有占位资产记录，无需还原：' + STATE);
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  let removed = 0;
  for (const rel of state.created || []) {
    const abs = path.join(REPO, rel);
    if (fs.existsSync(abs)) { fs.rmSync(abs, { force: true }); removed++; }
  }
  for (const [rel, backupRel] of Object.entries(state.backups || {})) {
    const backup = path.join(REPO, backupRel);
    if (!fs.existsSync(backup)) throw new Error('备份丢失，无法还原：' + backupRel);
    fs.copyFileSync(backup, path.join(REPO, rel));
    fs.rmSync(backup, { force: true });
  }
  fs.rmSync(STATE, { force: true });
  rebaseline();
  console.log('[占位资产] 已删除 ' + removed + ' 个生成文件，派生清单已还原并复算。');
}

function generate(dryRun) {
  if (fs.existsSync(STATE)) throw new Error('已有占位资产，先跑 --restore：' + STATE);
  const jobs = collectJobs();
  const byKind = jobs.reduce((acc, job) => { acc[job.kind] = (acc[job.kind] || 0) + 1; return acc; }, {});
  console.log('[占位资产] 待生成：' + JSON.stringify(byKind) + '，已有真资产一律跳过。');
  if (dryRun || !jobs.length) return;

  const backups = backupDerived();
  let created;
  try {
    const images = renderImages(jobs);
    const others = renderOthers(jobs);
    // 状态里记仓库相对路径，--restore 才知道去 web/assets/ 删，而不是仓库根
    created = jobs.map((job) => path.relative(REPO, job.abs).replace(/\\/g, '/'));
    console.log('[占位资产] 图片 ' + images.count + ' 张，音频/字体 ' + others + ' 个。');
  } catch (error) {
    // 生成失败也把备份放回原位，避免半吊子状态
    for (const [rel, backupRel] of Object.entries(backups)) {
      fs.copyFileSync(path.join(REPO, backupRel), path.join(REPO, rel));
      fs.rmSync(path.join(REPO, backupRel), { force: true });
    }
    throw error;
  }
  const state = {
    generatedAt: new Date().toISOString(),
    note: '仅本机占位资产。不要提交派生清单变更，不要用它出全量热更包。',
    created,
    backups
  };
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2), 'utf8');
  rebaseline();
  console.log('[占位资产] 完成：' + created.length + ' 个文件，基线已重算。');
  console.log('[占位资产] 还原：node scripts/local-placeholder-assets.js --restore');
}

function main() {
  const arg = process.argv[2] || '';
  if (arg === '--restore') return restore();
  if (arg === '--dry-run') return generate(true);
  if (arg === '--help' || arg === '-h') {
    console.log('用法：node scripts/local-placeholder-assets.js [--dry-run|--restore]');
    return;
  }
  generate(false);
}

main();
