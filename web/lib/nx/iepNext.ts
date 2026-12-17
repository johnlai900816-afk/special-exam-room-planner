/* 調查頁最上面的「下一步」（2026-12 板橋：老師們覺得功能越來越多，不知道現在該按哪裡）。
   看調查單現在的狀態，告訴使用者現在該做什麼、要到哪個分頁；按鈕直接帶過去。 */
import { IEP, type Busy, type Round } from "../iep";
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

/** 已排的場次裡，排的時間有必要出席的人說不行（或有課）的場數（2026-12 板橋：排好了就說可以印，沒看大家能不能來） */
export function badFixed(D: RcData, R: Round, busy: Busy, ids?: Set<string> | null): number {
  let n = 0;
  R.meets.forEach((m) => {
    if (!m.at || (ids && !ids.has(m.id))) return;
    try {
      const rk = IEP.rank(D, R, m, busy).find((r) => r.k === m.at);
      if (rk && !rk.ok) n++;
    } catch {
      /* 算不出來就不提醒 */
    }
  });
  return n;
}

export function nextStep(D: RcData, R: Round, o: { online: boolean; ids?: Set<string> | null; now?: number; busy?: Busy; tid?: string }): NextStep {
  const ids = o.ids || null;
  const now = o.now ?? Date.now();
  const over = !!R.due && IEP.expMs(R) < now;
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
    // 排的時間有必要出席的人說不行（或有課）：先改再印
    const bad = o.busy ? badFixed(D, R, o.busy, ids) : 0;
    if (bad)
      return { tone: "todo", text: "時間都排了，但有 " + bad + " 場排的時間，必要出席的人說不行（或那節有課）。請到「排定」看紅字，改成大家都可以的時間，再印通知。", tab: "plan", btn: "去改時間" };
    // 先排了時間、還有必要出席的人沒回（期限還沒過）：等他們回再印，免得印了又要改
    const pg0 = IEP.progress(D, R);
    const waitN = new Set(pg0.meets.filter((y) => y.m.at && (!ids || ids.has(y.m.id))).flatMap((y) => y.wait)).size;
    if (waitN && !over && (R.pub || []).length)
      return { tone: "wait", text: "時間先排了，但還有 " + waitN + " 位必要出席的人沒回覆（" + IEP.fmtDate(R.due) + " 截止）。建議等他們回覆、確定可以再印通知；沒回的人系統當作可以。", tab: "pub", btn: "提醒還沒填的人", alt: { tab: "note", btn: "還是先印通知" } };
    return { tone: "done", text: "時間都排好了（" + fixed + " 場）。下一步：印開會通知單給出席的人。", tab: "note", btn: "去印通知" };
  }
  const pub = (R.pub || []).length;
  if (!pub && fixed === 0 && o.online && over)
    return { tone: "todo", text: "回覆期限（" + IEP.fmtDate(R.due) + "）已經過了，發布不了。請先在「名單與時段」把回覆期限改到今天以後，再發布。", tab: "list", btn: "去改期限" };
  if (!pub && fixed === 0)
    return o.online
      ? { tone: "todo", text: "下一步：發布連結。系統會幫每位老師、家長各做一個自己的連結和 QR，再用 LINE 傳給他們或印出來。", tab: "pub", btn: "去發布" }
      : { tone: "todo", text: "下一步：印紙本時段表給每個人填，收回來再登錄。", tab: "pub", btn: "去印紙本" };
  // 發布之後改了時段、名單或期限：手機上看到的還是舊的，先更新（舊的調查單沒有簽章＝不知道，不提醒）
  if (o.online && formStale(D, R, now))
    return { tone: "todo", text: "您改過時段、名單或期限，大家手機上看到的還是舊的。請到「發布」按「更新線上表單」（連結和 QR 不會變）。", tab: "pub", btn: "去更新" };
  const pg = IEP.progress(D, R);
  // 老師自己開的調查：自己是個管（必要出席），自己沒填，學生就永遠「沒填齊」；先叫他填自己的
  const me = o.tid ? pg.people.find((p) => p.k === "t:" + o.tid && !p.done) : undefined;
  if (me && !over && (me.keys || []).length)
    return { tone: "todo", text: "您自己也要填：您是這些學生的出席者，請先填您可以開會的時間（到「我的 IEP」→「填空堂」，或在「回覆與媒合」的「依人」按您那一列的「其餘都可」）。", tab: "ans", btn: "去填我的時間" };
  const ppl = pg.people.filter((p) => inMeets(p, ids));
  const left = ppl.filter((p) => !p.done).length;
  const refill = ppl.filter((p) => !p.done && (p.more || 0) > 0).length;
  const ready = pg.meets.filter((y) => (!ids || ids.has(y.m.id)) && y.ready && !y.m.at).length;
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
