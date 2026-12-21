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

  // 大众脸总池：按「磁盘上真实存在的 generic/*.png」静态登记（2026-12-21）。
  // 只在兜底时使用，绝不取这里没有的文件——剧本里写了 portrait 但磁盘缺图时
  // 就靠 onerror → genericPick 换到同朝代/同性别/同身份的大众脸，不再露单字。
  var GENERIC = {
    shaosong: {
      emperor: { f: [], m: [] },
      prince: { f: [], m: ['generic/generic_young_noble_male.png'] },
      consort: { f: ['generic/generic_east_asian_foreign_lady.png', 'generic/generic_female_court_01.png', 'generic/generic_female_court_02.png', 'generic/generic_female_court_03.png', 'generic/generic_female_court_04.png', 'generic/generic_female_elder_01.png', 'generic/generic_jurchen_lady.png', 'generic/generic_maritime_island_elite_woman_priest.png', 'generic/generic_song_female_elite.png', 'generic/generic_southwest_female_chieftain.png', 'generic/generic_steppe_huntress.png', 'generic/generic_steppe_noblewoman.png', 'generic/generic_steppe_noblewoman_elder.png', 'generic/generic_steppe_shamaness.png', 'generic/generic_tibetan_female_chieftain.png'], m: [] },
      civil: { f: [], m: ['generic/generic_jin_han_official_defector.png', 'generic/generic_misc_male_official.png', 'generic/generic_silkroad_merchant_official.png', 'generic/generic_song_civil_official.png', 'generic/generic_song_scholar.png'] },
      military: { f: [], m: ['generic/generic_east_asian_foreign_military.png', 'generic/generic_jin_jurchen_commander.png', 'generic/generic_liao_khitan_exile_commander.png', 'generic/generic_maritime_island_warrior.png', 'generic/generic_silkroad_turkic_warrior.png', 'generic/generic_song_field_officer.png', 'generic/generic_song_loyalist_commander.png', 'generic/generic_southwest_warrior_chief.png', 'generic/generic_steppe_warrior_chieftain.png', 'generic/generic_xixia_frontier_officer.png'] },
      eunuch: { f: [], m: ['generic/generic_song_eunuch_attendant.png'] },
      religious: { f: [], m: ['generic/generic_east_asian_foreign_monk.png', 'generic/generic_silkroad_cleric_scholar.png', 'generic/generic_southwest_priest.png', 'generic/generic_steppe_shaman.png', 'generic/generic_tibetan_monk_priest.png'] },
      foreign: { f: [], m: ['generic/generic_east_asian_foreign_civil.png', 'generic/generic_jin_jurchen_noble.png', 'generic/generic_southeast_asian_court_chief.png', 'generic/generic_southwest_chieftain_envoy.png', 'generic/generic_steppe_scribe_envoy.png', 'generic/generic_tibetan_chieftain.png', 'generic/generic_xixia_official.png'] },
      commoner: { f: [], m: ['generic/generic_bandit_rebel.png', 'generic/generic_maritime_island_chief_merchant.png', 'generic/generic_outer_northeast_hunter_chief.png'] }
    },
    tang840: {
      emperor: { f: [], m: [] },
      prince: { f: [], m: [] },
      consort: { f: ['generic/bohai_female_01.png', 'generic/cham_female_01.png', 'generic/forest_female_01.png', 'generic/forest_female_02.png', 'generic/hainan_female_01.png', 'generic/hexi_female_01.png', 'generic/india_female_01.png', 'generic/japan_female_01.png', 'generic/kashmir_female_01.png', 'generic/korea_female_01.png', 'generic/luzon_female_01.png', 'generic/mainland_sea_female_01.png', 'generic/mainland_sea_female_02.png', 'generic/malay_ports_female_01.png', 'generic/nepal_female_01.png', 'generic/north_japan_female_01.png', 'generic/oasis_female_01.png', 'generic/pamir_female_01.png', 'generic/southwest_female_01.png', 'generic/southwest_female_02.png', 'generic/steppe_female_01.png', 'generic/steppe_female_02.png', 'generic/taiwan_female_01.png', 'generic/taiwan_female_02.png', 'generic/tang_common_female_mature_01.png', 'generic/tang_common_female_mature_02.png', 'generic/tang_common_female_young_01.png', 'generic/tang_common_female_young_02.png', 'generic/tibetan_female_01.png'], m: [] },
      civil: { f: [], m: ['generic/tang_civil_old_01.png', 'generic/tang_civil_young_01.png', 'generic/tang_civil_young_02.png'] },
      military: { f: [], m: ['generic/tang_military_mature_01.png', 'generic/tang_military_mature_02.png', 'generic/tang_military_young_01.png', 'generic/tang_military_young_02.png'] },
      eunuch: { f: [], m: [] },
      religious: { f: [], m: [] },
      foreign: { f: [], m: ['generic/bohai_male_01.png', 'generic/bohai_male_02.png', 'generic/cham_male_01.png', 'generic/forest_male_01.png', 'generic/forest_male_02.png', 'generic/hainan_male_01.png', 'generic/hexi_male_01.png', 'generic/india_male_01.png', 'generic/india_male_02.png', 'generic/japan_male_01.png', 'generic/kashmir_male_01.png', 'generic/korea_male_01.png', 'generic/korea_male_02.png', 'generic/luzon_male_01.png', 'generic/north_japan_male_01.png', 'generic/southwest_male_01.png', 'generic/southwest_male_02.png', 'generic/steppe_male_01.png', 'generic/steppe_male_02.png', 'generic/tibetan_male_01.png'] },
      commoner: { f: [], m: ['generic/mainland_sea_male_01.png', 'generic/mainland_sea_male_02.png', 'generic/malay_ports_male_01.png', 'generic/nepal_male_01.png', 'generic/oasis_male_01.png', 'generic/pamir_male_01.png', 'generic/pamir_male_02.png', 'generic/taiwan_male_01.png', 'generic/tang_common_male_01.png', 'generic/tang_common_male_02.png'] }
    },
    tianqi7: {
      emperor: { f: [], m: ['generic/ming-emperor-ai.png', 'generic/user-grid-01-emperor.png'] },
      prince: { f: [], m: [] },
      consort: { f: ['generic/generic-court-woman-01.png', 'generic/generic-court-woman-02.png', 'generic/ming-empress-ai.png'], m: [] },
      civil: { f: [], m: ['generic/generic-ming-civil-official-01.png', 'generic/generic-ming-civil-official-02.png', 'generic/generic-ming-scholar-official-01.png', 'generic/generic-ming-scholar-official-02.png', 'generic/generic-ming-yandang-official-01.png', 'generic/generic-ming-yandang-official-02.png', 'generic/ming-civil-ai.png', 'generic/ming-scholar-ai.png', 'generic/user-grid-02-official.png'] },
      military: { f: [], m: ['generic/generic-ming-general-01.png', 'generic/generic-ming-general-02.png', 'generic/ming-general-ai.png'] },
      eunuch: { f: [], m: ['generic/generic-ming-eunuch-01.png', 'generic/generic-ming-eunuch-02.png', 'generic/ming-eunuch-ai.png'] },
      religious: { f: [], m: [] },
      foreign: { f: [], m: ['generic/generic-european-contact-01.png', 'generic/generic-frontier-foreign-01.png', 'generic/generic-japan-ainu-01.png', 'generic/generic-joseon-court-01.png', 'generic/generic-joseon-court-02.png', 'generic/generic-later-jin-manchu-mongol-01.png', 'generic/generic-later-jin-manchu-mongol-02.png', 'generic/generic-steppe-khan-noble-01.png', 'generic/generic-steppe-khan-noble-02.png'] },
      commoner: { f: [], m: ['generic/generic-maritime-zheng-01.png', 'generic/generic-maritime-zheng-02.png', 'generic/generic-rebel-tusi-bandit-01.png', 'generic/generic-rebel-tusi-bandit-02.png', 'generic/user-generic-01.png', 'generic/user-generic-02.png', 'generic/user-generic-03.png', 'generic/user-generic-04.png', 'generic/user-generic-05.png', 'generic/user-generic-06.png', 'generic/user-generic-07.png', 'generic/user-generic-08.png', 'generic/user-generic-09.png', 'generic/user.png'] }
    }
  };

  // 磁盘上真实存在的立绘清单（相对各剧本 portrait 根目录，逗号分隔）。
  // 剧本里写了 portrait 但文件没跟上的角色，靠它判定「扫不到匹配图」并转大众脸。
  var KNOWN = {
    shaosong: 'generic/generic_bandit_rebel.png,generic/generic_east_asian_foreign_civil.png,generic/generic_east_asian_foreign_lady.png,generic/generic_east_asian_foreign_military.png,generic/generic_east_asian_foreign_monk.png,generic/generic_female_court_01.png,generic/generic_female_court_02.png,generic/generic_female_court_03.png,generic/generic_female_court_04.png,generic/generic_female_elder_01.png,generic/generic_jin_han_official_defector.png,generic/generic_jin_jurchen_commander.png,generic/generic_jin_jurchen_noble.png,generic/generic_jurchen_lady.png,generic/generic_liao_khitan_exile_commander.png,generic/generic_maritime_island_chief_merchant.png,generic/generic_maritime_island_elite_woman_priest.png,generic/generic_maritime_island_warrior.png,generic/generic_misc_male_official.png,generic/generic_outer_northeast_hunter_chief.png,generic/generic_silkroad_cleric_scholar.png,generic/generic_silkroad_merchant_official.png,generic/generic_silkroad_turkic_warrior.png,generic/generic_song_civil_official.png,generic/generic_song_eunuch_attendant.png,generic/generic_song_female_elite.png,generic/generic_song_field_officer.png,generic/generic_song_loyalist_commander.png,generic/generic_song_scholar.png,generic/generic_southeast_asian_court_chief.png,generic/generic_southwest_chieftain_envoy.png,generic/generic_southwest_female_chieftain.png,generic/generic_southwest_priest.png,generic/generic_southwest_warrior_chief.png,generic/generic_steppe_huntress.png,generic/generic_steppe_noblewoman.png,generic/generic_steppe_noblewoman_elder.png,generic/generic_steppe_scribe_envoy.png,generic/generic_steppe_shaman.png,generic/generic_steppe_shamaness.png,generic/generic_steppe_warrior_chieftain.png,generic/generic_tibetan_chieftain.png,generic/generic_tibetan_female_chieftain.png,generic/generic_tibetan_monk_priest.png,generic/generic_xixia_frontier_officer.png,generic/generic_xixia_official.png,generic/generic_young_noble_male.png,任得敬.png,俺巴孩.png,傅亮.png,关师古.png,刘光世.png,刘庆覃.png,刘晏.png,刘正彦.png,刘豫.png,刘锜.png,刘锡.png,卢法原.png,卢益.png,叶梦得.png,吕好问.png,吕颐浩.png,吴氏.png,吴玠.png,周望.png,呼延通.png,唐悫.png,唐重.png,妙清.png,姚端.png,姚鹏.png,孙昭远.png,孙竢.png,孟忠厚.png,孟皇后.png,完颜吴乞买.png,完颜娄室.png,完颜宗弼.png,完颜宗望.png,完颜宗翰.png,完颜宗辅.png,完颜希尹.png,完颜拔离速.png,完颜挞懒.png,完颜斜也.png,完颜杲(撒离喝).png,完颜活女.png,完颜蒲鲁虎.png,完颜银术可.png,完颜阇母.png,宗泽.png,富直柔.png,察哥.png,岳飞.png,巨师古.png,席贡.png,平忠盛.png,庞荣.png,康履.png,张中孚.png,张九成.png,张俊.png,张孝纯.png,张宪.png,张悫.png,张所.png,张氏(婕妤).png,张浚.png,张深.png,张邦昌.png,徐庆.png,忽图剌.png,把儿坛.png,折可求.png,折彦质.png,斡道冲.png,时立爱.png,曲端.png,曾孝序.png,曾开.png,朱凤英.png,朱松.png,朱琏.png,朱胜非.png,李乾顺.png,李仁忠.png,李仁礼.png,李彦仙.png,李横.png,李纲.png,杜充.png,杨惟忠.png,杨政.png,杨时.png,杨沂中.png,林景默.png,柔福帝姬.png,梁红玉.png,段正严.png,汪伯彦.png,洪皓.png,源为义.png,滕康.png,潘贤妃.png,牛皋.png,王似.png,王庶.png,王彦.png,王时雍.png,王楷.png,王渊.png,王贵.png,秦桧.png,耶律余睹.png,耶律南仙.png,胡安国.png,胡闳休.png,苗傅.png,范致虚.png,萧合达.png,萧庆.png,萧查剌阿不.png,萧特谋.png,萧高六.png,董先.png,蔡松年.png,解元.png,许翰.png,贡噶宁布.png,赵令畤.png,赵佶.png,赵哲.png,赵明诚.png,赵构.png,赵桓.png,赵榛.png,赵点.png,赵谌.png,赵鼎.png,路允迪.png,邢秉懿.png,郑知常.png,郝晸.png,郭浩.png,金富仪.png,金富轼.png,陈与义.png,陈规.png,韦氏.png,韩世忠.png,韩企先.png,韩昉.png,韩肖胄.png,颜岐.png,高令则.png,高庆裔.png,高桢.png,高量成.png,黄潜善.png,黎伯玉.png',
    tang840: 'bespoke/char-06a3eee7ef2b.png,bespoke/char-09252e4fa61c.png,bespoke/char-09a2964a484b.png,bespoke/char-0d2c834ecefd.png,bespoke/char-0e9fcb9e8981.png,bespoke/char-0f13a4f810fe.png,bespoke/char-1160b59f553c.png,bespoke/char-1239346ee3cb.png,bespoke/char-153d35e048eb.png,bespoke/char-1b0e1b232a58.png,bespoke/char-1b4493a80c31.png,bespoke/char-1b9a0a3a8851.png,bespoke/char-1d09b3c30916.png,bespoke/char-1d3bed0016f2.png,bespoke/char-257d1272a490.png,bespoke/char-27e1c2527bdf.png,bespoke/char-2b8ba60d788e.png,bespoke/char-2bf08096d186.png,bespoke/char-48a7a883d938.png,bespoke/char-4db0d950f314.png,bespoke/char-51aacf22a7cc.png,bespoke/char-520672923626.png,bespoke/char-535ea9c19b97.png,bespoke/char-583b00e6c127.png,bespoke/char-5ff27e4a1474.png,bespoke/char-637383efcc4f.png,bespoke/char-688218650cbf.png,bespoke/char-69121e496591.png,bespoke/char-6a2dab98e766.png,bespoke/char-6dc868d558aa.png,bespoke/char-741889c87528.png,bespoke/char-7777c2a2e28a.png,bespoke/char-7a96fa5c2613.png,bespoke/char-7cbde09ac245.png,bespoke/char-8c0945ba0b6c.png,bespoke/char-8d675016b30a.png,bespoke/char-90a691a38ce7.png,bespoke/char-98d3d3a85799.png,bespoke/char-9a747f5c8d41.png,bespoke/char-9b08b089249a.png,bespoke/char-a494122c6a4b.png,bespoke/char-a4b634810ee8.png,bespoke/char-a557fdeaa135.png,bespoke/char-aa44d6e75381.png,bespoke/char-abecc0f38e0c.png,bespoke/char-ad2ce35dd501.png,bespoke/char-ae4ab71232d5.png,bespoke/char-b623ecee2419.png,bespoke/char-bd607a63ba79.png,bespoke/char-bea19e071c59.png,bespoke/char-c280bfadc208.png,bespoke/char-c4e575644b83.png,bespoke/char-c52f336d4ff1.png,bespoke/char-c8133cd00c74.png,bespoke/char-ca29d914f13a.png,bespoke/char-cc286b8e50dd.png,bespoke/char-ccd637bf92c3.png,bespoke/char-cde182b3c522.png,bespoke/char-d6aac031740b.png,bespoke/char-d722b35a9f02.png,bespoke/char-dd7e7eab9343.png,bespoke/char-ddce57d3a48e.png,bespoke/char-de20cd2e9cf8.png,bespoke/char-de2ade080f36.png,bespoke/char-df6a6dbb83d0.png,bespoke/char-e0aa358a5382.png,bespoke/char-e5ed99b81551.png,bespoke/char-e6445e2e0cd8.png,bespoke/char-e75f49d9605e.png,bespoke/char-eb4d917d249c.png,bespoke/char-ebd4e79ae231.png,bespoke/char-ed1aa4a090e0.png,bespoke/char-eee274437a62.png,bespoke/char-efa9fdc6e1e4.png,bespoke/char-f289fdad7d0e.png,bespoke/char-f48749d0f1cf.png,bespoke/char-f66c94d9050d.png,bespoke/char-fa56fad119b5.png,bespoke/char-fe140db0ded6.png,bespoke/char-fe7373960a70.png,bespoke/char-silla-gyeongeung-840.png,bespoke/char-v15-b68648b92feb.png,bespoke/char-v15-e6a49034ec70.png,bespoke/char-v17-0f04c4cb6390.png,bespoke/char-v17-5ebe3a5e81a3.png,bespoke/char-v17-658ac4c711de.png,bespoke/char-v17-89daada97a33.png,bespoke/char-v17-98dd683de2e0.png,bespoke/char-v17-9ea88d4c5613.png,bespoke/char-v17-b2df2bf6ef65.png,bespoke/char-v17-ee9d0da0aa08.png,bespoke/char-v17-fc4850f23bad.png,generic/bohai_female_01.png,generic/bohai_male_01.png,generic/bohai_male_02.png,generic/cham_female_01.png,generic/cham_male_01.png,generic/forest_female_01.png,generic/forest_female_02.png,generic/forest_male_01.png,generic/forest_male_02.png,generic/hainan_female_01.png,generic/hainan_male_01.png,generic/hexi_female_01.png,generic/hexi_male_01.png,generic/india_female_01.png,generic/india_male_01.png,generic/india_male_02.png,generic/japan_female_01.png,generic/japan_male_01.png,generic/kashmir_female_01.png,generic/kashmir_male_01.png,generic/korea_female_01.png,generic/korea_male_01.png,generic/korea_male_02.png,generic/luzon_female_01.png,generic/luzon_male_01.png,generic/mainland_sea_female_01.png,generic/mainland_sea_female_02.png,generic/mainland_sea_male_01.png,generic/mainland_sea_male_02.png,generic/malay_ports_female_01.png,generic/malay_ports_male_01.png,generic/nepal_female_01.png,generic/nepal_male_01.png,generic/north_japan_female_01.png,generic/north_japan_male_01.png,generic/oasis_female_01.png,generic/oasis_male_01.png,generic/pamir_female_01.png,generic/pamir_male_01.png,generic/pamir_male_02.png,generic/southwest_female_01.png,generic/southwest_female_02.png,generic/southwest_male_01.png,generic/southwest_male_02.png,generic/steppe_female_01.png,generic/steppe_female_02.png,generic/steppe_male_01.png,generic/steppe_male_02.png,generic/taiwan_female_01.png,generic/taiwan_female_02.png,generic/taiwan_male_01.png,generic/tang_civil_old_01.png,generic/tang_civil_young_01.png,generic/tang_civil_young_02.png,generic/tang_common_female_mature_01.png,generic/tang_common_female_mature_02.png,generic/tang_common_female_young_01.png,generic/tang_common_female_young_02.png,generic/tang_common_male_01.png,generic/tang_common_male_02.png,generic/tang_military_mature_01.png,generic/tang_military_mature_02.png,generic/tang_military_young_01.png,generic/tang_military_young_02.png,generic/tibetan_female_01.png,generic/tibetan_male_01.png',
    tianqi7: 'generic/generic-court-woman-01.png,generic/generic-court-woman-02.png,generic/generic-european-contact-01.png,generic/generic-frontier-foreign-01.png,generic/generic-japan-ainu-01.png,generic/generic-joseon-court-01.png,generic/generic-joseon-court-02.png,generic/generic-later-jin-manchu-mongol-01.png,generic/generic-later-jin-manchu-mongol-02.png,generic/generic-maritime-zheng-01.png,generic/generic-maritime-zheng-02.png,generic/generic-ming-civil-official-01.png,generic/generic-ming-civil-official-02.png,generic/generic-ming-eunuch-01.png,generic/generic-ming-eunuch-02.png,generic/generic-ming-general-01.png,generic/generic-ming-general-02.png,generic/generic-ming-scholar-official-01.png,generic/generic-ming-scholar-official-02.png,generic/generic-ming-yandang-official-01.png,generic/generic-ming-yandang-official-02.png,generic/generic-rebel-tusi-bandit-01.png,generic/generic-rebel-tusi-bandit-02.png,generic/generic-steppe-khan-noble-01.png,generic/generic-steppe-khan-noble-02.png,generic/ming-civil-ai.png,generic/ming-emperor-ai.png,generic/ming-empress-ai.png,generic/ming-eunuch-ai.png,generic/ming-general-ai.png,generic/ming-scholar-ai.png,generic/user-generic-01.png,generic/user-generic-02.png,generic/user-generic-03.png,generic/user-generic-04.png,generic/user-generic-05.png,generic/user-generic-06.png,generic/user-generic-07.png,generic/user-generic-08.png,generic/user-generic-09.png,generic/user-grid-01-emperor.png,generic/user-grid-02-official.png,generic/user.png,仁祖李倧.png,代善.png,佟养性.png,侯世禄.png,冯铨.png,刘诏.png,刘鸿训.png,单明诩.png,卢象升.png,吴三桂.png,周应秋.png,周延儒.png,周皇后.png,哲哲.png,囊囊太后.png,多尔衮.png,多铎.png,奢崇明.png,姚宗文.png,孙承宗.png,宁完我.png,客氏.png,尹同皋.png,崇祯.png,崔呈秀.png,布木布泰.png,张延登.png,张懿安.png,张献忠.png,张瑞图.png,张鹤鸣.png,徐光启.png,成基命.png,施凤来.png,春日局.png,曹变蛟.png,曹文诏.png,朱一冯.png,朱梅.png,朱由检.png,李养正.png,李国普.png,李待问.png,李标.png,李永芳.png,李永贞.png,李精白.png,李自成.png,李选侍.png,李逢节.png,杜文焕.png,来宗道.png,杨所修.png,杨邦宪.png,杨鹤.png,林丹汗.png,林尧俞.png,武之望.png,毕自严.png,毛一鹭.png,毛文龙.png,洪承畴.png,济尔哈朗.png,海兰珠.png,涂文辅.png,渠家祯.png,温体仁.png,满桂.png,潘汝桢.png,牟志夔.png,王体乾.png,王嘉胤.png,王在晋.png,王尊德.png,田尔耕.png,田川松.png,田贵妃.png,皇太极.png,祖大寿.png,秦良玉.png,胡廷宴.png,苏泰太后.png,范文程.png,莽古尔泰.png,薛凤翔.png,薛贞.png,袁崇焕.png,袁贵妃.png,许显纯.png,谢存仁.png,豪格.png,赵率教.png,郑芝龙.png,郭允厚.png,郭增光.png,钱龙锡.png,阎鸣泰.png,阿敏.png,阿济格.png,陈新甲.png,韩爌.png,高迎祥.png,魏忠贤.png,黄立极.png'
  };
  var KNOWN_SET = {};
  Object.keys(KNOWN).forEach(function (e) {
    KNOWN_SET[e] = {};
    String(KNOWN[e]).split(',').forEach(function (f) { if (f) KNOWN_SET[e][f] = true; });
  });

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
    // 兼容旧调用方传的 song/tang/ming 标签，直接映射到三套图集目录。
    if (e === 'song') e = 'shaosong';
    else if (e === 'tang') e = 'tang840';
    else if (e === 'ming') e = 'tianqi7';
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

  // 剧本里写了 portrait 但文件没进包时判为「扫不到匹配图」；外部源（工坊包/CDN）不校验。
  function isKnown(file, era) {
    var f = txt(file);
    if (!f) return false;
    if (/^(https?:|data:|\/|preview\/)/.test(f)) return true;
    var base = baseFor(era);
    if (f.indexOf(base) === 0) f = f.slice(base.length);
    return !!(KNOWN_SET[era] && KNOWN_SET[era][f]);
  }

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
      if (!isKnown(p, era)) return; // 缺图不进池，避免兜底又拿到同一个空图片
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

    // 显式画像先过「磁盘上真有这张图」+ 性别校验；缺图/跨性别一律丢弃，转类型池。
    if (explicit) {
      var ep = norm(explicit, era);
      if (isKnown(ep, era)) {
        var eg = state.portraitGender[ep];
        if (!eg || eg === g || eg === '?') return ep;
      }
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

  /**
   * 只从「磁盘真实存在」的大众脸里按 朝代 + 身份 + 性别 + 名字哈希 取一张。
   * exclude 是上一张加载失败的 src，onerror 连败时逐步换图，不会死循环。
   */
  function genericPick(ch, opts, exclude) {
    var era = eraOf(opts);
    if (typeof ch === 'string') ch = findChar(ch) || { name: ch };
    var g = genderOf(ch);
    var t = classify(ch);
    var pool = GENERIC[era] || GENERIC.shaosong;
    var order = [t];
    if (t !== 'commoner') order.push('commoner');
    var seen = {}, candidates = [];
    order.forEach(function (k) {
      var arr = (pool[k] && pool[k][g]) || [];
      arr.forEach(function (f) {
        var p = BASE[era] + f;
        if (!seen[p]) { seen[p] = 1; candidates.push(p); }
      });
    });
    if (!candidates.length) {
      TYPES.forEach(function (k) {
        var arr = (pool[k] && pool[k][g]) || [];
        arr.forEach(function (f) {
          var p = BASE[era] + f;
          if (!seen[p]) { seen[p] = 1; candidates.push(p); }
        });
      });
    }
    if (!candidates.length) return '';
    var tried = (Array.isArray(exclude) ? exclude : [exclude]).map(function (x) { return norm(x, era); });
    var start = hash(txt(ch && (ch.name || ch.displayName)) + '|' + t + '|' + era) % candidates.length;
    for (var i = 0; i < candidates.length; i++) {
      var p = candidates[(start + i) % candidates.length];
      if (tried.indexOf(p) < 0) return p;
    }
    return '';
  }

  /** 统一取图：先走分池（含专属真图），分池取不到再落到大众脸。 */
  function resolve(ch, opts) {
    var p = pick(ch, opts);
    if (!p || !isKnown(p, eraOf(opts))) return genericPick(ch, opts);
    return p;
  }

  /**
   * img onerror 统一兜底：换成同身份/同性别的大众脸；全都失败才隐藏露首字。
   * ch 可传角色对象或名字；没传时读 data-char / data-nm。
   */
  function onError(img, ch, opts) {
    if (!img) return false;
    var name = (typeof ch === 'string') ? ch
      : ((img.getAttribute && (img.getAttribute('data-char') || img.getAttribute('data-nm'))) || '');
    var who = (ch && typeof ch === 'object') ? ch : (findChar(name) || { name: name });
    var failed = img.getAttribute('src') || '';
    var tried = String(img.getAttribute('data-portrait-tried') || '').split(',').filter(function (x) { return !!x; });
    if (tried.indexOf(failed) < 0) tried.push(failed);
    img.setAttribute('data-portrait-tried', tried.join(','));
    var next = genericPick(who, opts, tried);
    if (!next && name) next = genericPick({ name: name, gender: who.gender }, opts, tried);
    if (!next) {
      img.style.display = 'none';
      return false;
    }
    img.setAttribute('src', next);
    return true;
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
    resolve: resolve,
    genericPick: genericPick,
    onError: onError,
    alternate: alternate,
    classify: classify,
    genderOf: genderOf,
    rebuild: rebuild,
    debugInfo: debugInfo,
    get pools() { return state.pools; },
    get portraitGender() { return state.portraitGender; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
