/* 調查頁最上面的「下一步」（2026-12 板橋：老師們覺得功能越來越多，不知道現在該按哪裡）。
   看調查單現在的狀態，告訴使用者現在該做什麼、要到哪個分頁；按鈕直接帶過去。 */
import { IEP, type Round } from "../iep";
import type { RcData } from "../types";
import { inMeets } from "./iepCm";

export type IepTab = "list" | "pub" | "ans" | "plan" | "note";
export interface NextStep {
  /** todo＝該做的事；wait＝等別人；done＝都好了 */
  tone: "todo" | "wait" | "done";
  text: string;
  tab: IepTab;
  btn: string;
  /** 第二個按鈕（例：等大家填的時候，回覆齊的可以先排） */
  alt?: { tab: IepTab; btn: string };
}

/** 線上表單是舊的（發布之後改了時段、名單或期限），要按「更新線上表單」。
    期限過了、全部排好了就不用（也更新不了）；看不到全部學生的人（例：別位老師的學生）算不準，不提醒。
    舊的調查單沒有簽章：看有沒有發布之後才加的時段（R.kat） */
export function formStale(D: RcData, R: Round, now = Date.now()): boolean {
  if (!(R.pub || []).length) return false;
  if (R.due && IEP.expMs(R) < now) return false;
  if (R.meets.length && R.meets.every((m) => m.at)) return false;
  if (R.meets.some((m) => !IEP.stuOf(D, m.s))) return false;
  if (R.psig) return R.psig !== IEP.pubSig(D, R);
  const t = R.pubAt || 0;
  return Object.values(R.kat || {}).some((v) => +v > t);
}

export function nextStep(D: RcData, R: Round, o: { online: boolean; ids?: Set<string> | null; now?: number }): NextStep {
  const ids = o.ids || null;
  const now = o.now ?? Date.now();
  const meets = ids ? R.meets.filter((m) => ids.has(m.id)) : R.meets;
  if (!R.meets.length) return { tone: "todo", text: "先選要開會的學生。", tab: "list", btn: "去選學生" };
  if (!R.slots.length) return { tone: "todo", text: "還沒有可以問的時段：請選日期和節次。", tab: "list", btn: "去選時段" };
  if (!R.due) return { tone: "todo", text: "請填「回覆期限」：大家要在哪一天以前填好。", tab: "list", btn: "去填期限" };
  const fixed = meets.filter((m) => m.at).length;
  if (meets.length && fixed === meets.length) {
    // 都排了但撞在一起（同一個人同時兩場、同一間地點兩場）：先處理再印通知
    let clash = 0;
    try {
      clash = IEP.conflicts(D, R).length + IEP.crossConflicts(D, R).length;
    } catch {
      clash = 0;
    }
    if (clash)
      return { tone: "todo", text: "時間都排了，但有 " + clash + " 個地方撞在一起（同一個人同時要開兩場，或同一間地點排了兩場）。請到「排定」看紅字改掉，再印通知。", tab: "plan", btn: "去處理" };
    return { tone: "done", text: "時間都排好了（" + fixed + " 場）。下一步：印開會通知單給出席的人。", tab: "note", btn: "去印通知" };
  }
  const pub = (R.pub || []).length;
  if (!pub && fixed === 0)
    return o.online
      ? { tone: "todo", text: "下一步：發布連結。系統會幫每位老師、家長各做一個自己的連結和 QR，再用 LINE 傳給他們或印出來。", tab: "pub", btn: "去發布" }
      : { tone: "todo", text: "下一步：印紙本時段表給每個人填，收回來再登錄。", tab: "pub", btn: "去印紙本" };
  // 發布之後改了時段、名單或期限：手機上看到的還是舊的，先更新（舊的調查單沒有簽章＝不知道，不提醒）
  if (o.online && formStale(D, R, now))
    return { tone: "todo", text: "您改過時段、名單或期限，大家手機上看到的還是舊的。請到「發布」按「更新線上表單」（連結和 QR 不會變）。", tab: "pub", btn: "去更新" };
  const pg = IEP.progress(D, R);
  const ppl = pg.people.filter((p) => inMeets(p, ids));
  const left = ppl.filter((p) => !p.done).length;
  const refill = ppl.filter((p) => !p.done && (p.more || 0) > 0).length;
  const ready = pg.meets.filter((y) => (!ids || ids.has(y.m.id)) && y.ready && !y.m.at).length;
  const over = !!R.due && IEP.expMs(R) < now;
  if (left && !over)
    return {
      tone: "wait",
      text:
        "等大家填：還有 " + left + " 人沒填" + (refill ? "（其中 " + refill + " 人是之前填過、要補填新加的時段）" : "") + "（" + IEP.fmtDate(R.due) + " 截止）。可以用 LINE 再傳一次給還沒填的人。" +
        (ready ? "已經有 " + ready + " 位學生的出席者都填好了，可以先排。" : ""),
      tab: "pub",
      btn: "提醒還沒填的人",
      alt: ready ? { tab: "ans", btn: "先排填好的" } : undefined,
    };
  return {
    tone: "todo",
    text:
      (left ? "回覆期限過了，還有 " + left + " 人沒填（可以打電話問，再到「回覆與媒合」幫他登錄）。" : "大家都填好了。") +
      "下一步：排時間。可以到「排定」按「排出時間」讓系統排，或在「回覆與媒合」一位一位排（已排 " + fixed + "/" + meets.length + " 場）。",
    tab: "plan",
    btn: "去排時間",
    alt: { tab: "ans", btn: "一位一位排" },
  };
}
