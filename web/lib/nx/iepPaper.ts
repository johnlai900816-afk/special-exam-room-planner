/* IEP 時間調查：哪些人要紙本、不要 QR（R.paper，2026-12 板橋）。 */
import { IEP, type Round } from "../iep";
import type { RcData } from "../types";

/** 要紙本的人：勾了「紙本」的，加上沒有線上連結的家長、專業人員（沒勾「家長也發連結」時） */
export function paperSet(D: RcData, R: Round): Set<string> {
  const web = new Set(IEP.webPeople(D, R).map((o) => o.k));
  const out = new Set((R.paper || []).filter((k) => typeof k === "string"));
  if ((R.paper || []).length) IEP.consolidate(D, R, { all: true }).forEach((o) => !web.has(o.k) && out.add(o.k));
  return out;
}

/** 切換一個人要不要紙本 */
export function togglePaper(R: Round, k: string): void {
  const a = new Set(R.paper || []);
  if (a.has(k)) a.delete(k);
  else a.add(k);
  if (a.size) R.paper = [...a];
  else delete R.paper;
}
