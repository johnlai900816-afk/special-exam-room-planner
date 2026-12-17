/* 共同空堂表（2026-12 板橋）：不用等大家填，直接用課表媒合。
   每場會議（一位學生）：個管、導師（和其他必要出席的人）都沒課的節次＝「都可以」；再用整批排程（不讓同一個人同時兩場）給一個建議時間。
   有課的資料來源：目前課表／正式課表（資源班老師）、全校課表（導師、任課）、不排課、別場已排的 IEP；已經有人回覆的照回覆。
   課表沒有資料的老師當作有空（表上標出來）。 */
import { IEP, type Round } from "../iep";
import type { RcData } from "../types";
import { esc as E, slotText } from "./iepPrint";

type Busy = Record<string, Record<string, string>>;

export interface MatchRow {
  id: string;
  stu: string;
  cm: string;
  hr: string;
  /** 建議時間（已排定的用排定的） */
  at: string;
  /** at 是已經排定的（不是建議）：印 ★（2026-12 板橋） */
  fixed: boolean;
  atLabel: string;
  /** 都可以的時段（照日期） */
  ok: string[];
  /** 必要出席的人裡，課表沒有資料的 */
  noData: string[];
}

export function matchRows(D: RcData, R: Round, busy: Busy): MatchRow[] {
  const R2 = JSON.parse(JSON.stringify(R)) as Round;
  R2.meets.forEach((m) => {
    if (!m.at) m.pin = 0;
  });
  const plan = IEP.schedule(D, R2, { busy });
  const known = new Set(Object.keys(busy).filter((k) => !k.startsWith("__")));
  return R.meets.map((m) => {
    const s = IEP.stuOf(D, m.s);
    const name = (role: string) =>
      m.p
        .filter((x) => x[1].split("、").includes(role))
        .map((x) => IEP.pName(D, R, x[0]))
        .join("、");
    // 2026-12 板橋：照日期、開始時間排（直接比代號，午休會排到第 1、2 節中間）
    const ok = IEP.rank(D, R, m, busy)
      .filter((r) => r.ok)
      .map((r) => r.k)
      .sort((a, b) => IEP.cmpKey(D, a, b));
    const at = m.at || plan.at[m.id] || "";
    return {
      id: m.id,
      stu: IEP.stuLabel(s),
      cm: name("個管"),
      hr: name("導師"),
      at,
      fixed: !!m.at,
      atLabel: at ? IEP.slotInfo(D, at).label : "",
      ok,
      noData: m.p.filter((x) => x[2] && x[0].startsWith("t:") && !known.has(x[0])).map((x) => IEP.pName(D, R, x[0])),
    };
  });
}

/** 印出來的共同空堂表（A4，一列一位學生） */
export function matchHtml(D: RcData, R: Round, rows: MatchRow[], o: { host: string; max?: number }): string {
  const max = o.max || 8;
  // 2026-12 板橋：自訂時間（午休）以前只印日期，看起來像一整天
  const short = (k: string) => {
    const f = IEP.slotInfo(D, k);
    return IEP.fmtDate(f.date) + (f.custom ? slotText(f) : f.name);
  };
  return (
    '<div class="pg iepA4"><h2>' + E(D.title || "") + "　" + E(R.kind || "IEP 會議") + "共同空堂表</h2>" +
    "<p>依課表和已經收到的回覆，必要出席的人都可以的節次（" + E(IEP.fmtDate(R.d1 || "")) + "～" + E(IEP.fmtDate(R.d2 || "")) + "，已扣掉放假日）。建議時間已避開同一位老師同時兩場；★＝已經排定。</p>" +
    "<table><tr><th>學生</th><th>個管老師</th><th>導師</th><th>建議時間</th><th>其他都可以的時段</th></tr>" +
    rows
      .map(
        (r) =>
          "<tr><td>" + E(r.stu) + "</td><td>" + E(r.cm) + "</td><td>" + E(r.hr || "（未設定）") + "</td><td>" + E(r.atLabel ? (r.fixed ? "★ " : "") + r.atLabel : "找不到") + '</td><td class="l">' +
          E(r.ok.filter((k) => k !== r.at).slice(0, max).map(short).join("、") + (r.ok.length - (r.at ? 1 : 0) > max ? " 等 " + (r.ok.length - (r.at ? 1 : 0)) + " 個" : "")) +
          (r.noData.length ? "<br><small>（" + E(r.noData.join("、")) + " 沒有課表資料，當作有空）</small>" : "") +
          "</td></tr>",
      )
      .join("") +
    "</table>" + '<p class="sg">' + E(o.host || "特教組") + "</p></div>"
  );
}
