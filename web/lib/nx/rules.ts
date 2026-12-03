/* 「規則」頁的純邏輯（§9h）：把排課、考場的每一條規則列出來，編號、白話。
   - 可調整的規則：文字由目前的設定產生（RULE_KEYS 的 get），所以畫面上寫的永遠是系統現在真的在用的值。
   - 系統固定的規則：照 core.js 的 why／evaluate、examCore.ts 的 evaluate 寫的硬性檢查，改程式才能改。
   - 白名單（KeyDef）：可以改的設定、型別、範圍。手動、AI、復原、老師的建議都只能改白名單裡的 key，一律經過 checkValue。
   - 影響：用新的設定重新檢查目前的正式課表（schedProblems）、目前的考場排法（examCore.evaluate），比較衝突多了幾個、少了幾個。
   - 異動紀錄：staff/ruleLog（JSON），每一筆記誰、什麼時候、哪幾條從什麼改成什麼、手動或 AI；復原＝反向再改一次。
   排課演算法、考場演算法、印出的格式一律不動，這裡只讀寫設定。 */
import AI_JS from "../../../ai.js";
import { CORE } from "../core";
import type { DiffOps } from "../legacy";
import type { TermRecords } from "../model";
import type { RcData } from "../types";
import { CORE_COLS, planOnD } from "./apply";
import { evaluate, GN, svOff, SV, type ExamD, type ExSession } from "./examCore";
import { examOps, loadExam } from "./examData";
import { build } from "./examOut";
import { X } from "./sched";
import { schedProblems } from "./suggest";

export type Tab = "sched" | "exam";
export type Val = boolean | number | string;
export interface KeyDef {
  key: string;
  /** 短名稱（給 AI、預覽、紀錄看） */
  label: string;
  type: "bool" | "int" | "enum";
  min?: number;
  max?: number;
  opts?: [string, string][];
  /** 數字的特別意思（例：0＝不限） */
  note?: string;
}
export interface Rule {
  no: number;
  id: string;
  text: string;
  /** 系統固定（改程式才能改） */
  fixed: boolean;
  /** 這一條可以改的設定（白名單的 key） */
  keys?: string[];
  /** 在別的頁面改 */
  link?: { href: string; label: string };
}
export interface Change {
  key: string;
  from: Val;
  to: Val;
  ruleNo?: number;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const S = (D: { settings?: unknown }) => ((D.settings || {}) as Record<string, unknown>);
const num = (v: unknown, d: number) => (v === "" || v == null || isNaN(+(v as number)) ? d : +(v as number));
const join = (a: string[]) => a.join("、");
const SCHOOL = "/admin/settings/school/?step=";

/* ═════════ 排課 ═════════ */

/** 彈性鎖課的科目：抽離課的科目、已經設了上限或留連堂的科目 */
export function lockSubjects(D: RcData): string[] {
  const st = S(D),
    cap = (st.lockCap || {}) as Record<string, unknown>;
  const a = new Set<string>();
  D.groups.forEach((g) => {
    if ((g.mode || "抽離") === "抽離" && g.subject) a.add(String(g.subject));
  });
  Object.keys(cap).forEach((k) => a.add(k));
  dblList(st).forEach((k) => a.add(k));
  const o = (x: string) => (MAIN.indexOf(x) + 1 || 99);
  return [...a].sort((x, y) => o(x) - o(y) || x.localeCompare(y, "zh-Hant"));
}
const MAIN = ["國文", "英文", "數學", "社會", "自然"];
const dblList = (st: Record<string, unknown>) => String(st.lockDouble || "").split(/[,，、\s]+/).filter(Boolean);

/** 排課的白名單（目前的資料決定有哪幾科） */
export function schedKeys(D: RcData): KeyDef[] {
  const k: KeyDef[] = [
    { key: "lockMode", label: "鎖課方式", type: "enum", opts: [["same", "原班同一節上同一科"], ["flex", "彈性鎖課"]] },
    { key: "regClash", label: "任課老師不被兩班同時鎖課", type: "bool" },
    { key: "classClash", label: "同一班同一節不上兩科", type: "bool" },
    { key: "roomCheck", label: "組數不超過教室數", type: "bool" },
    { key: "maxDay", label: "同一門課一天最多幾節", type: "int", min: 1, max: 9 },
    { key: "tRun", label: "老師連續上課最多幾節", type: "int", min: 1, max: 9 },
    { key: "sDay", label: "學生一天抽離最多幾節", type: "int", min: 1, max: 9 },
  ];
  lockSubjects(D).forEach((sj) => {
    k.push({ key: "lockCap." + sj, label: sj + "每週最多鎖幾節", type: "int", min: 0, max: 15, note: "0＝沒有設上限" });
    k.push({ key: "lockDouble." + sj, label: sj + "鎖到剩 1 節時留連堂", type: "bool" });
  });
  k.push(
    { key: "keepFix", label: "盡量排回手排鎖課的節次", type: "bool" },
    { key: "grace", label: "超過幾分鐘算遲到", type: "int", min: 0, max: 60 },
    { key: "otCap", label: "每人每週超鐘點上限", type: "int", min: 0, max: 30, note: "0＝不限" },
    { key: "otCountExtra", label: "外加課算進超鐘點", type: "bool" },
  );
  return k;
}

/** 設定現在的值（和 core.js compile、點名、超鐘點讀的方式一樣） */
export function schedGet(D: RcData, key: string): Val {
  const st = S(D);
  if (key.startsWith("lockCap.")) {
    const v = +((st.lockCap || {}) as Record<string, number>)[key.slice(8)];
    return v > 0 ? v : 0;
  }
  if (key.startsWith("lockDouble.")) return dblList(st).includes(key.slice(11));
  switch (key) {
    case "lockMode":
      return st.lockMode === "flex" ? "flex" : "same";
    case "regClash":
    case "classClash":
    case "roomCheck":
    case "keepFix":
      return st[key] !== false;
    case "maxDay":
      return Math.max(1, num(st.maxDay, 1));
    case "tRun":
    case "sDay":
      return Math.max(1, num(st[key], 3));
    case "grace": {
      const g = Number(st.grace);
      return g >= 0 ? g : 5;
    }
    case "otCap": {
      const v = +(st.otCap as number);
      return isFinite(v) && v > 0 ? v : 0;
    }
    case "otCountExtra":
      return !!st.otCountExtra;
  }
  throw new Error("不認得的設定：" + key);
}
export function schedSet(D: RcData, key: string, v: Val): void {
  if (!D.settings || typeof D.settings !== "object") D.settings = {};
  const st = D.settings as Record<string, unknown>;
  if (key.startsWith("lockCap.")) {
    const c = { ...((st.lockCap || {}) as Record<string, number>) };
    if (+v > 0) c[key.slice(8)] = +v;
    else delete c[key.slice(8)];
    st.lockCap = c;
    return;
  }
  if (key.startsWith("lockDouble.")) {
    const sj = key.slice(11),
      a = dblList(st).filter((x) => x !== sj);
    if (v) a.push(sj);
    st.lockDouble = a.join(" ");
    return;
  }
  if (key === "otCountExtra" || key === "otCap") {
    if (v) st[key] = key === "otCap" ? +v : true;
    else delete st[key];
    return;
  }
  st[key] = v;
}

const cnt = (a: unknown) => (Array.isArray(a) ? a.length : 0);

/** 排課的每一條規則（編號從 1 開始；可調整的在前、系統固定的在後） */
export function schedRules(D: RcData, opt: { staff?: boolean } = {}): Rule[] {
  const g = (k: string) => schedGet(D, k);
  const flex = g("lockMode") === "flex";
  const out: Omit<Rule, "no">[] = [];
  const add = (id: string, text: string, keys?: string[], link?: Rule["link"]) => out.push({ id, text, fixed: false, keys, link });
  const fix = (id: string, text: string) => out.push({ id, text, fixed: true });
  const st = S(D);

  add("lockMode", flex ? "彈性鎖課：原班鎖不到同一科就改鎖其他主科，都鎖不到就不鎖（排完再配鎖課）" : "鎖課：抽離課的那一節，原班要上同一科", ["lockMode"]);
  add(
    "regClash",
    flex
      ? "任課老師同一節被兩班鎖課：彈性鎖課時不檢查（配鎖課時一位老師一節只鎖一班）"
      : g("regClash")
        ? "原班任課老師同一節不能被兩個班鎖住，也不能同時在資源班上課"
        : "不檢查原班任課老師同一節被兩個班鎖住",
    ["regClash"],
  );
  add("classClash", flex ? "同一班同一節被兩科抽離課鎖住：彈性鎖課時不檢查" : g("classClash") ? "同一班同一節只能被一科抽離課鎖住" : "不檢查同一班同一節被兩科抽離課鎖住", ["classClash"]);
  const nr = D.rooms.length,
    spare = D.rooms.filter((r) => r.spare).length;
  add(
    "roomCheck",
    g("roomCheck") ? "同一節的組數不超過教室數（" + nr + " 間" + (spare ? "，含備用 " + spare + " 間" : "") + "），同一間教室同一節不能被兩組指定" : "不檢查教室數與指定教室",
    ["roomCheck"],
  );
  add("maxDay", "同一門課一天最多 " + g("maxDay") + " 節（盡量）", ["maxDay"]);
  add("tRun", "資源班老師連續上課最多 " + g("tRun") + " 節（盡量；隔著午休就重算）", ["tRun"]);
  add("sDay", "學生一天抽離最多 " + g("sDay") + " 節（盡量）", ["sDay"]);
  const cap = (st.lockCap || {}) as Record<string, number>,
    capSet = Object.keys(cap).filter((k) => cap[k] > 0);
  lockSubjects(D).forEach((sj) => {
    const c = g("lockCap." + sj) as number,
      dbl = g("lockDouble." + sj) as boolean;
    let t: string;
    if (capSet.length && !c) t = sj + "不鎖課（各科上限裡沒有" + sj + "）";
    else if (!c) t = sj + "每週鎖課不設上限" + (dbl ? "（沒有上限時不用留連堂）" : "");
    else t = sj + "每週最多鎖 " + c + " 節" + (dbl ? "，鎖到只剩 1 節或全鎖時，要留兩節相連（連堂）" : "，不用留連堂");
    add("lock:" + sj, (flex ? "" : "（彈性鎖課才用）") + t, ["lockCap." + sj, "lockDouble." + sj]);
  });
  const nFix = cnt(D.lockFix);
  add("keepFix", (flex ? "" : "（彈性鎖課才用）") + (g("keepFix") ? "盡量排回手排鎖課的節次（" + nFix + " 節）" : "不必排回手排鎖課的節次（" + nFix + " 節）"), ["keepFix"]);
  add("grace", "上課超過 " + g("grace") + " 分鐘點名算遲到", ["grace"]);
  add("otCap", g("otCap") ? "每位老師每週超鐘點最多 " + g("otCap") + " 節（老師自己填的更少時照老師的）" : "超鐘點不設全校上限（照每位老師願意的節數）", ["otCap"]);
  add("otCountExtra", g("otCountExtra") ? "外加課算進超鐘點" : "外加課不算超鐘點（另列外加節數）", ["otCountExtra"]);

  // 結構：只列數量，到負責的那一頁改
  const OB = D.offBy || {},
    has = (k: string) => cnt(OB[k]) > 0;
  const grades = Object.keys(OB)
    .filter((k) => /^g:/.test(k) && has(k))
    .map((k) => (CORE.GRADE[+k.slice(2)] || k.slice(2)) + " " + cnt(OB[k]) + " 節");
  const off = SCHOOL + "off";
  add("blocked", "全校共同不排課：" + (cnt(D.blocked) ? cnt(D.blocked) + " 節" : "沒有"), undefined, { href: off, label: "不排課時段" });
  add("gradeOff", "年級不排課：" + (grades.length ? join(grades) : "沒有"), undefined, { href: off, label: "不排課時段" });
  const cOff = new Set(Object.keys(OB).filter((k) => /^[ck]:/.test(k) && has(k)).map((k) => k.slice(2)));
  add("clsOff", "班級不排課（只是不能鎖課）：" + (cOff.size ? cOff.size + " 班" : "沒有"), undefined, { href: off, label: "不排課時段" });
  const sets = (D.sets || []).filter((x) => cnt(x.off));
  add("setOff", "學生群組不排課：" + (sets.length ? sets.length + " 組" : "沒有"), undefined, { href: off, label: "不排課時段" });
  if (opt.staff) {
    const n = Object.keys(OB).filter((k) => /^s:/.test(k) && has(k)).length;
    add("stuOff", "學生個人不排課：" + (n ? n + " 位" : "沒有"), undefined, { href: off, label: "不排課時段" });
  }
  const tOff = D.teachers.filter((t) => cnt(t.off));
  add("tOff", "老師不排課：" + (tOff.length ? tOff.length + " 位老師，共 " + tOff.reduce((n, t) => n + cnt(t.off), 0) + " 節" : "沒有"), undefined, {
    href: SCHOOL + "tea",
    label: "老師與任課",
  });
  const fixed = D.groups.filter((x) => cnt(x.fixed));
  add("fixed", "固定時段：" + (fixed.length ? fixed.length + " 門課" : "沒有"), undefined, { href: "/admin/sched/?step=groups", label: "開課" });
  const ex = D.periods.filter((p) => p.extra).length;
  add("env", "教室 " + nr + " 間" + (spare ? "（備用 " + spare + " 間）" : "") + "；每天 " + D.periods.length + " 節" + (ex ? "，其中外加時段 " + ex + " 節" : ""), undefined, {
    href: SCHOOL + "env",
    label: "教室與作息",
  });
  const hol = cnt(st.noClass);
  add("dates", "學期：" + (st.dates ? String(st.dates) : "還沒填起訖") + (hol ? "；放假日 " + hol + " 筆" : ""), undefined, { href: "/admin/sched/?step=out", label: "輸出" });

  // 系統固定（core.js why／evaluate）
  fix("un", "每門課每週要排滿節數，沒排進去的列為問題");
  fix("teacher", "同一位資源班老師同一節只能上一組");
  fix("student", "同一位學生同一節只能在一組");
  fix("dup", "同一門課的兩節不能排在同一格");
  fix("extra", "抽離課不能排在外加時段；外加課只能排在外加時段");
  fix("blockedFix", "全校共同不排課的時段，什麼課都不能排");
  fix("tOffFix", "資源班老師不排課的時段，他的課不能排（固定時段也一樣）");
  fix("stuOffFix", "年級、班級、學生群組、學生個人不排課的時段，課不能排（固定時段除外）");
  fix("fixedFix", "固定時段的課：年級、班級、學生的不排課不擋，老師不排課與衝堂照算");
  fix("kSplit", "班級不排課的時段只是不能鎖課：要鎖課的抽離課不能排，不鎖課的課和外加課可以排（固定時段除外）");
  fix("regOff", "原班任課老師不排課的時段，要鎖課的抽離課不能排（彈性鎖課時不擋，改鎖別科）");
  fix("spare", "備用教室平常不用，教室不夠時才用；指定的教室優先，其次照老師偏好的志願");
  fix("brk", "中間隔著午休等的兩節不算相連（連續上課、連堂都一樣）");
  return out.map((r, i) => ({ ...r, no: i + 1 }));
}

/* ═════════ 考場（一份段考 exam/{eid}） ═════════ */

const SES_PROPS = ["oralCap", "waitExam", "extMin", "extMode", "split", "oralSep", "noRead"] as const;
type SesProp = (typeof SES_PROPS)[number];
export const sesName = (s: ExSession) => s.date + " " + s.subject + (s.makeup ? "（補）" : "");

export function examKeys(E: ExamD): KeyDef[] {
  const k: KeyDef[] = [
    { key: "smallMax", label: "有獨立需求的試場最多幾人", type: "int", min: 1, max: 99, note: "99＝不限" },
    { key: "pref", label: "排列偏好（0＝盡量少用教室，100＝盡量少換試場）", type: "int", min: 0, max: 100 },
  ];
  SV.forEach((v) => k.push({ key: "svcOff." + v.id, label: "這次段考不排「" + v.name + "」", type: "bool" }));
  E.sessions.forEach((s) => {
    const n = sesName(s);
    k.push(
      { key: "oralCap@" + s.id, label: n + "：口頭學生每間最多幾人", type: "int", min: 1, max: 99, note: "99＝不限" },
      { key: "waitExam@" + s.id, label: n + "：自習等候教室開放考試", type: "bool" },
      { key: "extMin@" + s.id, label: n + "：延長幾分鐘", type: "int", min: 0, max: 60 },
      { key: "extMode@" + s.id, label: n + "：延長在考試前或後", type: "enum", opts: [["before", "提前"], ["after", "延後"]] },
      { key: "split@" + s.id, label: n + "：要分年級", type: "bool" },
      { key: "oralSep@" + s.id, label: n + "：口頭學生和其他學生分開", type: "bool" },
      { key: "noRead@" + s.id, label: n + "：不提供誦讀", type: "bool" },
    );
  });
  return k;
}
const sesOf = (E: ExamD, key: string): [SesProp, ExSession] => {
  const i = key.indexOf("@"),
    p = key.slice(0, i) as SesProp,
    s = E.sessions.find((x) => x.id === key.slice(i + 1));
  if (!s || !SES_PROPS.includes(p)) throw new Error("不認得的設定：" + key);
  return [p, s];
};
export function examGet(E: ExamD, key: string): Val {
  const st = S(E);
  if (key === "smallMax") return +(st.smallMax as number) > 0 ? Math.min(99, +(st.smallMax as number)) : 99;
  if (key === "pref") return st.pref == null ? 50 : +(st.pref as number);
  if (key.startsWith("svcOff.")) return svOff(E).includes(key.slice(7));
  const [p, s] = sesOf(E, key);
  if (p === "oralCap") return Math.min(99, capOrNone(s.oralCap));
  if (p === "extMin") return +s.extMin || 0;
  if (p === "extMode") return s.extMode === "before" ? "before" : "after";
  return !!s[p];
}
const capOrNone = (v: unknown) => (v === "" || v == null ? 99 : +(v as number));
export function examSet(E: ExamD, key: string, v: Val): void {
  if (!E.settings) E.settings = {};
  if (key === "smallMax" || key === "pref") {
    E.settings[key] = +v;
    return;
  }
  if (key.startsWith("svcOff.")) {
    const id = key.slice(7),
      a = svOff(E).filter((x) => x !== id);
    if (v) a.push(id);
    if (a.length) E.settings.svcOff = SV.map((x) => x.id).filter((x) => a.includes(x));
    else delete E.settings.svcOff;
    return;
  }
  const [p, s] = sesOf(E, key);
  if (p === "oralCap") s.oralCap = +v >= 99 ? "" : +v;
  else if (p === "extMin") s.extMin = +v;
  else if (p === "extMode") s.extMode = String(v);
  else s[p] = !!v;
}

/** 依值分組：「8 人：12/1 數學、12/2 國文；2 人：12/1 作文」；全部一樣就只寫值 */
function byVal(E: ExamD, f: (s: ExSession) => string): string {
  const m = new Map<string, string[]>();
  E.sessions.forEach((s) => {
    const v = f(s);
    m.set(v, [...(m.get(v) || []), sesName(s)]);
  });
  if (m.size === 1) return [...m.keys()][0];
  return [...m].map(([v, a]) => v + "：" + join(a)).join("；");
}
const which = (E: ExamD, f: (s: ExSession) => boolean) => {
  const a = E.sessions.filter(f).map(sesName);
  return a.length ? join(a) : "沒有";
};

/** 考場的每一條規則。settings＝false：讀不到這份段考的設定（老師、檢視只讀得到考程與教室） */
export function examRules(E: ExamD, opt: { settings?: boolean; href?: string } = {}): Rule[] {
  const known = opt.settings !== false;
  const href = opt.href || "/admin/exam/";
  const out: Omit<Rule, "no">[] = [];
  const add = (id: string, text: string, keys?: string[], link?: Rule["link"]) => out.push({ id, text, fixed: false, keys, link });
  const fix = (id: string, text: string) => out.push({ id, text, fixed: true });
  const ids = (p: SesProp) => E.sessions.map((s) => p + "@" + s.id);
  const g = (k: string) => examGet(E, k);
  const set = { href: href + (href.includes("?") ? "&" : "?") + "step=set", label: "考程與教室" };

  if (known) {
    const sm = g("smallMax") as number;
    add("smallMax", sm >= 99 ? "有獨立（人數調整）需求的學生，那一間人數不設上限" : "有獨立（人數調整）需求的學生，那一間最多 " + sm + " 人", ["smallMax"]);
    const pf = g("pref") as number;
    add("pref", "排列偏好 " + pf + "：" + (pf < 50 ? "盡量少用教室（學生可能多換幾次試場）" : pf > 50 ? "盡量少換試場（可能多用教室）" : "少用教室和少換試場兩者平衡"), ["pref"]);
    const offs = svOff(E).map((id) => SV.find((v) => v.id === id)!.name);
    add("svcOff", offs.length ? "這次段考不排：" + join(offs) : "延長、誦讀、口頭、電腦、獨立五種服務都排", SV.map((v) => "svcOff." + v.id));
    const gs = Array.isArray(E.settings.grades) && E.settings.grades.length ? E.settings.grades : null;
    add("grades", "考的年級：" + (gs ? join(gs.map((x) => (GN[x] || x) + "年級")) : "全部"), undefined, set);
  } else {
    add("smallMax", "有獨立（人數調整）需求的學生，那一間的人數上限（管理者設定）");
    add("pref", "排列偏好：少用教室或少換試場（管理者設定）");
    add("svcOff", "這次段考排哪幾種服務（管理者設定）");
  }
  if (E.sessions.length) {
    add("oralCap", "口頭作答的學生每間最多：" + byVal(E, (s) => (capOrNone(s.oralCap) >= 99 ? "不限" : capOrNone(s.oralCap) + " 人")), ids("oralCap"));
    add("waitExam", "自習等候教室開放考試的節次：" + which(E, (s) => !!s.waitExam), ids("waitExam"));
    add(
      "ext",
      "延長作答：" + byVal(E, (s) => (+s.extMin ? (s.extMode === "before" ? "提前 " : s.extMode === "after" ? "延後 " : "不延長 ") + (+s.extMin) + " 分鐘" : "不延長")),
      [...ids("extMin"), ...ids("extMode")],
    );
    add("split", "要分年級（同一間不混年級）的節次：" + which(E, (s) => !!s.split), ids("split"));
    add("oralSep", "口頭學生要和其他學生分開的節次：" + which(E, (s) => !!s.oralSep), ids("oralSep"));
    add("noRead", "不提供誦讀的節次：" + which(E, (s) => !!s.noRead), ids("noRead"));
  } else add("sessions", "考程：還沒有節次", undefined, set);
  const ty = (t: string) => E.rooms.filter((r) => (r.type || "normal") === t).length;
  const parts = [["normal", "一般"], ["spare", "備用"], ["pc", "電腦"], ["wait", "自習等候"]].filter(([t]) => ty(t)).map(([t, n]) => n + " " + ty(t));
  add("rooms", "試場教室 " + E.rooms.length + " 間" + (parts.length ? "（" + join(parts) + "）" : "") + "，容量照教室設定", undefined, set);

  // 系統固定（examCore.ts compile／evaluate）
  fix("place", "有服務的學生，每一科都要排進一間試場（沒排進去算違規）");
  fix("cap", "試場人數不能超過容量（自習等候的學生也算進去）");
  fix("wait", "自習等候教室只有開放考試的節次能當試場");
  fix("pc", "需要電腦作答的學生要排在電腦教室（有電腦教室時）；不需要的不排電腦教室");
  fix("oralWait", "口頭作答的學生不能和自習等候的學生同一間");
  fix("oralCapFix", "口頭學生人數不能超過那一節的上限；有獨立需求學生的試場人數不能超過上限");
  fix("splitFix", "要分年級的節次，同一間不能混年級");
  fix("roomTime", "同一間試場前後兩節，時間（含延長）不能重疊");
  fix("stuTime", "同一位學生前後兩科，時間（含延長）不能重疊");
  fix("extTogether", "延長作答的學生盡量在同一間（分年級的節次是同一年級在同一間）");
  fix("makeup", "改到補考節的學生，正考時段待在自習等候教室，人數不超過容量");
  fix("multi", "同一年級同一科有兩節以上正式節次時，每一節各排一次");
  fix("oralMix", "口頭學生盡量不和其他學生混在同一間（要分開的節次一定要分開）");
  return out.map((r, i) => ({ ...r, no: i + 1 }));
}

/* ═════════ 檢查值、套用 ═════════ */

/** 檢查一個值：回傳轉好的值，或不合格的原因 */
export function checkValue(def: KeyDef | undefined, v: unknown): { ok: true; v: Val } | { ok: false; why: string } {
  if (!def) return { ok: false, why: "不能改的設定" };
  if (def.type === "bool") {
    if (typeof v === "boolean") return { ok: true, v };
    if (v === "true" || v === "false") return { ok: true, v: v === "true" };
    return { ok: false, why: def.label + "只能是是或否" };
  }
  if (def.type === "int") {
    const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+$/.test(v.trim()) ? +v : NaN;
    if (!Number.isInteger(n)) return { ok: false, why: def.label + "要是整數" };
    if (n < def.min! || n > def.max!) return { ok: false, why: def.label + "要在 " + def.min + "～" + def.max + " 之間" };
    return { ok: true, v: n };
  }
  const s = String(v);
  if (!def.opts!.some(([o]) => o === s)) return { ok: false, why: def.label + "只能是 " + def.opts!.map((o) => o[1]).join("或") };
  return { ok: true, v: s };
}

/** 值的白話（預覽、紀錄） */
export function valText(def: KeyDef | undefined, v: Val): string {
  if (!def) return String(v);
  if (def.type === "bool") return v ? "是" : "否";
  if (def.type === "enum") return (def.opts!.find((o) => o[0] === v) || [v, String(v)])[1];
  if (def.note && /^0＝/.test(def.note) && v === 0) return def.note.slice(2);
  if (def.note && /^99＝/.test(def.note) && v === 99) return def.note.slice(3);
  return String(v);
}

export const ruleOfKey = (rules: Rule[], key: string) => rules.find((r) => (r.keys || []).includes(key));

/** 套用到 D／E 的副本（只用白名單；值不合格就丟錯） */
export function applySched(D: RcData, changes: Change[]): void {
  const defs = schedKeys(D);
  changes.forEach((c) => {
    const r = checkValue(
      defs.find((d) => d.key === c.key),
      c.to,
    );
    if (!r.ok) throw new Error(r.why);
    schedSet(D, c.key, r.v);
  });
}
export function applyExam(E: ExamD, changes: Change[]): void {
  const defs = examKeys(E);
  changes.forEach((c) => {
    const r = checkValue(
      defs.find((d) => d.key === c.key),
      c.to,
    );
    if (!r.ok) throw new Error(r.why);
    examSet(E, c.key, r.v);
  });
}

/* ═════════ 影響：用新的設定重新檢查目前的排法 ═════════ */
export interface Impact {
  before: number;
  after: number;
  /** 新出現的衝突、消失的衝突（文字） */
  added: string[];
  removed: string[];
  /** 彈性鎖課：鎖不到的節次（前、後） */
  open?: [number, number];
}
function diffMsgs(a: string[], b: string[]): Impact {
  const ca = new Map<string, number>(),
    cb = new Map<string, number>();
  a.forEach((m) => ca.set(m, (ca.get(m) || 0) + 1));
  b.forEach((m) => cb.set(m, (cb.get(m) || 0) + 1));
  const added: string[] = [],
    removed: string[] = [];
  cb.forEach((n, m) => {
    for (let i = ca.get(m) || 0; i < n; i++) added.push(m);
  });
  ca.forEach((n, m) => {
    for (let i = cb.get(m) || 0; i < n; i++) removed.push(m);
  });
  return { before: a.length, after: b.length, added, removed };
}
function openLocks(D: RcData): number | null {
  const M = CORE.compile(D);
  if (!M.flex) return null;
  const S0 = CORE.toState(M, D);
  return (X.assignLocks(M, S0.slot) as { open: unknown[] }).open.length;
}
/** 排課：目前的正式課表（不看草稿）在新設定下多了、少了哪些衝突 */
export function schedImpact(D: RcData, changes: Change[]): Impact {
  const D2 = clone(D);
  applySched(D2, changes);
  const r = diffMsgs(
    schedProblems(D, false).map((p) => p.m),
    schedProblems(CORE.normalize(D2), false).map((p) => p.m),
  );
  const o1 = openLocks(D),
    o2 = openLocks(D2);
  if (o1 != null || o2 != null) r.open = [o1 || 0, o2 || 0];
  return r;
}
function examMsgs(E: ExamD): string[] {
  const X2 = build(clone(E));
  const out = { msgs: [] as { t: number; r: number; lvl: string; m: string }[], unassigned: 0 };
  evaluate(X2.M, X2.ST, out);
  const M = X2.M;
  return out.msgs
    .filter((m) => m.lvl === "err")
    .map((m) => (m.t >= 0 ? sesName(M.ses[m.t].ref) + " " : "") + (m.r >= 0 ? M.rooms[m.r].name + "：" : "") + m.m)
    .concat(out.unassigned ? ["未排入 " + out.unassigned + " 科次"] : []);
}
/** 考場：目前的考場排法在新設定下多了、少了哪些違規 */
export function examImpact(E: ExamD, changes: Change[]): Impact {
  const E2 = clone(E);
  applyExam(E2, changes);
  return diffMsgs(examMsgs(E), examMsgs(E2));
}

/* ═════════ AI：只送規則清單和白名單，回來的一律嚴格檢查 ═════════ */
type Scrub = { finalize(D: RcData, req: Record<string, unknown>, opt: { names: boolean }): Record<string, unknown> & { prompt: string } };
const AIX = AI_JS as unknown as Scrub;

export const RULES_SYS =
  "你是國中資源班管理系統的設定助理。老師用中文描述想怎麼改規則，你只能從「可以改的設定」裡挑 key，給出新的值（在範圍內、型別正確）。" +
  "「系統固定」的規則不能用設定改：老師要改那種規則時，放進 notPossible，並寫出是第幾條。不要捏造 key，不確定就不要改。";

const T_ = (s: string) => ({ type: "STRING", description: s });
export const RULES_SCHEMA = {
  type: "OBJECT",
  properties: {
    changes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { key: T_("設定的 key，只能用清單裡的"), from: T_("現在的值"), to: T_("新的值（是否寫 true／false，數字寫阿拉伯數字，選項寫代碼）"), ruleNo: { type: "INTEGER", description: "是第幾條規則" } },
        required: ["key", "to", "ruleNo"],
      },
    },
    notPossible: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { text: T_("老師想改、但屬於系統固定的部分，用一句話寫"), ruleNo: { type: "INTEGER", description: "是第幾條規則（沒有對應的寫 0）" } }, required: ["text"] },
    },
    explain: T_("給老師看的一兩句說明"),
  },
  required: ["changes", "explain"],
};

const defLine = (d: KeyDef, cur: Val) =>
  d.key + "｜" + d.label + "｜" + (d.type === "bool" ? "true/false" : d.type === "int" ? "整數 " + d.min + "～" + d.max + (d.note ? "（" + d.note + "）" : "") : "選項 " + d.opts!.map((o) => o[0] + "＝" + o[1]).join("、")) + "｜現在 " + String(cur);

/** 要送給 AI 的內容：規則清單、白名單（含現在的值）、老師寫的話（學生、老師姓名換成代號）。沒有任何名冊資料 */
export function rulesAiRequest(o: { tab: Tab; rules: Rule[]; defs: KeyDef[]; cur: (k: string) => Val; text: string; D: RcData }): Record<string, unknown> & { prompt: string } {
  const lines = o.rules.map((r) => r.no + ". " + r.text + "（" + (r.fixed ? "系統固定" : r.keys && r.keys.length ? "可調整：" + r.keys.join("、") : "可調整：在別的頁面改") + "）");
  const prompt =
    (o.tab === "sched" ? "【排課規則】" : "【考場規則】") +
    "\n" +
    lines.join("\n") +
    "\n\n【可以改的設定】key｜意思｜型別與範圍｜現在的值\n" +
    o.defs.map((d) => defLine(d, o.cur(d.key))).join("\n") +
    "\n\n【老師想怎麼改】\n" +
    String(o.text || "").trim().slice(0, 1000);
  return AIX.finalize(o.D, { system: RULES_SYS, prompt, schema: RULES_SCHEMA, kind: "rules" }, { names: false });
}

export interface AiCheck {
  changes: Change[];
  bad: string[];
  notPossible: { text: string; ruleNo: number }[];
  explain: string;
}
/** AI 的回覆 → 合格的變更（白名單、型別、範圍都對才算；同一個 key 只取第一個；和現在一樣的略過） */
export function checkAi(json: unknown, rules: Rule[], defs: KeyDef[], cur: (k: string) => Val): AiCheck {
  const j = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const out: AiCheck = { changes: [], bad: [], notPossible: [], explain: String(j.explain || "").slice(0, 500) };
  const list = Array.isArray(j.changes) ? j.changes.slice(0, 40) : [];
  const seen = new Set<string>();
  list.forEach((c) => {
    const x = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
    const key = String(x.key || "");
    const def = defs.find((d) => d.key === key);
    if (!def) return void out.bad.push("不認得的設定「" + key.slice(0, 40) + "」，沒有採用");
    if (seen.has(key)) return void out.bad.push(def.label + "重複，只採用第一個");
    const r = checkValue(def, x.to);
    if (!r.ok) return void out.bad.push(r.why + "，沒有採用");
    seen.add(key);
    const from = cur(key);
    if (from === r.v) return;
    const rule = ruleOfKey(rules, key);
    out.changes.push({ key, from, to: r.v, ruleNo: rule ? rule.no : undefined });
  });
  (Array.isArray(j.notPossible) ? j.notPossible.slice(0, 10) : []).forEach((n) => {
    const x = (n && typeof n === "object" ? n : {}) as Record<string, unknown>;
    const t = String(x.text || "").trim().slice(0, 300);
    const no = Number.isInteger(x.ruleNo) && rules.some((r) => r.no === x.ruleNo) ? (x.ruleNo as number) : 0;
    if (t) out.notPossible.push({ text: t, ruleNo: no });
  });
  return out;
}

/* ═════════ 異動紀錄（staff/ruleLog）與寫入 ═════════ */
export interface LogItem {
  key: string;
  label: string;
  ruleNo?: number;
  from: Val;
  to: Val;
  /** 白話的值（例：彈性鎖課、不限），紀錄照當時的寫法顯示 */
  fromText?: string;
  toText?: string;
}
export interface LogEntry {
  id: string;
  at: number;
  by: string;
  byUid: string;
  tab: Tab;
  eid?: string;
  via: "手動" | "AI" | "建議" | "復原";
  items: LogItem[];
  /** 已經復原（復原那一筆的 id） */
  undone?: string;
  /** 這一筆是復原哪一筆 */
  undoOf?: string;
  /** 從哪一份建議來的 */
  reqId?: string;
}
export const LOG_ID = "ruleLog";
export const LOG_MAX = 100;

export function readLog(R: Pick<TermRecords, "staff">): LogEntry[] {
  const d = (R.staff || {})[LOG_ID];
  if (!d || typeof d.json !== "string") return [];
  try {
    const j = JSON.parse(d.json) as { list?: LogEntry[] };
    return Array.isArray(j.list) ? j.list : [];
  } catch {
    return [];
  }
}
function logOp(R: Pick<TermRecords, "staff">, e: LogEntry, mark?: { id: string; undone: string }): DiffOps["set"][number] {
  const list = readLog(R).map((x) => (mark && x.id === mark.id ? { ...x, undone: mark.undone } : x));
  list.push(e);
  return { col: "staff", id: LOG_ID, data: { json: JSON.stringify({ list: list.slice(-LOG_MAX) }) } };
}

export interface Who {
  uid: string;
  name: string;
}
const newId = (at: number) => "r" + at.toString(36) + Math.random().toString(36).slice(2, 6);

/** 要寫的文件：排課＝學期設定（term）＋紀錄；考場＝那一份段考＋紀錄 */
export function planRuleChange(
  R: TermRecords,
  o: { tab: Tab; eid?: string; roster?: RcData | null; changes: Change[]; via: LogEntry["via"]; who: Who; at: number; undoOf?: string; reqId?: string },
): { ops: DiffOps; entry: LogEntry } {
  if (!o.changes.length) throw new Error("沒有變更");
  let ops: DiffOps;
  let defs: KeyDef[];
  if (o.tab === "sched") {
    const p = planOnD(R, (D) => applySched(D, o.changes), CORE_COLS);
    ops = p.ops;
    defs = schedKeys(p.D0);
  } else {
    const eid = o.eid || "main";
    if (!R.exam[eid]) throw new Error("這份段考還沒存過");
    const L = loadExam(R, o.roster || null, eid);
    const E2 = clone(L.E);
    defs = examKeys(E2);
    applyExam(E2, o.changes);
    ops = examOps(R, E2, L.N, eid);
  }
  const entry: LogEntry = {
    id: newId(o.at),
    at: o.at,
    by: o.who.name,
    byUid: o.who.uid,
    tab: o.tab,
    via: o.via,
    items: o.changes.map((c) => {
      const d = defs!.find((x) => x.key === c.key);
      return { key: c.key, label: d ? d.label : c.key, ruleNo: c.ruleNo, from: c.from, to: c.to, fromText: valText(d, c.from), toText: valText(d, c.to) };
    }),
  };
  if (o.tab === "exam") entry.eid = o.eid || "main";
  if (o.undoOf) entry.undoOf = o.undoOf;
  if (o.reqId) entry.reqId = o.reqId;
  ops = { set: [...ops.set.filter((x) => !(x.col === "staff" && x.id === LOG_ID)), logOp(R, entry, o.undoOf ? { id: o.undoOf, undone: entry.id } : undefined)], del: ops.del };
  return { ops, entry };
}

/** 復原一筆：把每一項改回原本的值（現在的值已經不是當時改成的，照樣改回去，並回傳提醒） */
export function undoChanges(e: LogEntry, cur: (k: string) => Val): { changes: Change[]; drift: string[] } {
  const drift: string[] = [];
  const changes = e.items.map((it) => {
    const now = cur(it.key);
    if (now !== it.to) drift.push(it.label);
    return { key: it.key, from: now, to: it.from, ruleNo: it.ruleNo };
  });
  return { changes: changes.filter((c) => c.from !== c.to), drift };
}

/** 一天中的時間（紀錄顯示用） */
export function whenText(at: number): string {
  const d = new Date(at),
    p = (n: number) => String(n).padStart(2, "0");
  return d.getMonth() + 1 + "/" + d.getDate() + "（" + "日一二三四五六"[d.getDay()] + "）" + p(d.getHours()) + ":" + p(d.getMinutes());
}
