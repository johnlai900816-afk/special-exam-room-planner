/* 依個管篩選要印的（2026-12 板橋：QR 小單、通知單只想印自己個管的學生） */
import { IEP, type PersonSheet, type Round } from "../iep";
import type { RcData } from "../types";

/** 這份調查有哪些個管：代號、姓名、幾位學生 */
export function cmOptions(D: RcData, R: Round): { k: string; name: string; n: number }[] {
  const by = new Map<string, { k: string; name: string; n: number }>();
  R.meets.forEach((m) => {
    const s = IEP.stuOf(D, m.s);
    if (!s || !s.caseMgr) return;
    const k = IEP.tKey(D, s.caseMgr);
    const o = by.get(k) || { k, name: IEP.pName(D, R, k), n: 0 };
    o.n++;
    by.set(k, o);
  });
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
}

/** 這位個管的學生的會議 id；沒選（''）回傳 null＝不篩 */
export function cmMeetIds(D: RcData, R: Round, cmK: string): Set<string> | null {
  if (!cmK) return null;
  return new Set(
    R.meets
      .filter((m) => {
        const s = IEP.stuOf(D, m.s);
        return !!s && !!s.caseMgr && IEP.tKey(D, s.caseMgr) === cmK;
      })
      .map((m) => m.id),
  );
}

/** 這個人有沒有參加這些會議 */
export const inMeets = (o: PersonSheet, ids: Set<string> | null) => !ids || o.meets.some((x) => ids.has(x.m.id));
