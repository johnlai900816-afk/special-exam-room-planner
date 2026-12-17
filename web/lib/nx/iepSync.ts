/* 我的 IEP：舊格式的調查單（iep.js 的 round）⇄ 新位置的文件。
     iep/{roundId}                     {ord, name, due, stuIds, readers, json}   readers＝發起人＋學生的個管（nx-split.iepReaders）
     iepInvite/{roundId}_{teacherId}   被邀請的老師的填空堂單（公開欄位＋老師自己的回覆）
   老師只能替自己個管的學生開調查（iep.js addMeetAs）；別人開的調查邀請了我，我在「填空堂」回覆，
   發起人打開「我的 IEP」時把回覆讀回調查單（iep.js applyWeb，和線上連結的回覆同一套）。純函式。 */
import { CORE } from "../core";
import { IEP, type Busy, type Round } from "../iep";
import { NX } from "../legacy";
import type { IepInviteDoc, IepRoundDoc } from "../model";
import type { RcData } from "../types";

const NXI = NX as unknown as { iepReaders(R: Round, stuById: Map<string, { caseMgr?: string }>): { stuIds: string[]; readers: string[] } };

/** 舊格式的調查單 → iep/{id} 文件。prev＝現在的文件（readers 只加不減：別位個管的學生這位老師讀不到，不能把人拿掉） */
export function roundDoc(D: RcData, R: Round, ord: number, prev?: IepRoundDoc | null): IepRoundDoc {
  const byId = new Map(D.students.map((s) => [String(s.id), s]));
  const { stuIds, readers } = NXI.iepReaders(R, byId);
  const all = [...new Set([...(prev?.readers || []), ...readers])].sort();
  return { ord: prev ? prev.ord : ord, name: String(R.name || ""), due: String(R.due || ""), stuIds, readers: all, json: JSON.stringify(R) };
}

/** 新調查單的 ord：比讀得到的都大 */
export function nextOrd(iep: Record<string, IepRoundDoc>): number {
  return Object.values(iep).reduce((m, d) => Math.max(m, (d.ord ?? 0) + 1), 0);
}

export const inviteId = (roundId: string, teacherId: string) => roundId + "_" + teacherId;

/** 這份調查單要發給哪些老師、內容是什麼（只有名冊上的老師 t:…）。readers＝調查單文件的 readers。
    直接開會（quick）沒有要填的空堂（keys 空的），只告訴出席老師排定的場次
    （看場次的時間，不看 keys：國定假日那天 keys 是空的，也照樣通知，2026-12 板橋） */
export function inviteDocs(D: RcData, R: Round, readers: string[], busy?: Busy): Record<string, IepInviteDoc> {
  const out: Record<string, IepInviteDoc> = {};
  if (!R.slots.length) return out;
  const quick = !!R.quick;
  // 在別的地方填好的（連結、承辦登錄的紙本）：填空堂當作已填
  const st = quick ? new Map() : new Map(IEP.progress(D, R).people.map((o) => [o.k, o.done || ""]));
  IEP.consolidate(D, R, { busy }).forEach((o) => {
    if (!o.k.startsWith("t:")) return;
    if (quick ? !o.meets.some((x) => x.m.at) : !o.keys.length) return;
    const w = R.web?.[o.k];
    const done = st.get(o.k) === "paper" ? "paper" : st.get(o.k) === "web" && w && w.via !== "inv" ? "link" : "";
    const tid = o.k.slice(2);
    const p = IEP.publicDoc(D, R, o);
    const meets = o.meets
      .filter((x) => x.m.at)
      .map((x) => {
        const f = IEP.slotInfo(D, x.m.at!);
        return { id: x.m.id, at: x.m.at!, label: f.label, time: f.time, room: x.m.room || "", stu: IEP.stuShow(x.s, R.priv === "mask" ? "mask" : "cls"), req: x.req ? 1 : 0 };
      });
    out[inviteId(R.id, tid)] = {
      roundId: R.id,
      teacherId: tid,
      readers: [...readers],
      name: p.name,
      round: p.round,
      kind: p.kind,
      host: p.host,
      d1: p.d1,
      d2: p.d2,
      due: p.due,
      keys: quick ? [] : p.keys,
      ps: quick ? [] : p.ps,
      // 不放任何「有課」：和公開頁一樣（承辦有課的節次建立調查時就拿掉了，其他人的只在發起人的 app 裡用）
      busy: {},
      stu: p.stu,
      meets,
      // 時段加進來的時間：舊的回覆沒有 seen 時，用來看他沒看過哪些時段
      ...(p.kat ? { kat: p.kat } : {}),
      ...(done ? { done } : {}),
    };
  });
  return out;
}

/** 發起人要寫的邀請：新增／內容變了的（保留對方的回覆欄位），和要刪掉的（不再被邀請） */
export function inviteWrites(want: Record<string, IepInviteDoc>, have: Record<string, IepInviteDoc>, roundId: string) {
  const ANS = ["free", "note", "ansAt", "seen"];
  const pub = (d: IepInviteDoc) => NX.canon(Object.fromEntries(Object.entries(d).filter(([k]) => !ANS.includes(k))));
  const set: { id: string; data: IepInviteDoc; isNew: boolean }[] = [];
  Object.entries(want).forEach(([id, d]) => {
    const h = have[id];
    if (!h) set.push({ id, data: d, isNew: true });
    else if (pub(h) !== pub(d)) {
      const keep: Partial<IepInviteDoc> = {};
      ANS.forEach((k) => {
        const v = (h as unknown as Record<string, unknown>)[k];
        if (v !== undefined) (keep as Record<string, unknown>)[k] = v;
      });
      set.push({ id, data: { ...d, ...keep }, isNew: false });
    }
  });
  const del = Object.keys(have).filter((id) => have[id].roundId === roundId && !want[id]);
  return { set, del };
}

/** 把填空堂的回覆讀回調查單（比上次新的才收）。回傳收了幾份 */
export function mergeInvites(D: RcData, R: Round, invites: Record<string, IepInviteDoc>): number {
  const ppl = new Map(IEP.consolidate(D, R, { all: true }).map((o) => [o.k, o]));
  let n = 0;
  Object.values(invites).forEach((v) => {
    if (v.roundId !== R.id || !v.ansAt || !Array.isArray(v.free)) return;
    const o = ppl.get("t:" + v.teacherId);
    if (o && IEP.applyWeb(R, o, { free: v.free, note: v.note || "", at: v.ansAt, seen: Array.isArray(v.seen) ? v.seen : null, via: "inv" })) n++;
  });
  return n;
}

/** 填過之後又加的時段（還沒看過的）有幾個；舊的回覆沒記 seen＝0 */
export function invMore(v: IepInviteDoc): number {
  if (!v.ansAt) return 0;
  const seen = invSeen(v);
  return v.keys.filter((k) => !seen.has(k)).length;
}

/** 他送出時看到的時段：有 seen 用 seen；舊的回覆沒有，用 kat 推（比他送出晚加的＝沒看過）；都沒有＝當作全看過 */
export function invSeen(v: IepInviteDoc): Set<string> {
  if (Array.isArray(v.seen)) return new Set(v.seen);
  const kat = v.kat || {};
  return new Set(v.keys.filter((k) => !(+kat[k] > (v.ansAt || 0))));
}

/** 填好了：自己在填空堂送出過，或在別的地方（連結、紙本）填好了 */
export const invAnswered = (v: IepInviteDoc): boolean => !!v.ansAt || !!v.done;

/** 要我出席的場次都排好時間了（stu 一場一筆、meets 是排好的） */
export const invAllSet = (v: IepInviteDoc): boolean => v.stu.length > 0 && (v.meets || []).length >= v.stu.length;

/** 還要填（或還可以改）的：有時段、期限還沒過、還有沒排好的場次 */
export const invOpen = (v: IepInviteDoc, today: string): boolean => v.keys.length > 0 && (!v.due || v.due >= today) && !invAllSet(v);

/** 我還沒填（或填過、之後又加了時段）、期限還沒過、時間還沒排好的邀請 */
export function owedInvites(invites: Record<string, IepInviteDoc>, tid: string, today: string): IepInviteDoc[] {
  return Object.values(invites)
    .filter((v) => v.teacherId === tid && invOpen(v, today) && (!invAnswered(v) || invMore(v) > 0))
    .sort((a, b) => String(a.due || "~").localeCompare(String(b.due || "~")));
}

/** 調查單先把填空堂的回覆讀進一份副本（發起人還沒打開調查也算得準，2026-12 板橋）；不動原本的 */
function withInvites(D: RcData, R: Round, invites?: Record<string, IepInviteDoc>): Round {
  if (!invites) return R;
  const c = JSON.parse(JSON.stringify(R)) as Round;
  mergeInvites(D, c, invites);
  return c;
}

/** 我開的調查（已經發出去的）填了幾個人、哪幾場可以排 */
export interface RoundStat {
  R: Round;
  /** 填好的人／全部的人 */
  filled: number;
  total: number;
  /** 必要的人都回了、還沒排的場次 */
  readyOpen: number;
  /** 還沒排的場次 */
  open: number;
  /** 全部的場次都齊了 */
  allReady: boolean;
}
export function roundStats(D: RcData, tid: string, invites?: Record<string, IepInviteDoc>): RoundStat[] {
  return IEP.ownRounds(D, tid, 0)
    .filter((R) => R.meets.length > 0 && R.meets.some((m) => !m.at))
    .map((R0) => {
      const R = withInvites(D, R0, invites);
      const p = IEP.progress(D, R);
      return {
        R,
        filled: p.people.filter((o) => o.done).length,
        total: p.people.length,
        readyOpen: p.meets.filter((x) => x.ready && !x.m.at).length,
        open: p.meets.filter((x) => !x.m.at).length,
        allReady: p.ready === p.meets.length,
      };
    });
}

/** 我開的調查：必要的人都回了、還有沒排的場次（invites：先讀進填空堂的回覆） */
export function readyRounds(D: RcData, tid: string, invites?: Record<string, IepInviteDoc>): Round[] {
  return roundStats(D, tid, invites)
    .filter((x) => x.allReady)
    .map((x) => x.R);
}

/** 這一天能不能開會：週末、國定假日、學校登錄的放假日、學期外回傳原因；上課日回傳 ''（2026-12 板橋：直接開會選到 12/25） */
export function dayIssue(D: RcData, date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const wd = new Date(date + "T00:00:00").getDay();
  if (wd === 0 || wd === 6) return "星期" + "日一二三四五六"[wd];
  // 國定假日（iep.js TW_HOLIDAYS）：keysOf 會把那天拿掉
  if (!IEP.keysOf({ slots: [[date, "1"]] } as unknown as Round).length) return "國定假日";
  const C = CORE as unknown as { noClassSet?(l: unknown[], a: string, b: string): Set<string>; termRange?(s: unknown): { from: string; to: string } | null };
  const s = (D.settings || {}) as { noClass?: string[]; dates?: string };
  if (C.noClassSet && C.noClassSet(s.noClass || [], date, date).has(date)) return "學校的放假日";
  const t = C.termRange ? C.termRange(s.dates) : null;
  if (t && (date < t.from || (t.to && date > t.to))) return "不在這學期（" + IEP.fmtDate(t.from) + (t.to ? "～" + IEP.fmtDate(t.to) : " 開始") + "）";
  return "";
}

export interface Upcoming {
  key: string;
  /** 調查單 id；own＝我開的（點了到「我開的調查」），不然到填空堂 */
  rid: string;
  own: boolean;
  quick: boolean;
  at: string;
  label: string;
  time: string;
  stu: string;
  room: string;
  kind: string;
}

/** 要開的會：我讀得到的調查單裡我是出席者的（teacher.js iepUpcoming）＋別人邀請我、已排定的（iepInvite.meets） */
export function upcomingMeets(D: RcData, invites: Record<string, IepInviteDoc>, tid: string, today: string): Upcoming[] {
  const pk = "t:" + tid;
  const out = new Map<string, Upcoming>();
  IEP.ensure(D).rounds.forEach((R) =>
    R.meets.forEach((m) => {
      if (!m.at || m.at.slice(0, 10) < today || !m.p.some((x) => x[0] === pk)) return;
      const f = IEP.slotInfo(D, m.at);
      const own = IEP.hostId(D, R) === tid;
      out.set(R.id + "/" + m.id, { key: R.id + "/" + m.id, rid: R.id, own, quick: !!R.quick, at: m.at, label: f.label, time: f.time, stu: IEP.stuShow(IEP.stuOf(D, m.s), "cls"), room: m.room || "", kind: R.kind || "IEP" });
    }),
  );
  Object.values(invites).forEach((v) => {
    if (v.teacherId !== tid) return;
    (v.meets || []).forEach((m) => {
      const k = v.roundId + "/" + m.id;
      if (m.at.slice(0, 10) < today || out.has(k)) return;
      out.set(k, { key: k, rid: v.roundId, own: false, quick: !v.keys.length, at: m.at, label: m.label, time: m.time, stu: m.stu, room: m.room, kind: v.kind || "IEP" });
    });
  });
  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at));
}
