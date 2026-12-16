/* 媒合（依學生，2026-12 板橋）：一位學生的會議，在每個時段每位出席者可不可以、是誰卡住。
   畫面上的「學生月曆」（列＝日期、欄＝節次，含午休）和印出來的「媒合表（依學生）」共用這裡。
   和 IEP.rank 同一套判斷：自己回覆的最準；沒回覆而查到有課當「不行」（auto）；別份調查已排的 IEP 是硬限制；
   另外加上「這份調查裡別場已經排在同一時段、用到同一個人」也算不行（同一個人不能同時兩場）。 */
import { IEP, type Busy, type Meet, type Round } from "../iep";
import type { RcData } from "../types";

export type CellCls = "ok" | "maybe" | "bad";
export interface Who {
  k: string;
  name: string;
  role: string;
  req: boolean;
  /** y 可、n 不行、m 不確定、'' 沒回 */
  v: string;
  auto: boolean;
  why: string;
}
export interface Cell {
  k: string;
  cls: CellCls;
  yes: number;
  tot: number;
  /** 必要出席、不行的人 */
  bad: Who[];
  /** 必要出席、還沒回或不確定的人 */
  unk: Who[];
  /** 邀請（不是必要）、不行的人 */
  opt: Who[];
  who: Who[];
  star: boolean;
}
export interface Axis {
  dates: string[];
  ps: { p: string; name: string; time: string }[];
}

/** 列＝有問的日期（已扣掉放假），欄＝節次照開始時間（午休在第 4、5 節中間） */
export function axisOf(D: RcData, R: Round): Axis {
  const keys = IEP.keysOf(R);
  const dates = [...new Set(keys.map((k) => k.split("|")[0]))].sort();
  const ps = [...new Set(keys.map((k) => k.split("|")[1]))]
    .map((p) => {
      const f = IEP.slotInfo(D, (dates[0] || "2000-01-03") + "|" + p);
      return { p, st: f.st, name: f.custom ? "午休" : f.name, time: f.time };
    })
    .sort((a, b) => a.st.localeCompare(b.st))
    .map(({ p, name, time }) => ({ p, name, time }));
  return { dates, ps };
}

/** 這份調查已經排定的場次：時段 → 出席者 → 哪一場 */
export function takenOf(R: Round): Record<string, Map<string, string>> {
  const t: Record<string, Map<string, string>> = {};
  R.meets.forEach((m) => {
    if (!m.at) return;
    const x = (t[m.at] = t[m.at] || new Map());
    m.p.forEach((p) => x.set(p[0], m.id));
  });
  return t;
}

/** 一場會議每個有問的時段 */
export function cellsOf(D: RcData, R: Round, m: Meet, busy: Busy, taken = takenOf(R)): Map<string, Cell> {
  const hard = ((busy as Record<string, unknown>).__iep as Busy | undefined) || {};
  const out = new Map<string, Cell>();
  const slots = (IEP as unknown as { meetSlots(R: Round, m: Meet): string[] }).meetSlots(R, m);
  slots.forEach((k) => {
    const who: Who[] = m.p.map((x) => {
      const name = IEP.pName(D, R, x[0]);
      const t = taken[k];
      if (t && t.has(x[0]) && t.get(x[0]) !== m.id) return { k: x[0], name, role: x[1], req: !!x[2], v: "n", auto: true, why: "這個時段已排別場" };
      if (hard[x[0]]?.[k]) return { k: x[0], name, role: x[1], req: !!x[2], v: "n", auto: true, why: hard[x[0]][k] };
      const s = IEP.status(R, busy, x[0], k);
      return { k: x[0], name, role: x[1], req: !!x[2], v: s.v, auto: s.auto, why: s.why || "" };
    });
    const bad = who.filter((w) => w.req && w.v === "n");
    const unk = who.filter((w) => w.req && w.v !== "y" && w.v !== "n");
    out.set(k, {
      k,
      cls: bad.length ? "bad" : unk.length ? "maybe" : "ok",
      yes: who.filter((w) => w.v === "y").length,
      tot: who.length,
      bad,
      unk,
      opt: who.filter((w) => !w.req && w.v === "n"),
      who,
      star: m.at === k,
    });
  });
  return out;
}

/** 卡片的摘要：都可以、要再問、不行的時段各幾個；整份看起來最常卡住的人 */
export function sumOf(cells: Map<string, Cell>): { ok: number; maybe: number; bad: number; block: string[] } {
  let ok = 0,
    maybe = 0,
    bad = 0;
  const cnt = new Map<string, number>();
  cells.forEach((c) => {
    if (c.cls === "ok") ok++;
    else if (c.cls === "maybe") maybe++;
    else bad++;
    c.bad.forEach((w) => cnt.set(w.name, (cnt.get(w.name) || 0) + 1));
  });
  return { ok, maybe, bad, block: [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]) };
}

/** 個管（老師代號）；沒有個管的是 '' */
export function cmOf(D: RcData, m: Meet): string {
  const s = IEP.stuOf(D, m.s);
  return s && s.caseMgr ? IEP.tKey(D, s.caseMgr) : "";
}

/** 學生依個管分組（個管照姓名、學生照班級座號） */
export function groupByCm(D: RcData, R: Round, meets: Meet[]): { cmK: string; cm: string; meets: Meet[] }[] {
  const by = new Map<string, Meet[]>();
  meets.forEach((m) => {
    const k = cmOf(D, m);
    by.set(k, [...(by.get(k) || []), m]);
  });
  const ord = (m: Meet) => {
    const s = IEP.stuOf(D, m.s);
    return String(s?.cls || "~") + String(s?.seat || 0).padStart(3, "0");
  };
  return [...by.entries()]
    .map(([cmK, ms]) => ({ cmK, cm: cmK ? IEP.pName(D, R, cmK) : "（沒有個管）", meets: ms.sort((a, b) => ord(a).localeCompare(ord(b))) }))
    .sort((a, b) => (a.cmK ? 0 : 1) - (b.cmK ? 0 : 1) || a.cm.localeCompare(b.cm, "zh-Hant"));
}

/** 短名字（格子裡放得下）：老師去掉「老師」，家長留「○○家長」 */
export const shortName = (w: Who) => w.name.replace(/老師$/, "");
const isPar = (w: Who) => w.role.split("、").includes("家長");
/** 格子裡每個人的短名字：家長只寫「家長」（同一場有兩位家長才寫名字），老師去掉「老師」 */
export const nickOf = (w: Who, all: Who[]) => (isPar(w) && all.filter(isPar).length < 2 ? "家長" : shortName(w));
