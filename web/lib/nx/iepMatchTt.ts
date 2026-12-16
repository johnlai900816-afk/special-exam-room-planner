/* 媒合表（課表形式，2026-12 板橋）：選單一場一場看不出「這個時段被誰搶走」，改成像課表一樣印出來比對。
   每位個管一張：一週一個表（星期一～五 × 節次，含午休），格子裡寫這個時段「必要出席的人都可以」的學生（班級座號）；
   已排定的加 ★。別場已經排在同一時段、用到同一位必要出席者的，那一格就不算（同一個人不能同時兩場）。
   最上面是這位個管的學生：已排的時間、還可以的時段數（少的排前面＝難媒合）、找不到時是誰卡住。 */
import { IEP, type Round } from "../iep";
import type { RcData } from "../types";
import { esc as E } from "./iepPrint";

type Busy = Record<string, Record<string, string>>;
const DOW = ["一", "二", "三", "四", "五"];

export interface TtStu {
  id: string;
  code: string;
  label: string;
  at: string;
  ok: string[];
  /** 找不到時：卡住最多次的必要出席者 */
  block: string[];
}
export interface TtPage {
  cmK: string;
  cm: string;
  stus: TtStu[];
}

const ymd = (d: Date) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** 每位個管的學生與可以的時段（考慮已排定的場次佔掉的人） */
export function matchTtPages(D: RcData, R: Round, busy: Busy, cmK = ""): TtPage[] {
  // 已排定的場次：每個時段，哪些必要出席的人已經有會了
  const taken: Record<string, Map<string, string>> = {};
  R.meets.forEach((m) => {
    if (!m.at) return;
    const t = (taken[m.at] = taken[m.at] || new Map());
    m.p.forEach((x) => t.set(x[0], m.id));
  });
  const by = new Map<string, TtPage>();
  R.meets.forEach((m) => {
    const s = IEP.stuOf(D, m.s);
    const k = s && s.caseMgr ? IEP.tKey(D, s.caseMgr) : "";
    if (cmK && k !== cmK) return;
    const pg = by.get(k) || { cmK: k, cm: k ? IEP.pName(D, R, k) : "（沒有個管）", stus: [] };
    by.set(k, pg);
    const req = m.p.filter((x) => x[2]).map((x) => x[0]);
    const rk = IEP.rank(D, R, m, busy);
    const clash = (sk: string) => {
      const t = taken[sk];
      return !!t && req.some((p) => t.has(p) && t.get(p) !== m.id);
    };
    const ok = rk.filter((r) => r.ok && !clash(r.k)).map((r) => r.k);
    const cnt = new Map<string, number>();
    if (!ok.length) rk.forEach((r) => r.bad.forEach((n: string) => cnt.set(n, (cnt.get(n) || 0) + 1)));
    pg.stus.push({
      id: m.id,
      code: s ? String(s.cls) + (s.seat ? "-" + String(s.seat).padStart(2, "0") : "") : "?",
      label: IEP.stuLabel(s),
      at: m.at || "",
      ok,
      block: [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]),
    });
  });
  const pages = [...by.values()].sort((a, b) => a.cm.localeCompare(b.cm, "zh-Hant"));
  // 難媒合的排前面：沒排的、可以的時段少的
  pages.forEach((p) => p.stus.sort((a, b) => (a.at ? 1 : 0) - (b.at ? 1 : 0) || a.ok.length - b.ok.length || a.code.localeCompare(b.code)));
  return pages;
}

/** 印出來（A4 直式，每位個管一張起跳；一週一個表） */
export function matchTtHtml(D: RcData, R: Round, pages: TtPage[], o: { host: string }): string {
  const keys = IEP.keysOf(R);
  const inSurvey = new Set(keys);
  const dates = [...new Set(R.slots.map((x) => String(x[0])))].sort();
  // 列：調查用到的節次，照開始時間（午休在第 4、5 節中間）
  const ps = [...new Set(R.slots.map((x) => String(x[1])))]
    .map((p) => {
      const f = IEP.slotInfo(D, (dates[0] || "2000-01-03") + "|" + p);
      return { p, st: f.st, name: f.custom ? "午休" : f.name, time: f.time };
    })
    .sort((a, b) => a.st.localeCompare(b.st));
  // 週：從第一天的星期一到最後一天
  const weeks: string[][] = [];
  if (dates.length) {
    const d0 = parse(dates[0]);
    d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
    const last = dates[dates.length - 1];
    for (const d = d0; ymd(d) <= last; d.setDate(d.getDate() + 7)) {
      const w: string[] = [];
      for (let i = 0; i < 5; i++) w.push(ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i)));
      if (w.some((x) => dates.includes(x))) weeks.push(w);
    }
  }
  const md = (s: string) => {
    const d = parse(s);
    return d.getMonth() + 1 + "/" + d.getDate();
  };
  const page = (pg: TtPage) => {
    const cell = new Map<string, { code: string; star: boolean }[]>();
    pg.stus.forEach((st) => {
      if (st.at) (cell.get(st.at) || cell.set(st.at, []).get(st.at)!).push({ code: st.code, star: true });
      else st.ok.forEach((k) => (cell.get(k) || cell.set(k, []).get(k)!).push({ code: st.code, star: false }));
    });
    const list =
      '<table class="mtl"><tr><th>學生</th><th>情形</th></tr>' +
      pg.stus
        .map(
          (st) =>
            "<tr><td>" + E(st.label) + '</td><td class="l">' +
            (st.at
              ? "★ 已排 " + E(IEP.slotInfo(D, st.at).label)
              : st.ok.length
                ? (st.ok.length <= 3 ? "<b>只有 " + st.ok.length + " 個時段可以</b>" : st.ok.length + " 個時段可以")
                : "<b>找不到大家都可以的時段</b>" + (st.block.length ? "（常卡在：" + E(st.block.join("、")) + "）" : "")) +
            "</td></tr>",
        )
        .join("") +
      "</table>";
    const wk = (w: string[]) =>
      '<table class="mtw"><tr><th class="p">節次</th>' + w.map((d, i) => "<th>" + md(d) + "（" + DOW[i] + "）</th>").join("") + "</tr>" +
      ps
        .map(
          (p) =>
            '<tr><th class="p">' + E(p.name) + '<span class="bz">' + E(p.time) + "</span></th>" +
            w
              .map((d) => {
                const k = d + "|" + p.p;
                if (!inSurvey.has(k)) return '<td class="no"></td>';
                const xs = cell.get(k) || [];
                return "<td>" + xs.map((x) => (x.star ? "<b class=\"c\">★" + E(x.code) + "</b>" : "<span class=\"c\">" + E(x.code) + "</span>")).join(" ") + "</td>";
              })
              .join("") +
            "</tr>",
        )
        .join("") +
      "</table>";
    return (
      '<div class="pg iepA4 mt"><h2>' + E(D.title || "") + "　" + E(R.kind || "IEP 會議") + "媒合表</h2>" +
      '<p class="who">個管：<b>' + E(pg.cm) + "</b>　（" + pg.stus.length + " 位學生）</p>" +
      list +
      "<p class=\"note\">格子裡是那個時段「必要出席的人都可以」的學生（班級座號）；★＝已排定。斜線＝不在調查範圍或放假。別場已排在同一時段、用到同一位老師的不算。</p>" +
      weeks.map(wk).join("") +
      '<p class="sg">' + E(o.host || "特教組") + "</p></div>"
    );
  };
  return pages.map(page).join("");
}
