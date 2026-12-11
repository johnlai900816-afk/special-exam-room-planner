/* IEP 排時段用的「目前課表」（2026-12 板橋）：排課系統裡排的是下學期時，這學期實際的資源班課表另外登錄。
   存在 D.settings.iepNow = { 老師id: { '星期-節次id': '課名' } }；D.settings.iepSrc = 'now'（只用目前課表）｜'both'｜沒設（只用排課系統）。
   iep.js weekBusy 會把這些節次標成「目前課表（課名）」。
   parseGrid：從 Excel 複製一位老師的課表格子貼上（列＝節次、欄＝星期一～五；第一列星期、第一欄節次可有可無；儲存格裡有換行的 Excel 會加引號）。 */
import type { RcData } from "../types";

type Period = { id: string; name?: string; extra?: boolean };

/** Excel 複製出來的 TSV：儲存格有換行或 tab 時會用雙引號包起來，裡面的 " 寫成 "" */
export function tsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  const s = String(text || "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === "\t") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const DAY_RE = /^(星期|週|周)?[一二三四五]$|^(mon|tue|wed|thu|fri)/i;
const EMPTY_RE = /^(空堂|－|-|—|x|X|無|\/)?$/;
const clean = (x: string) => x.replace(/\s+/g, " ").trim();

/** 節次欄的字對到哪一節：「第3節」「3」「三」「早自習」「08:20」 */
function periodOf(label: string, P: Period[]): number {
  const t = clean(label);
  if (!t) return -1;
  const byName = P.findIndex((p) => p.name && clean(p.name) === t);
  if (byName >= 0) return byName;
  const cn = "一二三四五六七八九".indexOf(t.replace(/^第|節$/g, ""));
  const m = t.match(/^第?\s*(\d{1,2})\s*節?$/);
  const n = m ? +m[1] : cn >= 0 ? cn + 1 : 0;
  if (n) {
    const reg = P.map((p, i) => [p, i] as const).filter(([p]) => !p.extra);
    const hit = reg.find(([p]) => clean(p.name || "").replace(/^第|節$/g, "") === String(n)) || reg[n - 1];
    return hit ? hit[1] : -1;
  }
  return P.findIndex((p) => p.name && t.includes(clean(p.name)));
}

export interface GridParse {
  /** '星期-節次id' → 課名 */
  cells: Record<string, string>;
  /** 對不到節次的列 */
  bad: string[];
}

/** 一位老師的課表格子 → 有課的節次 */
export function parseGrid(text: string, periods: Period[]): GridParse {
  let rows = tsv(text);
  const cells: Record<string, string> = {},
    bad: string[] = [];
  if (!rows.length) return { cells, bad };
  // 第一列是星期的表頭就拿掉
  if (rows[0].filter((x) => DAY_RE.test(clean(x))).length >= 3) rows = rows.slice(1);
  const reg = periods.map((p, i) => [p, i] as const).filter(([p]) => !p.extra);
  rows.forEach((r, ri) => {
    // 有 6 欄以上，或第一欄看得出是節次：第一欄是節次
    const lab = periodOf(r[0] || "", periods);
    const hasLab = r.length >= 6 || (lab >= 0 && r.length > 1);
    const pi = hasLab ? lab : reg[ri] ? reg[ri][1] : -1;
    const days = hasLab ? r.slice(1, 6) : r.slice(0, 5);
    if (pi < 0) {
      if (days.some((x) => !EMPTY_RE.test(clean(x)))) bad.push(clean(r.join(" ")).slice(0, 40));
      return;
    }
    days.forEach((x, d) => {
      const v = clean(x);
      if (!EMPTY_RE.test(v)) cells[d + "-" + periods[pi].id] = v.slice(0, 30);
    });
  });
  return { cells, bad };
}

export type IepSrc = "" | "now" | "both";
export const srcOf = (D: RcData): IepSrc => {
  const v = (D.settings as { iepSrc?: string } | undefined)?.iepSrc;
  return v === "now" || v === "both" ? v : "";
};
export const nowOf = (D: RcData): Record<string, Record<string, string>> => {
  const v = (D.settings as { iepNow?: unknown } | undefined)?.iepNow;
  return v && typeof v === "object" ? (v as Record<string, Record<string, string>>) : {};
};
