/* ============================================================================
 * tm-portrait-pools.js — 统一人物画像分池（2026-12-14）
 *
 * 目标：画像不再「谁有什么图就用什么图」，而是按人物类型去对应池取图。
 *   皇帝池 / 皇子池 / 妃子池 / 文臣池 / 武将池 / 宦官池 / 宗教池 / 外邦池 / 平民池
 *
 * 三条硬规则：
 *   1. 性别锁定：女性绝不取到男性池的图，男性绝不取到女性池的图。
 *   2. 显式 portrait 也要过性别校验；校验不过就回落到类型池（旧存档的错图在这里被拦下）。
 *   3. 同类型多人用名字哈希稳定选图：刷新不跳图，不同人尽量不同图。
 *
 * 池成员有两个来源：
 *   - 静态清单（无剧本数据时也能用）
 *   - 当前剧本角色表动态构建（GM.chars 就绪后自动重建，人数变化时也会重建）
 * 两个来源合并，静态在前保证顺序稳定。
 * ========================================================================== */
(function (global) {
  'use strict';

  var BASE = {
    shaosong: 'assets/portraits/shaosong/',
    tang840: 'assets/portraits/tang840/',
    tianqi7: 'assets/portraits/tianqi7/'
  };

  // 静态池：文件名相对各剧本 portrait 根目录。宋以外剧本用各自根目录同名/近似名兜底。
  var STATIC = {
    shaosong: {
      emperor: ['赵构.png', '赵桓.png', '赵佶.png'],
      prince: ['赵榛.png', '赵谌.png', '赵点.png', '赵令畤.png', 'generic_young_noble_male.png'],
      consort: [
        '潘贤妃.png', '孟皇后.png', '韦氏.png', '邢秉懿.png', '朱琏.png', '朱凤英.png',
        '吴氏.png', '梁红玉.png', '柔福帝姬.png', '张氏(婕妤).png', '耶律南仙.png',
        'generic_song_female_elite.png', 'generic_female_court_01.png', 'generic_female_court_02.png',
        'generic_female_court_03.png', 'generic_female_court_04.png', 'generic_female_elder_01.png',
        'generic_east_asian_foreign_lady.png', 'generic_jurchen_lady.png'
      ],
      civil: [
        'generic_song_civil_official.png', 'generic_song_scholar.png', 'generic_misc_male_official.png',
        'generic_silkroad_merchant_official.png', 'generic_xixia_official.png', 'generic_jin_han_official_defector.png',
        'generic_east_asian_foreign_civil.png', '李纲.png', '宗泽.png', '秦桧.png', '吕颐浩.png',
        '张浚.png', '赵鼎.png', '胡安国.png', '杨时.png', '张九成.png', '陈与义.png', '洪皓.png'
      ],
      military: [
        'generic_song_field_officer.png', 'generic_song_loyalist_commander.png',
        'generic_jin_jurchen_commander.png', 'generic_maritime_island_warrior.png',
        'generic_southwest_warrior_chief.png', 'generic_steppe_warrior_chieftain.png',
        '岳飞.png', '韩世忠.png', '刘锜.png', '吴玠.png', '张俊.png', '刘光世.png', '杨沂中.png'
      ],
      eunuch: ['generic_song_eunuch_attendant.png', '康履.png'],
      religious: [
        'generic_tibetan_monk_priest.png', 'generic_southwest_priest.png', 'generic_silkroad_cleric_scholar.png',
        'generic_steppe_shaman.png', 'generic_steppe_shamaness.png', 'generic_maritime_island_elite_woman_priest.png'
      ],
      foreign: [
        'generic_steppe_noblewoman.png', 'generic_steppe_noblewoman_elder.png', 'generic_steppe_huntress.png',
        'generic_tibetan_female_chieftain.png', 'generic_southwest_female_chieftain.png',
        'generic_tibetan_chieftain.png', 'generic_southwest_chieftain_envoy.png', 'generic_steppe_scribe_envoy.png',
        'generic_xixia_frontier_officer.png', 'generic_jurchen_lady.png', 'generic_liao_khitan_exile_commander.png',
        '完颜宗弼.png', '完颜宗翰.png', '完颜娄室.png', '耶律余睹.png', '李乾顺.png', '段正严.png'
      ],
      commoner: ['generic_bandit_rebel.png', 'generic_outer_northeast_hunter_chief.png', 'generic_maritime_island_chief_merchant.png']
    },
    tang840: {
      emperor: [], prince: [], consort: [], civil: [], military: [], eunuch: [], religious: [], foreign: [], commoner: []
    },
    tianqi7: {
      emperor: [], prince: [], consort: [], civil: [], military: [], eunuch: [], religious: [], foreign: [], commoner: []
    }
  };

  var TYPES = ['emperor', 'prince', 'consort', 'civil', 'military', 'eunuch', 'religious', 'foreign', 'commoner'];

  // 女性专属文件名特征；用于给「没有 gender 字段」的画像做性别判定。
  var FILENAME_FEMALE = /female|lady|noblewoman|huntress|shamaness|empress|queen|consort|priestess|widow|老妇|妃|皇后|太后|公主|帝姬|夫人|婕妤|贤妃|贵妃|南仙|红玉|孟氏|韦氏|邢氏/;

  // 静态妃子池里点名的画像 = 明确的女性画像，优先于剧本里缺失/错误的 gender 字段。
  var FEMALE_FILES = {};
  Object.keys(STATIC).forEach(function (era) {
    (STATIC[era].consort || []).forEach(function (f) { FEMALE_FILES[pathBase(f)] = true; });
  });
  function pathBase(f) { return String(f || '').split('/').pop(); }

  function txt(v) { return v == null ? '' : String(v); }

  function genderOf(ch) {
    if (!ch) return 'm';
    if (ch.gender === '女' || ch.gender === 'female' || ch.gender === 'f') return 'f';
    if (ch.gender === '男' || ch.gender === 'male' || ch.gender === 'm') return 'm';
    var blob = txt(ch.role) + ' ' + txt(ch.office) + ' ' + txt(ch.title) + ' ' + txt(ch.name) + ' ' + txt(ch.relation) + ' ' + txt(ch.note);
    // relation=妾/妻/后/母/女 等家属条目在 familyMembers 里没有 gender/portrait，必须据此判女
    if (/^(妾|妻|后|皇后|妃|嫔|婕妤|贵人|才人|夫人|女|母|媳|女眷)$/.test(txt(ch.relation))) return 'f';
    if (/妃|皇后|太后|太妃|嫔|婕妤|贵人|才人|夫人|公主|帝姬|哈敦|女巫|女将|女酋|老妇|婆|氏(?:\(|（|$)/.test(blob)) return 'f';
    if (txt(ch.portrait) && (FEMALE_FILES[pathBase(txt(ch.portrait))] || FILENAME_FEMALE.test(txt(ch.portrait)))) return 'f';
    return 'm';
  }

  /** 类型判定：按优先级从上到下，先身份后职业再地域。 */
  function classify(ch) {
    if (!ch) return 'commoner';
    var name = txt(ch.name);
    var role = [ch.role, ch.office, ch.title, ch.occupation, ch.position, ch.identity].map(txt).join(' ');
    var faction = txt(ch.faction || (ch.factionData && ch.factionData.name));
    var blob = role + ' ' + faction + ' ' + name;

    // 帝姬/公主是女眷，不能因为 role 写了「宗室」就进皇子池
    if (genderOf(ch) === 'f' && /帝姬|公主|郡主|县主/.test(blob)) return 'consort';
    // 皇帝：只看本人的名字/身份，不能因为「赵构亲信」「钦宗后」这类关系描述就把别人判成皇帝
    if (/^(赵构|赵桓|赵佶)$/.test(name) || /^(皇帝|天子|帝王|君主)/.test(role)) return 'emperor';
    if (genderOf(ch) !== 'f' && /皇子|太子|皇孙|诸王|宗室|王子|元懿|储君|亲王|郡王/.test(blob)) return 'prince';
    if (/太监|司礼|宦官|内臣|内侍|中官|近侍|东厂/.test(role)) return 'eunuch';
    if (/僧|尼|道长|法师|喇嘛|萨满|祭司|巫师|女巫|方士/.test(role)) return 'religious';
    if (/将军|将领|女将|武将|统制|统兵|节度|招讨|指挥使|镇抚|都统|总管|兵马|边镇|都尉|校尉|防御使|观察使|元帅|万户|那颜|猛安|谋克/.test(blob)) return 'military';
    if (genderOf(ch) === 'f' && /皇后|太后|王后|妃|嫔|婕妤|贵人|才人|夫人|姬|后宫|哈敦|女官|新母/.test(blob)) return 'consort';
    if (/女真|契丹|蒙古|西夏|吐蕃|党项|大理|海外|海岛|南洋|西南|诸部|番邦|外邦|胡|夷|弘吉剌|汪古|乃蛮|克烈|康区|海南|占城/.test(blob)) return 'foreign';
    if (/尚书|侍郎|大学士|学士|御史|给事|知州|通判|宰执|参政|枢密|中书|门下|翰林|秘书|太常|大理寺|卿|丞|郎中|员外|县令|主簿|教授|儒|士人|文臣|文官|谋士|处士|权相|宰相|丞相|执政|主和派|士大夫/.test(blob)) return 'civil';
    return 'commoner';
  }

  function hash(s) {
    var h = 5381, i;
    s = String(s || '');
    for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return h < 0 ? -h : h;
  }

  var state = { era: 'shaosong', charCount: -1, pools: null, portraitGender: {}, builtFrom: 'none' };

  function eraOf(opts) {
    var e = (opts && opts.era) || '';
    if (BASE[e]) return e;
    try {
      var gm = global.GM || {};
      var sid = txt(gm.sid || gm.scenarioId || '');
      var sc = (typeof global.getActiveScenario === 'function') ? global.getActiveScenario() : null;
      var nm = (sc && (sc.name || sc.id || sc.era)) || '';
      var blob = sid + ' ' + nm;
      if (/jianyan|shaosong|1127|宋|绍宋/.test(blob)) return 'shaosong';
      if (/tang840|840|晚唐|唐/.test(blob)) return 'tang840';
      if (/tianqi|1627|明|天启/.test(blob)) return 'tianqi7';
    } catch (_) {}
    return 'shaosong';
  }

  function currentChars() {
    try {
      var gm = global.GM || {};
      if (gm.chars && Array.isArray(gm.chars)) return gm.chars;
      var sc = (typeof global.getActiveScenario === 'function') ? global.getActiveScenario() : null;
      if (sc && Array.isArray(sc.characters)) return sc.characters;
    } catch (_) {}
    return [];
  }

  function baseFor(era) { return BASE[era] || BASE.shaosong; }

  function norm(file, era) {
    if (!file) return '';
    var f = txt(file);
    if (/^(https?:|data:|\/|preview\/|assets\/)/.test(f)) return f;
    if (f.indexOf('portraits/') === 0) return f;
    var base = baseFor(era);
    // generic_* 一律落在 <剧本>/generic/ 子目录；静态清单里只写文件名，这里补齐
    if (/^generic_[^/]+\.png$/.test(f)) return base + 'generic/' + f;
    return base + f;
  }

  function ensureBuilt(era, force) {
    var chars = currentChars();
    if (!force && state.pools && state.era === era && state.charCount === chars.length) return;
    var pools = {}, pg = {};
    TYPES.forEach(function (t) { pools[t] = { f: [], m: [] }; });

    // ① 静态清单
    var st = STATIC[era] || STATIC.shaosong;
    TYPES.forEach(function (t) {
      var list = (st[t] || []).slice();
      list.forEach(function (f) {
        var g = (FEMALE_FILES[pathBase(f)] || FILENAME_FEMALE.test(f)) ? 'f' : 'm';
        pools[t][g].push(norm(f, era));
        if (!pg[norm(f, era)]) pg[norm(f, era)] = g;
      });
    });

    // ② 当前剧本角色表：按类型/性别收集真实 portrait，扩充池；同时统计画像性别归属
    var votes = {};
    chars.forEach(function (c) {
      if (!c || !c.portrait) return;
      var p = norm(c.portrait, era);
      var g = genderOf(c);
      var key = p;
      if (!votes[key]) votes[key] = { f: 0, m: 0 };
      votes[key][g]++;
      var t = classify(c);
      if (pools[t][g].indexOf(p) < 0) pools[t][g].push(p);
    });
    Object.keys(votes).forEach(function (p) {
      var v = votes[p];
      // 静态清单已明确判定的画像（如 邢秉懿.png/吴氏.png），不被剧本里缺失的 gender 字段推翻
      if ((pg[p] === 'f' && v.m > 0 && v.f === 0) || (pg[p] === 'm' && v.f > 0 && v.m === 0)) return;
      // 只要出现过女性且从未被男性使用，就认定为女性画像；反之认定为男性。
      if (v.f > 0 && v.m === 0) pg[p] = 'f';
      else if (v.m > 0 && v.f === 0) pg[p] = 'm';
      else pg[p] = '?'; // 跨性别共用：不能用来校验，取图时按「未知」处理
    });

    // ③ 去重
    TYPES.forEach(function (t) {
      pools[t].f = pools[t].f.filter(function (p, i, a) { return a.indexOf(p) === i; });
      pools[t].m = pools[t].m.filter(function (p, i, a) { return a.indexOf(p) === i; });
    });

    state.pools = pools;
    state.portraitGender = pg;
    state.era = era;
    state.charCount = chars.length;
    state.builtFrom = chars.length ? 'scenario+static' : 'static';
  }

  function findChar(name) {
    if (!name) return null;
    var chars = currentChars();
    for (var i = 0; i < chars.length; i++) {
      if (chars[i] && (chars[i].name === name || chars[i].displayName === name)) return chars[i];
    }
    return null;
  }

  // 按名字回查「带真实画像的同名角色」。剧本里同一人常有两条记录：顶层角色带 portrait/gender，
  // familyMembers 里的家属条目只有 relation 没有画像。右面板 getPeople() 按名字去重后可能留下
  // 家属版本 → 妃子就被当成无名角色乱取池图。这里找到带 portrait 的版本优先用其专属真图。
  function portraitForName(name) {
    if (!name) return '';
    var chars = currentChars();
    var best = '';
    for (var i = 0; i < chars.length; i++) {
      var c = chars[i];
      if (!c || (c.name !== name && c.displayName !== name)) continue;
      var p = txt(c.portrait || c.avatar || c.image || c.img || c.cardPortrait);
      if (p) { best = p; if (genderOf(c) === 'f') break; }
    }
    return best;
  }

  /**
   * 取画像。ch 可以是角色对象，也可以是纯名字字符串。
   * 返回相对 web 根目录的路径；取不到返回 ''（调用方保留原兜底）。
   */
  function pick(ch, opts) {
    if (!ch) return '';
    var era = eraOf(opts);
    ensureBuilt(era, false);
    if (typeof ch === 'string') ch = findChar(ch) || { name: ch };
    var g = genderOf(ch);
    var name = txt(ch.name || ch.displayName);
    var explicit = txt(ch.portrait || ch.avatar || ch.image || ch.img || ch.cardPortrait);
    // 家属条目(relation:妾/妻等)没有画像：按名字回查带 portrait 的同名角色，拿专属真图。
    // 同时用那个角色的 gender 覆盖误判——避免妃子因缺字段被当成男性池。
    if (!explicit && name) {
      var byName = findChar(name);
      var realPortrait = portraitForName(name);
      if (realPortrait) {
        explicit = realPortrait;
        if (byName && byName.portrait === realPortrait && genderOf(byName) === 'f') g = 'f';
      }
    }

    // 显式画像先过性别校验：跨性别/明确反性的画像一律丢弃
    if (explicit) {
      var eg = state.portraitGender[norm(explicit, era)];
      if (!eg || eg === g || eg === '?') return norm(explicit, era);
    }

    var t = classify(ch);
    var arr = (state.pools[t] && state.pools[t][g]) || [];
    if (!arr.length) arr = (state.pools.commoner && state.pools.commoner[g]) || [];
    if (!arr.length) {
      // 极端兜底：从全部已知画像中按性别筛
      arr = Object.keys(state.portraitGender).filter(function (p) { return state.portraitGender[p] === g; });
    }
    if (!arr.length) return '';
    return arr[hash(name + '|' + t + '|' + era) % arr.length];
  }

  /** 同池换一张：img onerror 时用，避免跨剧本目录取到别的朝代/别的性别的图。 */
  function alternate(ch, exclude) {
    if (!ch) return '';
    var era = eraOf();
    ensureBuilt(era, false);
    if (typeof ch === 'string') ch = findChar(ch) || { name: ch };
    var g = genderOf(ch);
    var t = classify(ch);
    var arr = (state.pools[t] && state.pools[t][g]) || [];
    if (!arr.length) return '';
    var start = hash(txt(ch.name) + '|' + t + '|' + era) % arr.length;
    var ex = norm(exclude, era);
    for (var i = 1; i <= arr.length; i++) {
      var p = arr[(start + i) % arr.length];
      if (p !== ex) return p;
    }
    return '';
  }

  function rebuild() { ensureBuilt(eraOf(), true); return state.builtFrom; }

  function debugInfo() {
    ensureBuilt(eraOf(), false);
    var out = { era: state.era, builtFrom: state.builtFrom, charCount: state.charCount, pools: {} };
    TYPES.forEach(function (t) { out.pools[t] = { f: state.pools[t].f.length, m: state.pools[t].m.length }; });
    return out;
  }

  global.TMPortraitPools = {
    pick: pick,
    alternate: alternate,
    classify: classify,
    genderOf: genderOf,
    rebuild: rebuild,
    debugInfo: debugInfo,
    get pools() { return state.pools; },
    get portraitGender() { return state.portraitGender; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
