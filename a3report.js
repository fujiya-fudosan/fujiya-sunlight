// A3横1枚の資料「日当たりと住まいにかかるお金のシミュレーション」を作る（計算とHTML）。
// 画面の操作には関わらない純粋な関数だけを置く（node でテストできるように）。

/** 修繕の単価の初期値（当社が取った2026年の外壁塗装の見積もりから） */
export const A3_UNIT = {
  scaf: 700, // 足場（養生ネット含む）円/㎡
  scaf3: 250, // 3階建ての足場追加 円/㎡
  guard: 0, // 防護管 1式（初期値0円。必要なときは単価の欄で入れる）
  board: 0, // 目隠しボード 1式（初期値0円）
  road: 40000, // 道路使用許可 1式
  man: 20000, // ガードマン 円/人
  roofScaf: 700, // 屋根足場 円/㎡
  wash: 250, // 高圧洗浄 円/㎡
  wall: 5200, // 外壁塗装（水性無機）円/㎡
  roof: 5200, // 屋根塗装（タスペーサー含む）円/㎡
  seal: 1200, // シーリング打替え 円/m
  jointPerM2: 1.46, // 外壁の目地の長さ m/㎡（見積もり：外壁173.2㎡に目地252.8m）
  bal: 8800, // バルコニー・屋上の防水円/㎡
  waste: 40000, // 産業廃棄物処理 1式
  keihi: 10, // 諸経費 %
  roofCover: 14000, // 屋根カバー工法（ガルバリウム鋼板・ルーフィング込み）円/㎡（相場から出した仮の単価。30坪で総額 約123万円）
  roofReplace: 20000, // 屋根葺き替え（既存の撤去・処分、防水シートの張り替え込み）円/㎡（仮。30坪で総額 約169万円）
  wallCover: 14000, // 外壁カバー工法（金属サイディング）円/㎡（仮。30坪で総額 約262万円）
  wallReplace: 20000, // 外壁張り替え（既存の撤去・処分、防水シートの張り替え込み）円/㎡（仮。30坪で総額 約367万円）
  kitchen: 1000000, // キッチンの交換（築20年ごと）
  bath: 1500000, // 浴室（ユニットバス）の交換（築20年ごと）
  senmen: 150000, // 洗面化粧台の交換（築15年ごと）
  toilet: 100000, // トイレの交換 1台（築15年ごと）
  kitchenCyc: 20, bathCyc: 20, senmenCyc: 15, toiletCyc: 15, waterCyc: 15, // 交換の周期（年）
  gas: 200000, // ガス給湯器の交換
  eco: 400000, // エコキュートの交換
  wallSpecial: 6500, // 光セラなどの再塗装（セラミック・光触媒サイディング用の専用下塗り＋上塗り）円/㎡（仮）
  plasterPatch: 1200, // スイス漆喰の簡易補修（汚れ・ひび割れのある面だけ漆喰塗料で直す費用を外壁全体の面積にならした値）円/㎡（仮）
  plasterCoat: 8000, // スイス漆喰の塗り替え（全面に塗り重ね）円/㎡（仮）
  ac: 150000, acCyc: 14, // エアコンの買い替え 1台（仮）・周期（年。内閣府 消費動向調査の平均使用年数 約14年）
  ant: 150000, antCyc: 5, // 防蟻処理（床下の薬剤散布）1回の金額（仮）・周期（年）
};
export const A3_CYCLE = 15; // 給湯器の交換の周期（年）・外装の初期値
// 外壁材・屋根材ごとのメンテナンスの周期（当社の設定。単価の欄で直せる）。paint：塗装するか、seal：外壁の目地のシーリングがあるか
export const WALL_MAT = {
  siding: { name: '窯業系サイディング（釘留め・親水コート14mmなど）', cyc: 15, paint: true, seal: true, renew: { age: 30, to: 'metal' } },
  // KMEWのメンテナンス資料の時期をもとにした当社の目安。first：張ってから初めての塗装の年、gap：更新までこの年数以内なら塗装しない
  sinsui16: { name: '窯業系サイディング 親水コート15・16mm（金具留め）', first: 15, cyc: 10, gap: 4, paint: true, seal: true, renew: { age: 30, to: 'metal' } },
  power: { name: '窯業系サイディング 親水パワーコート16・18mm', first: 18, cyc: 10, gap: 4, paint: true, seal: true, renew: { age: 30, to: 'metal' } },
  // 光セラ：初めの塗装は30年目に専用の下塗りで（special）。それまでは15年目にシーリングだけ（高耐久シーリングなら不要）。その後は15年ごとに塗装
  hikari: { name: '窯業系サイディング 光セラ（15・16・18mm）', first: 30, cyc: 15, sealOnly: 15, special: true, paint: true, seal: true },
  metal: { name: '金属系サイディング（ガルバリウム鋼板）', cyc: 20, paint: true, seal: false }, // 板どうしは嵌合で、シーリングは窓まわりだけ
  nuri: { name: '塗り壁（モルタル・左官仕上げ）', cyc: 12, paint: true, seal: false },
  tile: { name: 'タイル', cyc: 15, paint: false, seal: true },
  swiss: { name: 'スイス漆喰（モルタル下地）', cyc: 15, paint: true, seal: false, alt: true }, // alt：15年ごとに簡易補修と塗り替えを交互に（15年 簡易補修・30年 塗り替え・45年 簡易補修）
};
export const ROOF_MAT = {
  slate: { name: '化粧スレート', cyc: 15, paint: true, renew: { age: 30, to: 'galva' } },
  galva: { name: 'ガルバリウム鋼板', cyc: 30, paint: true, renew: { age: 30, to: 'galva' } }, // 葺いてから30年で更新（葺き替え・カバー工法。塗装はせずに更新。当社の目安）
  galvaHi: { name: 'ガルバリウム鋼板（高耐久の防水シート・更新なし）', cyc: 30, paint: true }, // 高性能仕様：防水シートは80年耐久を想定。30年ごとに塗装だけ、葺き替え・カバー工法は入れない
};
export const RENEW_NAME = { cover: ['カバー工法', 'カバー工法'], replace: ['張り替え', '葺き替え'] }; // [外壁, 屋根]
const ALIGN = 3; // 片方の工事のときに、もう片方も周期まで3年以内ならまとめて行う
export const A3_YEARS = 50; // グラフと表はここまで出す（合計は35年・50年）。修繕・交換は「購入から◯年後」で数え、費用は次の1年（◯＋1年目）に入れる。50年後の工事は51年目になるので入らない。どの物件も同じ条件
export const A3_CHART_MAX = 4e7; // 累計のグラフの縦軸の上限（円）。全物件共通
export const A3_MID = 35; // 途中の合計も出す年数
// 地震保険の基本料率（保険金額1,000万円・1年あたり、東京都。財務省「地震保険の基本料率」令和4年10月1日以降）
export const QUAKE_RATE = { i: 27500, ro: 41100 };
export const QUAKE_DISC = { menshin: ['免震建築物割引', 0.5], g3: ['耐震等級割引（等級3）', 0.5], g2: ['耐震等級割引（等級2）', 0.3], g1: ['耐震等級割引（等級1）', 0.1], shindan: ['耐震診断割引', 0.1], year: ['建築年割引', 0.1] };

/** 購入時の築年数 age0、前回の実施（築年数）last から、購入後の何年目の費用になるかの一覧（周期を過ぎていれば1年目＝購入後すぐ。◯年後の工事は◯＋1年目） */
export function dueYears(age0, last, cyc = A3_CYCLE, Y = A3_YEARS) {
  const ys = []; let d = (last ?? 0) + cyc;
  for (let k = 0; k < 20; k++) {
    const n = Math.max(0, d - age0); // 購入から n 年後
    if (n + 1 > Y) break;
    ys.push(n + 1); d = age0 + n + cyc;
  }
  return ys;
}
/** 木造の建物の評価額の残る割合（築年数で下がり、2割で止まる簡略化） */
// ---------- 固定資産税・都市計画税（当社の資金計画シミュレーションと同じ計算。東京23区） ----------
// 木造の建物：評価額＝延床面積×145,000円×木造の経年減点補正率（経過年数＝築年数、1,000円未満切り上げ）。予算割れしないよう高めの単価
export const WOOD_UNIT = 145000; // 中古（資金計画シミュレーションと同じ）
export const NEW_UNIT = 107000; // 新築（資金計画シミュレーションと同じ：建物面積×107,000円）
const WOOD_RATE = [0.80, 0.75, 0.70, 0.67, 0.64, 0.62, 0.59, 0.56, 0.53, 0.50, 0.48, 0.45, 0.42, 0.39, 0.37, 0.34, 0.32, 0.30, 0.28, 0.25, 0.24, 0.24, 0.23, 0.22, 0.21, 0.21];
export const woodRate = (age) => (age >= 1 && age <= 26 ? WOOD_RATE[age - 1] : age < 1 ? WOOD_RATE[0] : 0.20);
// マンションの建物の評価額（当社の資金計画シミュレーションと同じ）：課税床面積×200,000円×マンション（RC・SRC）の補正率
// 補正率：築1年 0.8000 → 築10年 0.6386 → 築60年以上 0.2000（その間は直線）
export const RC_UNIT = 200000;
export const rcRate = (age) => { const a = Math.max(1, age); return Math.round((a <= 10 ? 0.8 - ((0.8 - 0.6386) * (a - 1)) / 9 : a < 60 ? 0.6386 - ((0.6386 - 0.2) * (a - 10)) / 50 : 0.2) * 10000) / 10000; };
// マンションの火災・地震保険（各5年）＋家財保険（当社の資金計画シミュレーションと同じ）：専有面積×3,000円（新耐震）／3,500円（旧耐震：昭和56年5月以前の新築）。1年あたりは5で割る
export const MM_INS5 = { shin: 3000, kyu: 3500 };
// 一戸建ての火災・地震保険（各5年）＋家財保険（当社の資金計画シミュレーションと同じ）：建物面積×4,500円。1年あたりは5で割る
export const HOUSE_INS5 = 4500;
const ce100 = (v) => 100 * Math.ceil(Math.round(v) / 100); // 資金計画シミュレーションと同じ（100円未満切り上げ）
/** 土地：小規模住宅用地（200㎡まで）固定1/6・都計1/3、それを超える部分は固定1/3・都計2/3。23区は小規模住宅用地の都市計画税をさらに1/2 */
export function landTaxOf(val, area) {
  const a = area > 0 ? area : 200, small = Math.min(1, 200 / a), big = 1 - small;
  const fix = val * small / 6 * 0.014 + val * big / 3 * 0.014;
  const city = val * small / 3 * 0.5 * 0.003 + val * big * 2 / 3 * 0.003;
  return ce100(fix + city);
}
/** 建物：評価額×1.4%（新築の減額期間は120㎡までの部分を1/2）＋評価額×0.3% */
export function bldTaxOf(v, half, fa) {
  const share = half ? Math.min(1, 120 / Math.max(fa || 120, 1)) : 0;
  return ce100(v * 0.014 * (1 - share / 2) + v * 0.003);
}

// 住宅ローン減税（令和8〜12年入居。財務省・国交省の令和8年度税制改正の概要）：[借入限度額（万円）, 子育て世帯・若者夫婦世帯の限度額, 控除期間（年）]
export const LOAN_TAX = {
  new: { nintei: [4500, 5000, 13], zeh: [3500, 4500, 13], sho: [2000, 3000, 13], other: [0, 0, 0] },
  used: { nintei: [3500, 4500, 13], zeh: [3500, 4500, 13], sho: [2000, 3000, 13], other: [2000, 2000, 10] },
};
export const LOAN_CAT = { nintei: '認定住宅（長期優良・低炭素）', zeh: 'ZEH水準省エネ住宅', sho: '省エネ基準適合住宅', other: 'その他の住宅' };
/** 住宅ローン（元利均等・ボーナス払いなし）：年ごとの利息と年末の残高、住宅ローン減税（年末残高×0.7%、限度額まで） */
export function loanOf(L, Y = A3_YEARS) {
  const P = Math.max(0, L?.amount || 0), n = Math.max(1, Math.round((L?.years || 35) * 12)), r = Math.max(0, L?.rate || 0) / 100 / 12;
  const pay = P ? (r ? (P * r) / (1 - (1 + r) ** -n) : P / n) : 0;
  const interest = new Array(Y).fill(0), deduct = new Array(Y).fill(0);
  const tb = (LOAN_TAX[L?.used ? 'used' : 'new'] || {})[L?.cat] || [0, 0, 0], lim = (L?.kosodate ? tb[1] : tb[0]) * 10000, dy = tb[2];
  let bal = P;
  for (let k = 0; k < n && bal > 0.5; k++) { const it = bal * r; if (k < Y * 12) interest[Math.floor(k / 12)] += it; bal -= pay - it; /* 計算の年数（Y年）より後の利息は数えない */ if (k % 12 === 11) { const y = Math.floor(k / 12); if (y < dy && y < Y) deduct[y] = Math.round(Math.min(Math.max(bal, 0), lim) * 0.007); } }
  return { P, pay: Math.round(pay), n, total: Math.round(pay * n), interest: interest.map(Math.round), deduct, lim, dy, rate: L?.rate || 0, years: n / 12, cat: L?.cat, kosodate: !!L?.kosodate, used: !!L?.used };
}

/** 修繕の項目（数量×単価） */
/** 工事の項目。part：'c'（足場などの共通）・'w'（外壁）・'r'（屋根）、act：'paint'（塗装など）・'renew'（カバー工法・張り替え） */
export function partItems(q, u, opt, part, matKey, act) {
  const roofFlat = !q.sloped, method = opt.renewMethod === 'replace' ? 'replace' : 'cover';
  const it = [];
  if (part === 'c') {
    const scaf = (q.perim + 8) * (q.eave + 1);
    it.push(['足場（養生ネット含む）', '（外周＋8m）×（軒高＋1m）', scaf, '㎡', u.scaf]);
    if (q.floors >= 3) it.push(['3階建ての足場追加', '足場と同じ面積', scaf, '㎡', u.scaf3]);
    if (u.guard + u.board > 0) it.push(['防護管・目隠しボード', '1式ずつ', 2, '式', (u.guard + u.board) / 2]); // 両方0円なら行を出さない
    if (opt.road && opt.men > 0) it.push(['道路使用許可・ガードマン', `許可1式＋ガードマン${opt.men}人`, 1, '式', u.road + u.man * opt.men]);
    else if (opt.road) it.push(['道路使用許可', '1式', 1, '式', u.road]);
    else if (opt.men > 0) it.push(['ガードマン', `${opt.men}人`, opt.men, '人', u.man]);
    it.push(['産業廃棄物処理', '1式', 1, '式', u.waste]);
  } else if (part === 'w') {
    const wm = WALL_MAT[matKey] || WALL_MAT.siding;
    if (act === 'renew') {
      it.push([`外壁の${RENEW_NAME[method][0]}（金属サイディング）`, `外壁の面積${method === 'replace' ? '（既存の撤去・処分、防水シートの張り替え込み）' : ''}`, q.wall, '㎡', method === 'replace' ? u.wallReplace : u.wallCover]);
      it.push(['シーリング打替え', '窓まわり', q.winPerim, 'm', u.seal]);
    } else if (act === 'seal') { // シーリングだけ打ち替える回（外壁の塗装はしない）
      it.push(['シーリング打替え', `目地（外壁×${u.jointPerM2}m/㎡）＋窓まわり＋出隅入隅`, q.wall * u.jointPerM2 + q.corner + q.winPerim, 'm', u.seal]);
    } else if (act === 'paintS') { // 光セラなど：専用の下塗りで再塗装
      it.push(['高圧洗浄（外壁）', '外壁の面積', q.wall, '㎡', u.wash]);
      it.push(['外壁塗装（専用下塗り＋上塗り）', 'セラミック・光触媒サイディング用。外壁の面積', q.wall, '㎡', u.wallSpecial ?? A3_UNIT.wallSpecial]);
      it.push(['シーリング打替え', `目地（外壁×${u.jointPerM2}m/㎡）＋窓まわり＋出隅入隅`, q.wall * u.jointPerM2 + q.corner + q.winPerim, 'm', u.seal]);
    } else if (wm.alt) { // スイス漆喰：高圧洗浄はしない（漆喰を傷めるため）
      if (act === 'patch') it.push(['外壁の簡易補修（漆喰）', 'ひび割れ・汚れの補修＋漆喰塗料。外壁の面積', q.wall, '㎡', u.plasterPatch ?? A3_UNIT.plasterPatch]);
      else it.push(['外壁の塗り替え（漆喰）', '全面に塗り重ね。外壁の面積', q.wall, '㎡', u.plasterCoat ?? A3_UNIT.plasterCoat]);
      it.push(['シーリング打替え', '窓まわり', q.winPerim, 'm', u.seal]);
    } else {
      it.push(['高圧洗浄（外壁）', '外壁の面積', q.wall, '㎡', u.wash]);
      if (wm.paint) it.push(['外壁塗装（水性無機）', '外壁の面積（窓・ドア除く）', q.wall, '㎡', u.wall]);
      it.push(['シーリング打替え', wm.seal ? `目地（外壁×${u.jointPerM2}m/㎡）＋窓まわり＋出隅入隅` : '窓まわり', (wm.seal ? q.wall * u.jointPerM2 + q.corner : 0) + q.winPerim, 'm', u.seal]);
    }
    const wp = q.bal + (q.lowerRoof || 0);
    if (wp > 0.05) it.push(['防水', 'バルコニー＋下の階の屋上', wp, '㎡', u.bal]);
  } else if (part === 'r') {
    const rm = ROOF_MAT[matKey] || ROOF_MAT.slate;
    if (roofFlat) { if (q.roof > 0.05) it.push(['屋上の防水', '屋上の面積', q.roof, '㎡', u.bal]); }
    else if (act === 'renew') {
      if (opt.roofScaf) it.push(['屋根足場', '屋根の面積', q.roof, '㎡', u.roofScaf]);
      it.push([`屋根の${RENEW_NAME[method][1]}（ガルバリウム鋼板）`, `屋根の面積${method === 'replace' ? '（既存の撤去・処分、防水シートの張り替え込み）' : '（ルーフィング込み）'}`, q.roof, '㎡', method === 'replace' ? u.roofReplace : u.roofCover]);
    } else if (rm.paint) {
      if (opt.roofScaf) it.push(['屋根足場', '屋根の面積', q.roof, '㎡', u.roofScaf]);
      it.push(['高圧洗浄（屋根）', '屋根の面積', q.roof, '㎡', u.wash], ['屋根塗装（タスペーサー含む）', '屋根の面積（勾配どおり）', q.roof, '㎡', u.roof]);
    }
  }
  return it.map(([name, basis, qty, unit, price]) => { const q1 = Math.round(qty * 10) / 10; return { g: part, name, basis, qty: q1, unit, price, amt: Math.round(q1 * price) }; });
}
/** 外壁と屋根を一緒に塗装する回の項目（表に出す1回あたりの内訳） */
export function repairItems(q, u = A3_UNIT, opt = {}) {
  const c = partItems(q, u, opt, 'c'), waste = c.pop();
  const w = partItems(q, u, opt, 'w', opt.wallMat, 'paint'), r = partItems(q, u, opt, 'r', opt.roofMat, 'paint');
  const ww = w.find((x) => x.name === '高圧洗浄（外壁）'), rw = r.find((x) => x.name === '高圧洗浄（屋根）');
  if (ww && rw) { ww.name = '高圧洗浄'; ww.basis = '外壁＋屋根の面積'; ww.qty = Math.round((ww.qty + rw.qty) * 10) / 10; ww.amt += rw.amt; r.splice(r.indexOf(rw), 1); } // 表では1行にまとめる（金額は同じ）
  return [...c, ...w, ...r, waste];
}

/** 外装の修繕の予定。外壁・屋根それぞれ、周期ごとの塗装と、決まった築年数での更新（カバー工法・張り替え）。
 *  片方の工事のときに、もう片方も3年以内に時期が来るならまとめて行う（足場1回）。[{ y, w, r, wMat, rMat }]（w・r は 'paint'・'renew'・null） */
export function exteriorPlan(age0, last, mats, o = {}, Y = A3_YEARS) {
  const ev = []; let lw = last.w ?? 0, lr = last.r ?? 0, wMat = mats.w, rMat = mats.r, wIn = 0, rIn = 0, ls = lw; // wIn・rIn：その材料を張った（葺いた）築年数、ls：外壁のシーリングを最後に打ち替えた築年数
  const WM = () => WALL_MAT[wMat] || {};
  // 更新（カバー工法・張り替え）したあとの塗装の周期は、更新後の材料（金属サイディング・ガルバリウム鋼板）の周期。手で入れた周期は元の材料の間だけ使う
  // 初めての塗装の年（first）がある材料は、張ってからまだ塗装していなければ first、塗装したあとは cyc
  const wC = () => (wMat === mats.w && o.cW ? o.cW : WM().first && lw <= wIn ? WM().first - (lw - wIn) : WM().cyc || 15);
  const wGap = () => WM().gap ?? wC() / 2;
  const rC = () => (o.flat ? wC() : rMat === mats.r && o.cR != null ? o.cR : (ROOF_MAT[rMat]?.cyc ?? 15));
  // 更新の時期：張ってからの年数で決める。手で入れた築年数（窯業系サイディング・化粧スレートの欄）は、その材料のときだけ使う
  const wRen = () => (o.renew !== false && WM().renew ? (wMat === mats.w && wMat === 'siding' && o.wRenewAge ? o.wRenewAge : wIn + WM().renew.age) : Infinity);
  const rRen = () => (o.renew !== false && !o.flat && ROOF_MAT[rMat]?.renew ? (rMat === mats.r && rMat === 'slate' && o.rRenewAge ? o.rRenewAge : rIn + ROOF_MAT[rMat].renew.age) : Infinity);
  const roofOn = () => o.hasRoof && (o.flat || rC() > 0 || rRen() < Infinity);
  // 塗装の時期でも、更新の築年数まで gap 年以内（ふつうは周期の半分以下）なら塗装せずに更新を待つ（更新は決めた築年数に行い、前倒ししない）
  const need = (a, lastA, cyc, ren, slack, gap = cyc / 2) => (a >= ren - slack ? 'renew' : cyc > 0 && a - lastA >= cyc - slack ? (ren - a <= gap ? null : 'paint') : null);
  // 光セラなど：塗装の前に、シーリングだけ打ち替える時期（高耐久シーリングなら入れない）
  const sealDue = (a, slack) => !!WM().sealOnly && !o.hiSeal && a - ls >= WM().sealOnly - slack && lw + wC() - a > ALIGN;
  for (let y = 1; y <= Y; y++) {
    const a = age0 + y - 1; // y年目の初めの築年数（購入から y−1 年後）
    const dw = need(a, lw, wC(), wRen(), 0, wGap()) || (sealDue(a, 0) ? 'seal' : null), dr = roofOn() ? need(a, lr, rC(), rRen(), 0) : null;
    if (!dw && !dr) continue;
    let w = dw || need(a, lw, wC(), wRen(), ALIGN, wGap()) || (sealDue(a, ALIGN) ? 'seal' : null); const r = roofOn() ? dr || need(a, lr, rC(), rRen(), ALIGN) : null;
    if (w === 'paint' && WM().alt && Math.round((a - wIn) / wC()) % 2 === 1) w = 'patch'; // スイス漆喰：15年目は簡易補修、30年目は塗り替え、45年目は簡易補修
    if (w === 'paint' && WM().special && lw <= wIn) w = 'paintS'; // 光セラ：初めての塗装は専用の下塗りで
    ev.push({ y, w, r, wMat, rMat });
    if (w === 'renew') { wMat = WALL_MAT[wMat].renew.to; wIn = a; }
    if (r === 'renew') { rMat = ROOF_MAT[rMat].renew.to; rIn = a; }
    if (w) ls = a; if (w && w !== 'seal') lw = a; if (r) lr = a;
  }
  return ev;
}

/** 地震保険の年額（建物） */
export function quakeOf(p) {
  const amt = Math.min(50000000, Math.max(0, (p.fireAmt || 0) * 0.5));
  const rate = QUAKE_RATE[p.struct === 'i' ? 'i' : 'ro'];
  let best = null;
  const cand = [p.seismic, !p.used || p.after1981 ? 'year' : null, p.shindan ? 'shindan' : null].filter((k) => QUAKE_DISC[k]);
  for (const k of cand) if (!best || QUAKE_DISC[k][1] > QUAKE_DISC[best][1]) best = k;
  const disc = best ? QUAKE_DISC[best][1] : 0;
  return { amt, rate, disc, discName: best ? QUAKE_DISC[best][0] : '', year: Math.round((amt / 10000000) * rate * (1 - disc)) };
}

/** お金の計算（購入後50年まで。合計は35年・50年）。建て替えの目安（rebuildAge）は金額に使わず、グラフの線と文章だけに使う */
export function computeMoney(p) {
  const mm = !!p.mansion; // マンション：外壁・屋根・足場・防蟻はなし（共用部分は修繕積立金）。税金と保険は入力した年額
  if (mm && !p.q) p = { ...p, q: { perim: 0, eave: 0, floors: 1, wall: 0, roof: 0, sloped: false, bal: 0, lowerRoof: 0, winPerim: 0, corner: 0 } };
  const u = { ...A3_UNIT, ...(p.unit || {}) };
  const used = p.kind === 'used', age0 = used ? Math.max(0, p.age0 || 0) : 0;
  const opt = p.opt || {}, items = mm ? [] : repairItems(p.q, u, opt), rebuildAge = p.rebuildAge > 0 ? p.rebuildAge : 50;
  const rbY = Math.round(rebuildAge - age0), Y = A3_YEARS;
  const wm = WALL_MAT[opt.wallMat] || WALL_MAT.siding, rm = ROOF_MAT[opt.roofMat] || ROOF_MAT.slate;
  const flat = !p.q.sloped, cW = opt.cW || wm.cyc, cR = flat ? cW : (opt.cR ?? rm.cyc);
  const withK = (v) => v + Math.round((v * u.keihi) / 100);
  const sum = (a) => a.reduce((t, x) => t + x.amt, 0);
  const hasRoof = !mm && (items.some((x) => x.g === 'r') || (!flat && !!rm.renew));
  const sub = sum(items), keihi = Math.round((sub * u.keihi) / 100), pack = sub + keihi;
  const evItems = (e) => [...partItems(p.q, u, opt, 'c'), ...(e.w ? partItems(p.q, u, opt, 'w', e.wMat, e.w) : []), ...(e.r ? partItems(p.q, u, opt, 'r', e.rMat, e.r) : [])];
  const evCost = (e) => withK(sum(evItems(e)));
  const plan = (o2) => exteriorPlan(age0, { w: used ? p.lastPaint : 0, r: used ? (p.lastRoof ?? p.lastPaint) : 0 }, { w: opt.wallMat || 'siding', r: opt.roofMat || 'slate' }, { cW: opt.cW, cR: flat ? undefined : opt.cR, flat, hasRoof, wRenewAge: opt.wRenewAge, rRenewAge: opt.rRenewAge, hiSeal: opt.hiSeal, ...o2 }, Y);
  const ev = mm ? [] : plan({}).map((e) => ({ ...e, cost: evCost(e) }));
  // 更新（カバー工法・張り替え）の工事の内訳と、もう一方の工法の場合の金額
  const renW = ev.find((e) => e.w === 'renew'), renR = ev.find((e) => e.r === 'renew');
  const renItems = [...(renW ? partItems(p.q, u, opt, 'w', renW.wMat, 'renew') : []), ...(renR ? partItems(p.q, u, opt, 'r', renR.rMat, 'renew') : [])].filter((x) => /カバー|張り替え|葺き替え/.test(x.name));
  const totOf = (o) => ev.reduce((t, e) => t + withK(sum([...partItems(p.q, u, o, 'c'), ...(e.w ? partItems(p.q, u, o, 'w', e.wMat, e.w) : []), ...(e.r ? partItems(p.q, u, o, 'r', e.rMat, e.r) : [])])), 0);
  const renOf = (o) => [...(renW ? partItems(p.q, u, o, 'w', renW.wMat, 'renew') : []), ...(renR ? partItems(p.q, u, o, 'r', renR.rMat, 'renew') : [])].filter((x) => /カバー|張り替え|葺き替え/.test(x.name));
  const both = renW || renR ? { cover: { items: renOf({ ...opt, renewMethod: 'cover' }), total: totOf({ ...opt, renewMethod: 'cover' }) }, replace: { items: renOf({ ...opt, renewMethod: 'replace' }), total: totOf({ ...opt, renewMethod: 'replace' }) } } : null;
  const otherOpt = { ...opt, renewMethod: opt.renewMethod === 'replace' ? 'cover' : 'replace' };
  const otherTotal = renW || renR ? ev.reduce((t, e) => t + withK(sum([...partItems(p.q, u, otherOpt, 'c'), ...(e.w ? partItems(p.q, u, otherOpt, 'w', e.wMat, e.w) : []), ...(e.r ? partItems(p.q, u, otherOpt, 'r', e.rMat, e.r) : [])])), 0) : 0;
  // もう一方の工法で更新した場合の、更新の時の工事の金額（A3資料に参考として並べる。合計には入れない）
  const renOther = ev.filter((e) => e.w === 'renew' || e.r === 'renew').map((e) => ({ y: e.y, cost: withK(sum([...partItems(p.q, u, otherOpt, 'c'), ...(e.w ? partItems(p.q, u, otherOpt, 'w', e.wMat, e.w) : []), ...(e.r ? partItems(p.q, u, otherOpt, 'r', e.rMat, e.r) : [])])) }));
  const water = p.water === 'eco' ? u.eco : u.gas;
  const lastWet = used ? p.lastWet || 0 : 0;
  const equip = [
    ['kitchen', 'キッチンの交換', 1, u.kitchen, u.kitchenCyc, lastWet],
    ['bath', '浴室（ユニットバス）の交換', 1, u.bath, u.bathCyc, lastWet],
    ['senmen', '洗面化粧台の交換', 1, u.senmen, u.senmenCyc, lastWet],
    ['toilet', 'トイレの交換', Math.max(0, p.toiletN ?? 1), u.toilet, u.toiletCyc, lastWet],
    ['water', `給湯器の交換（${p.water === 'eco' ? 'エコキュート' : 'ガス給湯器'}）`, 1, water, u.waterCyc || A3_CYCLE, used ? p.lastWater || 0 : 0],
    ['ac', 'エアコンの買い替え', Math.max(0, Math.round(p.acN || 0)), u.ac, u.acCyc || 14, used ? p.lastAc || 0 : 0],
    ['ant', '防蟻処理（床下の薬剤散布）', !mm && u.antCyc > 0 ? 1 : 0, u.ant, u.antCyc || 5, used ? p.lastAnt || 0 : 0],
  ].filter((e) => e[2] > 0).map(([k, name, n, unit, cyc, last]) => ({ k, name, n, unit, cyc, ys: dueYears(age0, last, cyc, Y), amt: unit * n }))
    .map((e) => (e.k === 'ant' && p.noAnt ? { ...e, ys: [], amt: 0, note: 'ホウ酸処理のため再処理は不要' } : e)); // ホウ酸処理（高耐久仕様）は防蟻の再処理をしない
  const wy = equip.find((e) => e.k === 'water')?.ys || [];
  const rep = new Array(Y).fill(0);
  for (const e of ev) rep[e.y - 1] += e.cost;
  for (const q2 of equip) for (const y of q2.ys) rep[y - 1] += q2.amt;
  const py = ev.map((e) => e.y);
  const soon = used ? (ev[0]?.y === 1 ? ev[0].cost : 0) + equip.reduce((t, q2) => t + (q2.ys[0] === 1 ? q2.amt : 0), 0) : 0;
  const landVal = p.landVal > 0 ? p.landVal : ce100((p.landArea || 0) * (p.rosenka || 0));
  const landTax = landTaxOf(landVal, p.landArea || 0);
  // 建物の評価額：入力がなければ 延床面積×145,000円×補正率。入力があれば、その額を今年の値として補正率の比で下げる
  const red = used ? 0 : p.newRed || 0, ageY = (y) => age0 + y; // 購入後y年目の経過年数
  const rateOf = mm ? rcRate : woodRate; // マンションは非木造の補正率
  const auto = (a) => Math.ceil((mm ? (p.fa || 0) * RC_UNIT * rcRate(a) : ((p.fa || 0) * NEW_UNIT * woodRate(a)) / woodRate(1)) / 1000) * 1000; // 延床×107,000円×（補正率÷0.8）：築1年で107,000円/㎡、新築・中古とも同じ
  const valAt = (y) => (p.bldVal > 0 ? Math.ceil((p.bldVal * rateOf(ageY(y))) / rateOf(ageY(1)) / 1000) * 1000 : auto(ageY(y)));
  const bt = []; for (let y = 1; y <= Y; y++) bt.push(bldTaxOf(valAt(y), y <= red, p.fa));
  const bldVal1 = valAt(1), bt0 = bldTaxOf(valAt(1), false, p.fa); // bt0：1年目の軽減がない場合の税額
  const quake = mm ? { amt: 0, rate: 0, disc: 0, discName: '', year: Math.round(p.quakeYear || 0) } : p.insAll ? { amt: 0, rate: 0, disc: 0, discName: '', year: 0 } : quakeOf({ ...p, used }); // insAll：火災・地震保険＋家財保険をまとめた年額を fire に入れている
  // 管理費・修繕積立金：月額×12。「n年ごとに pc% 上がる」を入れたときは、n年たつごとに上げる（複利）
  const stepUp = (mo, n, pc) => Array.from({ length: Y }, (_, i) => Math.round((mo || 0) * 12 * Math.pow(1 + (pc || 0) / 100, n > 0 ? Math.floor(i / n) : 0)));
  const kanri = stepUp(p.kanri, p.kanriN, p.kanriUp), tsumi = stepUp(p.tsumi, p.tsumiN, p.tsumiUp), mg = kanri.map((v, i) => v + tsumi[i]);
  const fire = Math.round(p.fire || 0), elec = Math.round(p.elec || 0);
  const run = bt.map((b, i) => landTax + b + fire + quake.year + elec + mg[i]);
  const loan = loanOf({ ...(p.loan || {}), used }, Y), lnet = loan.interest.map((v, i) => v - loan.deduct[i]);
  const R = rep.reduce((t, v) => t + v, 0), RUN = run.reduce((t, v) => t + v, 0), LN = lnet.reduce((t, v) => t + v, 0);
  const buy = (p.buy || []).reduce((t, r) => t + (r.price || 0) + (r.fee || 0), 0);
  const cum = []; let c = 0; for (let i = 0; i < Y; i++) { c += rep[i] + run[i] + lnet[i]; cum.push(c); }
  const sumTo = (a, n) => a.slice(0, n).reduce((t, v) => t + v, 0), N = A3_MID;
  const R35 = sumTo(rep, N), RUN35 = sumTo(run, N), LN35 = sumTo(lnet, N);
  return { rebuildAge, rbY, equip, bldVal1, bt0, red, renOther, landVal, rosenka: p.rosenka || 0, landArea: p.landArea || 0, N, R35, RUN35, LN35, total35: buy + R35 + RUN35 + LN35, Y, used, age0, items, sub, keihi, keihiRate: u.keihi, pack, ev, cW, cR, wallName: wm.name, roofName: hasRoof ? (p.q.sloped ? rm.name : '陸屋根（屋上の防水）') : '', both, renItems, renMethod: opt.renewMethod === 'replace' ? 'replace' : 'cover', otherTotal, evTotal: ev.reduce((t, e) => t + e.cost, 0), wRen: renW, rRen: renR, wRenAge: opt.wRenewAge || wm.renew?.age, rRenAge: opt.rRenewAge || rm.renew?.age, hasRoof, water, py, wy, rep, soon, landTax, bt, quake, fire, elec, run, R, RUN, buy, total: buy + R + RUN + LN, cum, loan, lnet, LN, cat: { rep, tax: bt.map((b) => b + landTax), ins: new Array(Y).fill(fire + quake.year), mgmt: mg, elec: new Array(Y).fill(elec), loan: lnet }, kanri, tsumi, mansion: mm };
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const man = (v) => Math.floor(v / 10000 + 1e-9).toLocaleString('ja-JP'); // 万円（1万円未満は切り捨て）
const man1 = (v) => (Math.floor(v / 1000 + 1e-9) / 10).toFixed(1); // 万円・小数1桁（月々の金額用。1,000円未満は切り捨て）
const yen = (v) => `${Math.round(v).toLocaleString('ja-JP')}円`;
const hm = (m) => { const r = Math.round(m); return `${Math.floor(r / 60)}時間${String(r % 60).padStart(2, '0')}分`; };

// フォント：Noto Sans JP（可変フォント）はChromeのPDF保存で文字が「Type 3」に分かれて重くなり、Googleドライブで開けない・粗くなるため使わない
const CSS = `.rhead{display:flex;align-items:center;gap:3mm;font-size:7.5pt;margin:.6mm 0}.rout{font-size:9pt;font-weight:700;padding:.3mm 2.5mm;border:.4mm solid #1e6fd0;border-radius:1.5mm;color:#1e6fd0;white-space:nowrap}.rout b{font-size:15pt;line-height:1.1}.rscale{display:inline-flex}.rscale i{font-style:normal;padding:.2mm 1.8mm;border:.2mm solid #999;margin-left:-.2mm;color:#191919}.rlg b{display:inline-block;vertical-align:middle;margin-right:1mm;width:5mm;height:1.2mm}.rw{background:#29b6f6}.rd{background:#8a5a2b}.rlg .ra{height:2mm;background:#fff;border:.35mm solid #e8661c}.rnorth{width:9mm;height:9mm;margin:-3mm 0 -3mm auto}.rplans{display:grid;gap:3mm;align-items:end}.rplans.n1{grid-template-columns:minmax(0,1fr)}.rplans.n2{grid-template-columns:repeat(2,minmax(0,1fr))}.rplans.n3{grid-template-columns:repeat(3,minmax(0,1fr))}.rplans>div{position:relative}.rplans svg{width:100%;height:auto;max-height:54mm}.rfl{position:absolute;left:0;top:0;font-size:10pt;font-weight:700}@page{size:A3 landscape;margin:0}*{box-sizing:border-box}body{margin:0;font-family:"Yu Gothic","YuGothic","Hiragino Sans","Hiragino Kaku Gothic ProN","Meiryo",sans-serif;font-weight:500;line-height:1.45;color:#222;-webkit-print-color-adjust:exact;print-color-adjust:exact;background:#888}
.page{width:420mm;height:296mm;overflow:hidden;padding:8mm 11mm 6mm;display:flex;flex-direction:column;position:relative;background:#fff;margin:0 auto}
.topbar{position:sticky;top:0;background:#2E5E4E;color:#fff;padding:8px 14px;font-size:14px;display:flex;gap:12px;align-items:center;z-index:9}.topbar button{font-size:14px;padding:4px 14px}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2.5px solid #2E5E4E;padding-bottom:2mm}header h1{margin:0;font-size:19pt;color:#2E5E4E}header .sub{font-size:10pt;margin-top:.8mm}header .meta{text-align:right;font-size:9pt;line-height:1.5}
.cols{flex:1;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:7mm;padding-top:3mm;min-height:0}.col{display:flex;flex-direction:column;min-height:0;overflow:hidden}.fit{display:flex;flex-direction:column;gap:1.5mm;transform-origin:top left}.col+.col{border-left:1px solid #CFD8D4;padding-left:7mm}
h2{margin:0;font-size:12.5pt;color:#fff;background:#2E5E4E;padding:1mm 4mm;border-radius:2mm}h3{margin:0;font-size:9.6pt;color:#2E5E4E;border-left:4px solid #2E5E4E;padding-left:2.5mm}
.img{position:relative;height:41mm;flex:none;border-radius:2mm;overflow:hidden;border:1px solid #CFD8D4}.img img{width:100%;height:100%;object-fit:cover}.img .cap{position:absolute;left:3mm;top:3mm;background:rgba(255,255,255,.92);padding:1mm 3mm;border-radius:1.5mm;font-size:9.5pt;font-weight:700}
table{width:100%;border-collapse:collapse;font-size:8.4pt}th,td{border-bottom:1px solid #DDE4E1;padding:.9mm 1.5mm;text-align:left;vertical-align:middle}th{background:#EEF3F1;font-weight:700;color:#2E5E4E;font-size:8.2pt}
.r{text-align:right}.nw{white-space:nowrap}.sm{font-size:7.6pt;color:#555}tr.tot td{background:#F6F3EA;font-weight:700;border-bottom:1.5px solid #2E5E4E}tr.soonrow td{background:#FBEDEB}
table.sun td{padding:.5mm 1mm}table.sun th{white-space:nowrap}table.sun th.dn{font-size:7.6pt;padding-right:0}table.loan td:first-child{white-space:nowrap}table.loan td{padding:.35mm 1.5mm;background:#F4F8F6}table.env td{padding:.45mm 1.5mm}table.rep{table-layout:fixed;font-size:8.2pt}table.rep td{padding:.35mm 1.2mm}table.rep td.sm{font-size:7pt}.tlc{width:36mm}.tl{display:grid;grid-template-columns:repeat(24,1fr);gap:1px;height:3.4mm}.tl i{background:#fff;box-shadow:inset 0 0 0 .5px #B8C0BD}.tl i.on{background:#B86E00}.tl i.pt{background:repeating-linear-gradient(135deg,#B86E00 0 1.2px,#fff 1.2px 3px)}.lg-on{background:#B86E00!important}.lg-pt{background:repeating-linear-gradient(135deg,#B86E00 0 1.2px,#fff 1.2px 3px)!important}.lg-no{background:#fff!important;box-shadow:inset 0 0 0 1px #B8C0BD}.lg-bar{background:repeating-linear-gradient(135deg,#555 0 1.5px,#fff 1.5px 3.5px)!important;box-shadow:inset 0 0 0 1px #333}.lg-soon{background:#222!important}
.axw{width:34mm}.tlax{display:flex;justify-content:space-between;font-size:6.8pt;color:#666;font-weight:400}
.kpis{display:grid;gap:2.5mm;margin-top:1mm}.kpi{border:1px solid #CFD8D4;border-radius:2mm;padding:1mm 2.2mm;min-width:0}.kpi .k{font-size:7.6pt;color:#555;white-space:nowrap}.kpi .v{font-size:14pt;white-space:nowrap;font-weight:700;color:#2E5E4E;line-height:1.2}.kpi .v small{font-size:9.5pt;margin-left:1mm}
.kpi.main{background:#2E5E4E;border-color:#2E5E4E}.kpi.main .k,.kpi.main .v{color:#fff}.kpi.warn{border-color:#C0392B}.kpi.warn .v{color:#C0392B}.k2{font-size:8.4pt;color:#2E5E4E;font-weight:700}.v2{font-size:11pt;font-weight:700;color:#2E5E4E;line-height:1.3;white-space:nowrap}.v2 span{font-size:8pt;font-weight:400;margin-right:1.5mm}.v2 small{font-size:8.5pt;margin-left:.8mm}.kpi.main .v2{color:#fff;font-size:14pt}.kpi.main .v2 span{font-size:9pt}
table.rep tr.ref td{color:#666}table.rep tr.ref .refb{display:inline-block;margin-left:1.5mm;padding:0 1.2mm;border:1px solid #888;border-radius:1mm;font-size:6.8pt;font-weight:600;color:#444}.pname{font-size:21pt;font-weight:700;line-height:1.2;margin-bottom:.8mm}.mtab{width:100%;border-collapse:collapse;font-size:6.2pt;table-layout:fixed;margin-top:1.5mm}.mtab th,.mtab td{padding:.4mm .5mm;border-bottom:1px solid #ddd;border-left:1px solid #e6e6e6;white-space:nowrap}.mtab td:first-child,.mtab th:first-child{border-left:0}.mtab th{font-weight:600;background:#f2f2f2}.chart{width:100%;height:auto;flex:none;display:block}.chart .g{stroke:#E3E8E6}.chart .ax{font-size:10px;fill:#666}.chart .ax2{font-size:9px;fill:#999}.chart .bar{fill:url(#a3hatch);stroke:#333;stroke-width:.8}.chart .barlab{font-size:9px;fill:#333;font-weight:700;paint-order:stroke;stroke:#fff;stroke-width:3px}.chart .bar.soon{fill:#222}.chart .ln{fill:none;stroke:#2E5E4E;stroke-width:2.5}.chart .dot{fill:#2E5E4E}.chart .lab{font-size:11px;font-weight:700;fill:#222;paint-order:stroke;stroke:#fff;stroke-width:3px}.chart .lab3{font-size:9.5px;font-weight:700;fill:#222;paint-order:stroke;stroke:#fff;stroke-width:3px}.chart .lab2{font-size:10.5px;font-weight:700;fill:#7A4FA0;paint-order:stroke;stroke:#fff;stroke-width:3px}.chart .rb{font-size:10.5px;font-weight:700;fill:#C0392B;paint-order:stroke;stroke:#fff;stroke-width:3px}.chart .rb2{font-size:9px;fill:#C0392B;paint-order:stroke;stroke:#fff;stroke-width:3px}.mchart{width:100%;height:auto;display:block}.mchart .ax{font-size:8.5px;fill:#555}.mchart .mlab{font-size:8px;fill:#222;font-weight:700}.badges{display:flex;gap:2.5mm;flex-wrap:wrap;margin-top:1.2mm}.badge{border:2px solid #2E5E4E;color:#2E5E4E;font-weight:700;font-size:12pt;padding:.6mm 3mm;border-radius:1.5mm;background:#fff}.badge.dark{background:#2E5E4E;color:#fff}.loss td{padding:.3mm 1mm}.loss .lb{height:2.6mm;background:#2E5E4E}.loss td.bar{width:38%}.perf{font-size:8.6pt;line-height:1.45}.perf .big{font-size:12pt}table.rep2 td{padding:.35mm 1.2mm}table.rep2 td.selc{outline:2px solid #222;outline-offset:-2px}table.rep td.gap{border:none}table.rooms{font-size:7.4pt;table-layout:fixed}table.rooms th,table.rooms td{padding:.3mm 1mm}table.rooms th.c{text-align:center;border-left:1px solid #ccc}table.rooms td:nth-child(2n){border-left:1px solid #ccc}
.legend{font-size:7.8pt;color:#555;display:flex;gap:.6mm 5mm;flex-wrap:wrap}.legend b{display:inline-block;width:4mm;height:2.5mm;margin-right:1.2mm;vertical-align:middle}.legend.lg1{gap:3mm;font-size:7.3pt;flex-wrap:nowrap;white-space:nowrap}.note{font-size:7.1pt;color:#555;line-height:1.45;margin:0}
.split{display:grid;grid-template-columns:1.1fr 1fr;gap:4mm;align-items:start}.split2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:4mm;align-items:start}.box{border:1px solid #CFD8D4;border-radius:2mm;padding:2mm 3mm;font-size:9pt;line-height:1.55;margin-top:5mm}.box b{color:#2E5E4E}.big{font-size:13pt;font-weight:700;color:#2E5E4E}table.rep td.sm{line-height:1.25}
@media print{body{background:#fff}.topbar{display:none}.page{margin:0}}`;

const PAT = `<defs><pattern id="a3hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#FCE3C2"/><rect width="1.7" height="4" fill="#D9730D"/></pattern><pattern id="a3cool" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#D6E8F7"/><rect width="1.7" height="4" fill="#2273B5"/></pattern><pattern id="a3dot" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#E3ECF9"/><circle cx="2" cy="2" r="1" fill="#2B5BA8"/></pattern><pattern id="a3cross" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#EFE5F6"/><rect width="1.2" height="5" fill="#7A4FA0"/><rect width="5" height="1.2" fill="#7A4FA0"/></pattern></defs>`;
// 積み上げの順（下から）と塗り（色付き＋白黒でも分かるように模様を変える）
export const A3_SERIES = [
  ['rep', '修繕費', 'url(#a3hatch)', 'repeating-linear-gradient(45deg,#D9730D 0 1.3px,#FCE3C2 1.3px 3px)'],
  ['tax', '税金（固定資産税・都市計画税）', '#2E5E4E', '#2E5E4E'],
  ['ins', '保険（火災・地震）', 'url(#a3dot)', 'radial-gradient(#2B5BA8 30%,#E3ECF9 36%) 0 0/3px 3px'],
  ['mgmt', '管理費・修繕積立金', '#B9B9B9', '#B9B9B9'],
  ['elec', '冷暖房費', '#9FD0C0', '#9FD0C0'],
  ['loan', 'ローンの利息−減税', 'url(#a3cross)', 'repeating-linear-gradient(45deg,#7A4FA0 0 1px,transparent 1px 2.5px),repeating-linear-gradient(-45deg,#7A4FA0 0 1px,#EFE5F6 1px 2.5px)'],
];
function chartSvg(m) {
  const { Y, N, cat, used, age0 } = m, W = 680, H = 165, L = 58, Rm = 18, T = 14, B = 26;
  // 面は住まいの維持費（修繕費・税金・保険・冷暖房費）だけ。ローンの利息−減税は右上に文字で出す
  const ser = A3_SERIES.filter(([k]) => k !== 'loan' && cat[k].some((v) => v)), cumS = {};
  for (const [k] of ser) { let c = 0; cumS[k] = cat[k].map((v) => (c += v)); }
  const top = new Array(Y).fill(0); for (const [k] of ser) cumS[k].forEach((v, i) => (top[i] += v));
  // 縦軸は、物件どうしを同じ見た目で比べられるように A3_CHART_MAX（4,000万円）に固定。超える物件だけ、切れないように2,000万円きざみで上に伸ばす
  const mxv = Math.max(...top), over = mxv > A3_CHART_MAX, step = over ? 2e7 : 1e7, mx = over ? step * Math.ceil((mxv * 1.08) / step) : A3_CHART_MAX;
  const x = (y) => L + (y / Y) * (W - L - Rm), // 購入から y 年後（0＝購入時）
    yv = (v) => T + (1 - v / mx) * (H - T - B);
  let s = '';
  for (let v = 0; v <= mx + 1; v += step) s += `<line x1="${L}" x2="${W - Rm}" y1="${yv(v).toFixed(1)}" y2="${yv(v).toFixed(1)}" class="g"/><text x="${L - 6}" y="${(yv(v) + 4).toFixed(1)}" class="ax" text-anchor="end">${man(v)}万</text>`;
  const base = new Array(Y).fill(0);
  for (const [k, , fill] of ser) {
    const lo = base.slice(), hi = base.map((b, i) => b + cumS[k][i]);
    const h0 = m.soon || 0, l0 = k === 'rep' ? 0 : h0; // 購入時の高さ（購入後すぐの修繕だけ）
    const line = (a0, arr) => [a0, ...arr].map((v, i) => `${x(i).toFixed(1)},${yv(v).toFixed(1)}`);
    const pts = [...line(h0, hi), ...line(l0, lo).reverse()].join(' ');
    s += `<polygon points="${pts}" fill="${fill}" stroke="#222" stroke-width=".6"/>`;
    hi.forEach((v, i) => (base[i] = v));
  }
  s += `<line x1="${x(N).toFixed(1)}" x2="${x(N).toFixed(1)}" y1="${T}" y2="${yv(0).toFixed(1)}" stroke="#555" stroke-dasharray="3 3"/>`;
  // 建て替えの目安の線（金額の文字が隠れないように、先に描く）
  const rbY = (m.rebuildAge || 50) - age0;
  if (rbY >= 1 && rbY <= Y) { const rx = x(rbY), ry = yv(Math.max(...top)) > T + 52 ? T + 22 : yv(0) - 22; /* 文字は、上が空いていれば上に（グラフを隠さない） */ s += `<rect x="${rx.toFixed(1)}" y="${T}" width="${(W - Rm - rx).toFixed(1)}" height="${(yv(0) - T).toFixed(1)}" fill="#fff" opacity=".45"/><line x1="${rx.toFixed(1)}" x2="${rx.toFixed(1)}" y1="${T}" y2="${yv(0).toFixed(1)}" stroke="#C0392B" stroke-width="1.6"/><text x="${(rx - 4).toFixed(1)}" y="${ry.toFixed(1)}" class="rb" text-anchor="end">建て替え？（築${m.rebuildAge}年）</text><text x="${(rx - 4).toFixed(1)}" y="${(ry + 12).toFixed(1)}" class="rb2" text-anchor="end">建て替え費用は含みません</text>${W - Rm - rx > 90 ? `<text x="${(rx + 4).toFixed(1)}" y="${ry.toFixed(1)}" class="rb2" text-anchor="start">ここから右は</text><text x="${(rx + 4).toFixed(1)}" y="${(ry + 12).toFixed(1)}" class="rb2" text-anchor="start">住み続けた場合</text>` : ''}`; }
  // 途中の目安（5・10・20年目）：点の上に小さく2行で
  for (const yy of [10, 20].filter((v) => v < N && v <= Y)) { const cx = x(yy).toFixed(1), cy = yv(top[yy - 1]); s += `<circle cx="${cx}" cy="${cy.toFixed(1)}" r="2.8" class="dot"/><text x="${cx}" y="${(cy - 18).toFixed(1)}" class="lab3" text-anchor="middle">${yy}年で</text><text x="${cx}" y="${(cy - 7).toFixed(1)}" class="lab3" text-anchor="middle">約${man(top[yy - 1])}万円</text>`; }
  for (const yy of [N, Y]) s += `<circle cx="${x(yy).toFixed(1)}" cy="${yv(top[yy - 1]).toFixed(1)}" r="3.5" class="dot"/><text x="${(x(yy) - 6).toFixed(1)}" y="${(yv(top[yy - 1]) - 7).toFixed(1)}" class="lab" text-anchor="end">${yy}年で約${man(top[yy - 1])}万円</text>`;
  const ln = cat.loan.reduce((t, v) => t + v, 0);
  if (ln) s += `<text x="${L + 8}" y="${T + 4}" class="lab2" text-anchor="start">ローンの利息−減税 約${man(ln)}万円（グラフには含まず別途。右の総計には含む）</text>`;
  if (used && m.soon) ['購入後すぐの修繕', `約${man(m.soon)}万円`].forEach((t, i) => (s += `<text x="${(x(0) + 3).toFixed(1)}" y="${(yv(top[0]) - 16 + i * 10).toFixed(1)}" class="barlab" text-anchor="start">${t}</text>`)); // 10年の金額と重ならないように2行で
  const tk = [0]; for (let y = 10; y <= Y - 6; y += 10) tk.push(y); tk.push(Y); // 10年ごと＋最後の年
  for (const y of tk) s += `<text x="${(y ? x(y) : L - 3).toFixed(1)}" y="${H - 12}" class="ax" text-anchor="${y ? 'middle' : 'start'}">${y ? `${y}年後` : '購入時'}</text><text x="${(y ? x(y) : L - 3).toFixed(1)}" y="${H - 1}" class="ax2" text-anchor="${y ? 'middle' : 'start'}">${age0 + y ? `築${age0 + y}年` : '新築'}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart">${PAT}${s}</svg>`;
}
/** 気密（C値）による冷暖房費の違いの説明（右下の注記に入れる） */
function cvNote(d) {
  if (!d.cvCosts?.length || d.cval == null) return '';
  const f = (v) => (Math.round(v / 100) / 100).toFixed(2), k = d.opL ? 'costI' : 'cost';
  const lo = d.cvCosts[0], hi = d.cvCosts[d.cvCosts.length - 1];
  return `冷暖房費は気密性能（C値${Number(d.cval).toFixed(1)}）のすき間風を含めて計算しています（すき間風の量は、C値×床面積と、1時間ごとの室内外の温度差、気象庁の東京の月ごとの平均風速から出しています。立地は市街密集地）。この建物でC値だけを変えた場合の年間の冷暖房費の目安は、${d.cvCosts.map((r) => `C値${r.c.toFixed(1)}で約${f(r[k])}万円`).join('、')}（C値${lo.c.toFixed(1)}と${hi.c.toFixed(1)}の差は年 約${f(hi[k] - lo[k])}万円）。`;
}
const man2 = (v) => (Math.round((v || 0) / 100) / 100).toFixed(2);
/** 毎月の冷暖房費の表（万円）：24時間（連続）・間歇の2行、12か月＋年の合計 */
function monthTable(mon) {
  if (!mon.some((x) => x.costI != null)) return '';
  const cell = (v) => `<td class="r">${v > 0 ? man2(v) : '—'}</td>`;
  const sum = (f) => mon.reduce((t, x) => t + (f(x) || 0), 0);
  return `<table class="mtab"><colgroup><col style="width:11%">${'<col>'.repeat(12)}<col style="width:8%"></colgroup><tr><th>月</th>${mon.map((x) => `<th class="r">${x.mo}</th>`).join('')}<th class="r">年</th></tr>`
    + `<tr><td class="nw">24時間</td>${mon.map((x) => cell(x.cost)).join('')}<td class="r"><b>${man2(sum((x) => x.cost))}</b></td></tr>`
    + `<tr><td class="nw">時間を決めて</td>${mon.map((x) => cell(x.costI)).join('')}<td class="r"><b>${man2(sum((x) => x.costI))}</b></td></tr></table>`;
}
/** 毎月の冷暖房費の棒グラフ。左＝24時間運転（白抜きの枠）、右＝間歇運転（暖房：濃い塗り、冷房：斜線）。数字は間歇運転（万円） */
function monthSvg(mon) {
  const W = 330, H = 120, L = 6, R = 6, T = 14, B = 16, ci = (x) => (x.costI ?? x.cost), mx = Math.max(...mon.map((x) => Math.max(x.cost, ci(x))), 1);
  const bw = (W - L - R) / 12, yv = (v) => T + (1 - v / mx) * (H - T - B), w1 = bw * 0.36;
  const two = mon.some((x) => x.costI != null);
  let s = `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#888"/>`;
  mon.forEach((x, k) => {
    const cx = L + bw * (k + 0.5);
    if (two && x.cost > 0) s += `<rect x="${(cx - w1 - 0.5).toFixed(1)}" y="${yv(x.cost).toFixed(1)}" width="${w1.toFixed(1)}" height="${(H - B - yv(x.cost)).toFixed(1)}" fill="#fff" stroke="#555" stroke-width=".6" stroke-dasharray="1.6 1"/>`;
    const v = ci(x), xb = two ? cx + 0.5 : cx - bw * 0.32, wb = two ? w1 : bw * 0.64;
    if (v > 0) s += `<rect x="${xb.toFixed(1)}" y="${yv(v).toFixed(1)}" width="${wb.toFixed(1)}" height="${(H - B - yv(v)).toFixed(1)}" fill="${x.cool ? 'url(#a3cool)' : '#C8402A'}" stroke="#222" stroke-width=".6"/>`;
    if (v > 0 || x.cost > 0) s += `<text x="${cx.toFixed(1)}" y="${(yv(Math.max(v, two ? x.cost : 0)) - 3).toFixed(1)}" class="mlab" text-anchor="middle">${(Math.round(v / 100) / 100).toFixed(2)}</text>`;
    s += `<text x="${cx.toFixed(1)}" y="${H - 4}" class="ax" text-anchor="middle">${k + 1}月</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="mchart">${PAT}${s}</svg>`;
}

/** 冷暖房費の計算の前提（設定温度・エアコンの効率・期間）。数字だけを出す */
const condNote = (c) => {
  const n = (v) => (Number.isFinite(Number(v)) ? String(Number(v)) : null);
  if (!c || n(c.tH) == null || n(c.tC) == null) return '';
  return `冷暖房費の前提：家全体を冷暖房、設定温度は暖房${n(c.tH)}℃・冷房${n(c.tC)}℃${n(c.copH) != null && n(c.copC) != null ? `、エアコンのCOPは暖房${n(c.copH)}・冷房${n(c.copC)}` : ''}${n(c.h1) != null && n(c.c1) != null ? `、暖房${n(c.h1)}〜${n(c.h2)}月・冷房${n(c.c1)}〜${n(c.c2)}月` : ''}。`;
};
/** PDFの名前：「日当たりと住まいにかかるお金のシミュレーション 住所」（お客様名は入れない）。ファイル名に使えない文字と空白、先頭の「東京都」は除く */
export function a3FileName(prop) {
  const c = (s) => String(s ?? '').replace(/[\\/:*?"<>|\s]/g, '');
  return `日当たりと住まいにかかるお金のシミュレーション ${c(prop).replace(/^東京都/, '') || '物件'}`;
}
/** 題の下の行の所在地・物件名。大きく出す物件名（propName）と同じ所在地は繰り返さない */
export function a3Place(propName, name, address) {
  const k = (s) => String(s ?? '').normalize('NFKC').replace(/\s/g, '');
  if (!propName) return name || address || '';
  const t = address || name || '';
  return k(t) === k(propName) ? '' : t;
}
/** A3資料のHTML。d：画面から集めた値（日当たり・外皮・性能）と入力（お金）。m：computeMoney の結果 */
/**
 * 部屋ごとの室温（目安）：各階の平面図に、1月6日 朝6時の室温を色と数字で出す（白黒で印刷しても数字で読める）。
 * r：{ name, out（外気温）, scale: [[℃, 色]], north（北の印）, floors: [{ name, svg }], on: [その時刻にエアコンを使っている部屋], next: [その時刻からつける部屋], units, sched }
 */
function roomPlans(r) {
  if (!r?.floors?.length) return '';
  return `<h3>部屋ごとの室温の目安（${esc(r.name)}）</h3><div class="rhead"><span class="rout">外気温 <b>${Number.isFinite(r.out) ? r.out.toFixed(1).replace('-', '−') : '—'}℃</b></span><span class="rscale">${r.scale.map(([t, c]) => `<i style="background:${c}">${t}℃</i>`).join('')}</span><span class="rlg"><b class="rw"></b>窓</span><span class="rlg"><b class="rd"></b>玄関ドア</span><span class="rlg"><b class="ra"></b>エアコン</span>${r.north || ''}</div><div class="rplans n${Math.min(3, r.floors.length)}">${r.floors.map((f) => `<div><div class="rfl">${esc(f.name)}</div>${f.svg}</div>`).join('')}</div><div class="sm">エアコンを時間を決めて運転した場合（${r.units.length ? `時間帯は上の冷暖房費と同じ` : 'エアコンなし'}）。${r.on.length ? `${esc(r.on.join('・'))}はエアコンを使っている時間の室温です` : r.next?.length ? '朝の暖房をつける直前の室温です' : 'エアコンを止めている時間の室温です'}。平均的な年の気象データによる目安で、天気によって変わります。</div>`;
}
export function buildA3Html(d, m) {
  const MM = !!d.mansion; // マンション（中古）：外壁・屋根の工事、土地・建物の評価額、建て替えの話は出さない
  const tl = (c) => `<div class="tl">${c.map((v) => `<i class="${v === 2 ? 'on' : v === 1 ? 'pt' : ''}"></i>`).join('')}</div>`;
  const ax = '<div class="tlax"><span>6</span><span>9</span><span>12</span><span>15</span><span>18時</span></div>';
  const sun = d.wins.map((w) => `<tr><td class="nw">${esc(w.name)}</td>${w.days.map((x) => `<td class="tlc">${tl(x.cells)}</td><td class="r nw">${hm(x.min)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="7">南・南東・南西向きの窓が登録されていません</td></tr>';
  const nextTxt = (ys) => (!ys.length ? `${m.Y}年内なし` : ys.map((y) => (y === 1 && m.used ? '購入後すぐ' : `${y - 1}年後`)).join('・'));
  const soonP = m.used && m.py[0] === 1, soonW = m.used && m.wy[0] === 1;
  const RN = RENEW_NAME[m.renMethod];
  const yl = (y) => (y === 1 && m.used ? '購入後すぐ' : `${y - 1}年後`); // y年目の初め＝購入から y−1 年後
  const paintEv = m.ev.filter((e) => e.w !== 'renew' && e.r !== 'renew'), renEv = m.ev.filter((e) => e.w === 'renew' || e.r === 'renew');
  const sumC = (a) => a.reduce((t, e) => t + e.cost, 0);
  // 合計は35年・50年の2つ
  const c2 = (ys, amt) => { const f = (n) => (typeof amt === 'function' ? ys.filter((y) => y <= n).reduce((t, y) => t + amt(y), 0) : amt * ys.filter((y) => y <= n).length); return [f(m.N), f(m.Y)]; };
  const tdm = (v, b) => `<td class="r nw">${v == null ? '—' : v ? `${b ? '<b>' : ''}約${man(v)}万円${b ? '</b>' : ''}` : '—'}</td>`;
  const row = (name, note, ys, one, amt, when) => { const t = c2(ys, amt); return `<tr${m.used && ys[0] === 1 ? ' class="soonrow"' : ''}><td>${name}${note ? `<span class="sm">　${note}</span>` : ''}</td><td class="sm">${when || (ys.length ? ys.map(yl).join('・') : one ? `${m.Y}年内なし` : 'なし')}</td><td class="r nw">${one ? yen(one) : '—'}</td>${tdm(t[0])}${tdm(t[1], true)}</tr>`; };
  const evAmt = (list) => (y) => list.filter((e) => e.y === y).reduce((t, e) => t + e.cost, 0);
  let rep = '';
  // 外壁の工事の中身（塗装だけでない材料は、年ごとに何をするかを書く）
  const WN = { paint: '塗装', paintS: '専用下塗りで塗装', patch: '簡易補修', seal: 'シーリングのみ' };
  const odd = paintEv.some((e) => e.w && e.w !== 'paint') || paintEv.some((e) => WALL_MAT[e.wMat]?.first);
  const pName = paintEv.some((e) => e.w === 'patch') ? '外壁・屋根の塗装・補修' : paintEv.some((e) => e.w === 'seal') ? '外壁・屋根の塗装・シーリング' : '外壁・屋根の塗装';
  const pNote = odd ? `外壁：${paintEv.filter((e) => e.w).map((e) => `${yl(e.y)} ${WN[e.w] || '塗装'}`).join('・')}。足場・防水込み` : `${m.cW}年ごと。足場・塗装・シーリング・防水込み`;
  if (!MM) rep += row(pName, pNote, paintEv.map((e) => e.y), paintEv[0]?.cost || m.pack, evAmt(paintEv));
  // 更新するのが外壁か屋根か（スイス漆喰などは外壁を更新しないので、屋根だけの名前にする）
  const renW = renEv.some((e) => e.w === 'renew') || !renEv.length, renR = renEv.some((e) => e.r === 'renew') || !renEv.length;
  const renPart = renW && renR ? '外壁・屋根' : renW ? '外壁' : '屋根';
  const renNm = (N) => (renW && renR ? `${N[0]}${N[1] !== N[0] ? `／${N[1]}` : ''}` : renW ? N[0] : N[1]);
  if (!MM && (renEv.length || m.both)) rep += row(`${renPart}の更新（${renNm(RN)}）`, `築${m.rRenAge || m.wRenAge}年が目安。足場込み`, renEv.map((e) => e.y), renEv[0]?.cost, evAmt(renEv));
  if (renEv.length && m.renOther?.length) { // もう一方の工法（参考。合計には入れない）
    const RO = RENEW_NAME[m.renMethod === 'replace' ? 'cover' : 'replace'], o = m.renOther, oT = sumC(o);
    rep += `<tr class="ref"><td>${renPart}の更新（${renNm(RO)}）<b class="refb">参考</b><span class="sm">　合計には入れていません</span></td><td class="sm">${o.map((e) => yl(e.y)).join('・')}</td><td class="r nw">（${yen(o[0].cost)}）</td><td class="r nw" colspan="2">（計 約${man(oT)}万円）</td></tr>`;
  }
  for (const q2 of m.equip) rep += row(q2.name + (q2.n > 1 ? ` ×${q2.n}台` : ''), q2.note || `${q2.cyc}年ごと`, q2.ys, q2.amt, q2.amt, q2.ys.length > 5 ? `${yl(q2.ys[0])}から${q2.cyc}年ごと・${q2.ys.length}回` : '');
  rep += `<tr class="tot"><td colspan="3">修繕費の合計</td>${tdm(m.R35)}${tdm(m.R, true)}</tr>`;
  let ren = '';
  if (m.both) {
    const B = m.both, rows = B.cover.items.map((x, k) => [x, B.replace.items[k]]);
    const oc = m.renOther?.[0]?.cost;
    ren = `<div class="sm">${renPart}の更新は「${renNm(RN)}」で計算${oc ? `。${renNm(RENEW_NAME[m.renMethod === 'replace' ? 'cover' : 'replace'])}にした場合は1回 約${man(oc)}万円（参考）` : ''}。更新の単価は相場から出した仮の値です。</div>`;
  }
  const q = m.quake;
  const upT = (n, pc) => (n > 0 && pc ? `・${n}年ごとに${pc}%上がる想定` : '・同じ額が続く想定');
  const elecRow = ['冷暖房費の目安', `エアコンの電気代（${d.opL ? `時間を決めて運転：${esc(d.opL)}、` : ''}${Number(d.price) || 32}円/kWh）。ガス代は含まない`, new Array(m.Y).fill(m.elec)];
  const runRows = MM ? [
    ['固定資産税・都市計画税（土地）', `評価額${man(m.landVal)}万円${d.landAuto && m.rosenka ? `（持分${m.landArea}㎡×路線価${m.rosenka.toLocaleString()}円）` : m.landArea ? `・持分${m.landArea}㎡` : ''}×特例（1/6・1/3×1/2）×税率`, new Array(m.Y).fill(m.landTax)],
    ['固定資産税・都市計画税（建物）', `評価額${man(m.bldVal1)}万円${d.bldAuto ? '（専有面積×20万円×マンションの補正率）' : ''}×税率（築年数で下がる）`, m.bt],
    ['火災・地震保険＋家財保険', d.fireNote || '入力した年額', new Array(m.Y).fill(m.fire + q.year)],
    ['管理費', `月 ${yen(d.kanri || 0)}${upT(d.kanriN, d.kanriUp)}`, m.kanri],
    ['修繕積立金', `月 ${yen(d.tsumi || 0)}${upT(d.tsumiN, d.tsumiUp)}`, m.tsumi],
    elecRow,
  ] : [
    ['固定資産税・都市計画税（土地）', `評価額${man(m.landVal)}万円${d.landAuto && m.rosenka ? `（${m.landArea}㎡×路線価${m.rosenka.toLocaleString()}円）` : m.landArea ? `・${m.landArea}㎡` : ''}×特例（1/6・1/3×1/2）×税率`, new Array(m.Y).fill(m.landTax)],
    ['固定資産税・都市計画税（建物）', `評価額${man(m.bldVal1)}万円${d.bldAuto ? '（延床×10.7万円×補正率÷0.8）' : ''}×税率（${!m.used && d.newRed ? `新築${d.newRed}年は固定資産税1/2〈${esc(d.redWhy || '')}・120㎡まで〉、` : ''}築年数で下がる）`, m.bt, !m.used && m.red && m.bt0 > m.bt[0] ? `（軽減なし ${yen(m.bt0)}）` : ''],
    ...(d.insAll ? [['火災・地震保険＋家財保険', `年 ${yen(m.fire)}（${esc(d.fireNote)}）`, new Array(m.Y).fill(m.fire)]] : [
    ['火災保険', `年 ${yen(m.fire)}（${esc(d.fireNote)}）`, new Array(m.Y).fill(m.fire)],
    ['地震保険（建物）', `${man(q.amt)}万円×${q.rate === QUAKE_RATE.i ? 'イ構造' : 'ロ構造'}${q.rate.toLocaleString()}円/千万円${q.disc ? `×（1−${q.disc * 100}%${q.discName.replace('割引', '').replace(/（.*）/, '')}）` : ''}`, new Array(m.Y).fill(q.year)],
    ]),
    ['冷暖房費の目安', `エアコンの電気代（${d.opL ? `時間を決めて運転：${esc(d.opL)}、` : ''}${Number(d.price) || 32}円/kWh）。ガス代は含まない`, new Array(m.Y).fill(m.elec)],
  ];
  const sTo = (a, n) => a.slice(0, n).reduce((t, v) => t + v, 0);
  const run = runRows.map(([a, b, arr, y1]) => `<tr><td class="nw">${a}</td><td class="sm">${b}</td><td class="r nw">${yen(arr[0])}${y1 ? `<br><span class="sm">${y1}</span>` : ''}</td>${tdm(sTo(arr, m.N))}${tdm(sTo(arr, m.Y), true)}</tr>`).join('') + `<tr class="tot"><td colspan="2">ランニングコストの合計</td><td class="r nw">${yen(m.run[0])}</td>${tdm(m.RUN35)}${tdm(m.RUN, true)}</tr>`;
  const buy = d.buy.map((r) => `<tr><td>${esc(r.label)}</td><td class="r">${man(r.price)}万円</td><td class="r">${man(r.fee)}万円</td><td class="r">${man(r.price + r.fee)}万円</td></tr>`).join('') + `<tr class="tot"><td>購入費用の合計</td><td class="r">${man(d.buy.reduce((t, r) => t + r.price, 0))}万円</td><td class="r">${man(d.buy.reduce((t, r) => t + r.fee, 0))}万円</td><td class="r">${man(m.buy)}万円</td></tr>`;
  const kp = [['購入費用', man(m.buy), '']];
  const v2 = (n, v) => `<div class="v2"><span>${n}年</span>約${man(v)}<small>万円</small></div>`;
  const two = (a, b) => v2(m.N, a) + v2(m.Y, b);
  // 建て替えの目安は金額にせず、文章で伝える
  const rbText = MM ? '外壁・屋上・共用の配管など共用部分の修繕は、管理組合が修繕積立金で行います（この資料では、修繕積立金としてランニングコストに入れています）。' : m.rbY > m.Y ? `${d.badges.includes('長期優良住宅') ? '長期優良住宅のため、' : ''}築${m.rebuildAge}年が建て替えの目安です。${m.Y}年以降も点検・補修をしながら住み続けられる想定です（その費用は総計に含みません）。`
    : `${m.rbY >= 1 ? `築${m.rebuildAge}年ごろ（購入から${m.rbY}年後）が建て替えの検討時期です。` : `建て替えの検討時期の目安（築${m.rebuildAge}年）を過ぎています。`}建替え費用は総計に含みません${m.rbY < m.Y ? '（総計は、建て替えずに住み続けた場合の金額です）' : ''}。`;
  const bP = d.buy.reduce((t, r) => t + r.price, 0), bF = d.buy.reduce((t, r) => t + r.fee, 0); // 購入費用：価格と諸費用に分けて出す
  const kpis = `<div class="kpi"><div class="k">購入費用（計 ${man(m.buy)}万円）</div><div class="v2"><span>価格</span>${man(bP)}<small>万円</small></div><div class="v2"><span>諸費用</span>${man(bF)}<small>万円</small></div></div>`
    + `<div class="kpi"><div class="k">修繕費</div>${two(m.R35, m.R)}</div><div class="kpi"><div class="k">ランニングコスト</div>${two(m.RUN35, m.RUN)}</div>${m.loan.P ? `<div class="kpi"><div class="k">ローンの利息−減税</div>${two(m.LN35, m.LN)}</div>` : ''}<div class="kpi main"><div class="k">総計（購入費用を含む）</div>${two(m.total35, m.total)}</div>`;
  const nK = kp.length + 3 + (m.loan.P ? 1 : 0);
  const kindLabel = MM ? '中古マンション：物件価格' : d.kind === 'custom' ? '注文住宅：土地と建物' : d.kind === 'used' ? '中古：物件価格' : '建売：物件価格';
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(d.fileTitle)}</title><style>${CSS}.kpis{grid-template-columns:repeat(${nK - 1},minmax(0,1fr)) minmax(0,1.35fr)}</style></head><body>
<div class="topbar">A3横で印刷します。印刷の画面で「PDFに保存」を選ぶとPDFになります（用紙 A3・横、余白なし、背景のグラフィックをオン）。<button onclick="print()">印刷・PDFに保存</button></div>
<div class="page"><header><div>${d.propTitle ? `<div class="pname">${esc(d.propTitle)}</div>` : ''}<h1>日当たりと住まいにかかるお金のシミュレーション</h1><div class="sub">${esc(d.sub)}${d.customer ? `　${esc(d.customer)}様` : ''}</div>${d.badges.length ? `<div class="badges">${d.badges.map((b2, k) => `<span class="badge${k === 0 ? ' dark' : ''}">${esc(b2)}</span>`).join('')}</div>` : ''}</div><div class="meta">作成日 ${esc(d.date)}<br>株式会社富士屋不動産　担当 ${esc(d.staff)}</div></header>
<div class="cols"><section class="col"><div class="fit"><h2>日当たりと冷暖房費のシミュレーション</h2>
${d.img ? `<div class="img"><img src="${d.img}"><div class="cap">${esc(d.imgCap)}</div></div>` : ''}
<h3>窓ごとの日当たり（南・南東・南西向きの窓、6:00〜18:00、30分ごと）</h3>
<table class="sun"><tr><th>窓</th>${d.dayNames.map((n) => `<th class="dn" colspan="2">${esc(n)}<div class="axw">${ax}</div></th>`).join('')}</tr>${sun}</table>
<div class="legend"><span><b class="lg-on"></b>窓全体に日が当たる</span><span><b class="lg-pt"></b>窓の一部に日が当たる（斜線）</span><span><b class="lg-no"></b>日が当たらない</span><span>右の数字は1日の合計（一部を含む）</span></div>
<div class="split2"><div><h3>毎月の冷暖房費の目安（万円）</h3>${monthSvg(d.monthly)}<div class="legend"><span><b style="background:#C8402A"></b>暖房</span><span><b style="background:repeating-linear-gradient(45deg,#2273B5 0 1.3px,#D6E8F7 1.3px 3px)"></b>冷房（斜線）</span>${d.opL ? `<span><b style="background:#fff;border:1px dashed #555"></b>24時間運転</span><span>年 約${man2(m.elec)}万円（24時間なら約${man2(d.elec24 || 0)}万円）</span>` : `<span>年 約${man2(m.elec)}万円</span>`}</div>${monthTable(d.monthly)}</div>
<div><h3>外皮の部位別の熱損失（W/K）</h3><table class="loss">${d.loss.map(([n, v]) => `<tr><td class="nw">${esc(n)}</td><td class="bar"><div class="lb" style="width:${(v / d.lossMax * 100).toFixed(1)}%"></div></td><td class="r nw">${v.toFixed(1)}</td><td class="r nw sm">${Math.round(v / d.lossTot * 100)}%</td></tr>`).join('')}<tr class="tot"><td>合計</td><td class="sm">外皮面積 ${d.envTotal.toFixed(1)}㎡</td><td class="r">${d.lossTot.toFixed(1)}</td><td></td></tr></table>
<div class="perf">${esc(d.perfLine)}　${esc(d.gradeName)}　概算UA値 <span class="big">${d.ua.toFixed(2)}</span>${Number.isFinite(d.qv) ? `（Q値 ${d.qv.toFixed(2)}）` : ''}${MM ? '（住戸のまわりの面〈隣の住戸との壁・床・天井を含む〉の面積で割った値。一戸建てのUA値とは比べられません）' : '（この建物の形と窓から計算した熱損失の合計÷外皮面積。等級の認定の計算とは異なります）'}<br><span class="sm">${d.opL ? `冷暖房費は時間を決めてエアコンを運転した場合（${esc(d.opL)}）の電気代（${Number(d.price) || 32}円/kWh）。グラフの数字も同じ。点線の枠は24時間運転した場合` : `冷暖房費は24時間エアコンで冷暖房した場合の電気代（${Number(d.price) || 32}円/kWh）`}</span></div></div></div>
${roomPlans(d.rooms)}
<p class="note">周辺の建物は国土交通省 PLATEAU の3D都市モデル、建物は${MM ? '分譲時の図面集' : '販売チラシ'}をもとに作成しているため、建物や窓の面積は実際と異なります。樹木・塀・看板などは含みません。日当たりは窓の面の一部にでも日が当たる時間を数えています。春分と秋分は太陽の通り道がほぼ同じなので、まとめて表示しています。${d.condText ? esc(d.condText) : condNote(d.cond)}</p>
<h3>購入後にかかるお金の累計（住まいの維持費を積み上げ）</h3>${chartSvg(m)}
<div class="legend lg1">${A3_SERIES.filter(([k]) => k !== 'loan' && m.cat[k].some((v) => v)).map(([k, n, , css]) => `<span><b style="background:${css}"></b>${n} ${m.Y}年 約${man(m.cat[k].reduce((t, v) => t + v, 0))}万円</span>`).join('')}</div>

</div></section><section class="col"><div class="fit"><h2>住まいにかかるお金のシミュレーション（購入後${m.Y}年間）</h2>
<h3>購入費用（${kindLabel}）</h3><table><tr><th>項目</th><th class="r">価格</th><th class="r">諸費用</th><th class="r">計</th></tr>${buy}</table>
${m.loan.P ? (() => { const L = m.loan, it = L.interest.reduce((t, v) => t + v, 0), dd = L.deduct.reduce((t, v) => t + v, 0); return `<table class="loan"><tr><td>住宅ローン</td><td class="sm">借入 ${man(L.P)}万円・年${L.rate}%（変動金利。金利は変わらない前提）・${L.years}年・元利均等・ボーナス払いなし。毎月 約${man1(L.pay)}万円、総返済額 約${man(L.total)}万円</td><td class="r nw">利息 <b>約${man(it)}万円</b></td></tr><tr><td>住宅ローン減税</td><td class="sm">${L.lim ? `${LOAN_CAT[L.cat]}${L.used ? '（中古）' : '（新築）'}：年末の残高（${man(L.lim)}万円まで）×0.7%×${L.dy}年${L.kosodate ? '（子育て世帯・若者夫婦世帯）' : ''}。納める税金が控除額以上ある前提` : `${LOAN_CAT[L.cat] || ''}${L.used ? '（中古）' : '（新築）'}は対象外`}</td><td class="r nw"><b>−約${man(dd)}万円</b></td></tr></table>`; })() : ''}
<div class="kpis">${kpis}</div>
${m.used && m.soon ? `<div class="k2" style="color:#C0392B">購入後すぐ必要な修繕 約${man(m.soon)}万円（修繕費に含む）</div>` : ''}<div class="k2">購入後にかかるお金（修繕費＋ランニングコスト）：${m.N}年で約${man(m.R35 + m.RUN35)}万円（月 約${man1((m.R35 + m.RUN35) / (m.N * 12))}万円）／${m.Y}年で約${man(m.R + m.RUN)}万円（月 約${man1((m.R + m.RUN) / (m.Y * 12))}万円）</div><div class="k2">${rbText}</div>
<h3>${MM ? '修繕費（専有部分の設備の交換）' : `修繕費（外装の数量は建物の形から計算。建て替えの目安 築${m.rebuildAge}年）`}${m.used ? `　築${m.age0}年：${esc(d.histNote)}` : ''}</h3>
<table class="rep"><colgroup><col style="width:39%"><col style="width:24%"><col style="width:13%"><col style="width:12%"><col style="width:12%"></colgroup><tr><th>工事</th><th>時期</th><th class="r">1回の金額</th><th class="r nw">${m.N}年の計</th><th class="r nw">${m.Y}年の計</th></tr>${rep}</table>${ren}
<h3>ランニングコスト（毎年かかるお金）</h3><table><tr><th>項目</th><th>計算のもと</th><th class="r">1年目</th><th class="r nw">${m.N}年の計</th><th class="r nw">${m.Y}年の計</th></tr>${run}</table>
${MM ? `<p class="note">設備の交換の時期と金額は当社の目安です（エアコンの買い替えは、内閣府 消費動向調査の平均使用年数 約14年ごと）。修繕・交換の時期は購入からの年数で、費用は次の1年に入れています（${m.N}年後の工事は${m.N}年の計に、${m.Y}年後の工事は${m.Y}年の計に含みません）。周期を過ぎた交換は「購入後すぐ」に入れています。固定資産税・都市計画税は、東京23区の税率と住宅用地の特例で計算し、建物の評価額はマンション（RC・SRC）の補正率で下げています（自動の評価額は専有面積×20万円×補正率の概算です）。評価額は3年ごとに見直されます。火災・地震保険＋家財保険は、同じ年額が続くものとしています。管理費・修繕積立金は、入力した月額と値上がりの想定で計算しています。修繕積立金の一時金、内装の張り替え、専有部分の配管の更新、駐車場・駐輪場の使用料は含みません。物価の上昇は見込んでいません。</p>` : `<p class="note">数量は販売チラシをもとに作成した建物の形から計算（外周${d.q.perim.toFixed(1)}m・軒の高さ${d.q.eave.toFixed(1)}m・${d.q.floors}階建て）。単価は当社が取った2026年の見積もりから。${d.optNote}周期は外壁材・屋根材ごとの当社の目安で、3年以内に重なる工事は足場1回にまとめています。設備の交換・防蟻処理の単価は当社の目安です。${cvNote(d)}修繕・交換の時期は購入からの年数で、費用は次の1年に入れています（${m.N}年後の工事は${m.N}年の計に、${m.Y}年後の工事は${m.Y}年の計に含みません）。時期が来るものは、建て替えの目安に関係なくすべて入れています。建て替えの費用は入れていません。${m.used ? '中古は周期を過ぎた工事を「購入後すぐ」に入れています。' : ''}税額は東京23区の計算で、実際は都税事務所の評価で決まります。地震保険は長期契約の割引を含みません。${m.equip.some((e) => e.k === 'ac') ? '付帯部（雨どいなど）の塗装・内装は含みません。' : '付帯部（雨どいなど）の塗装・内装・エアコンの交換は含みません。'}物価の上昇は見込んでいません。</p>`}
</div></section></div></div><script>(function(){
/* 列の中身がA3の1枚に入りきらないときだけ、その列を必要な分だけ縮小して収める（文字が切れないように）。印刷では画面より折り返しが増えることがあるので、下に約4mmの余裕を残す。縮めると幅が広がってグラフも高くなるので、収まるまで繰り返す */
function fit(){document.querySelectorAll('.col').forEach(function(c){var f=c.querySelector('.fit');if(!f)return;f.style.transform='';f.style.width='';var H=c.clientHeight-14,h=f.scrollHeight;if(h<=H)return;var k=1;for(var i=0;i<40&&k>0.6&&f.scrollHeight*k>H;i++){k=Math.max(0.6,Math.min(k-0.005,H/f.scrollHeight));f.style.width=(100/k)+'%';}f.style.transform='scale('+k+')';});}
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);window.addEventListener('load',fit);window.addEventListener('beforeprint',fit);fit();
})();</script></body></html>`;
}
