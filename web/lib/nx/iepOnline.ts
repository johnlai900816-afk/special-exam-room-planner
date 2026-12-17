/* IEP 線上連結（新版）：公開頁、iepGetSurvey、iepSubmit 都是正式上線中的舊版那一套，不改。
   ・鑰匙存在發布的那台電腦：localStorage「rc-iep-tok」＝{調查 id: {出席者代號: [鑰匙, 雜湊]}}（和舊版同一個鍵、同一個格式；
     公用電腦模式存在 sessionStorage，關掉分頁就沒了），另外備份到雲端（下面的 syncKeys）。調查單裡只有雜湊（R.tokH）。
   ・寫 iepTok：新版的老師不在舊名單的「編輯」裡，規則不讓寫，改呼叫 nxIepPublish（functions/nx-iep.js）代寫。
   ・回覆：iepSubmit 照舊寫 iepResp/{調查}/r/{雜湊}，nxIepMirror 抄一份到 iep/{調查}/responses/{雜湊}，這裡讀新位置。 */
import { collection, getDocs, type Firestore } from "firebase/firestore";
import { PUBLIC_SITE } from "../oldApp";
import { firebase } from "../firebase";
import { IEP, type LocalTokens, type Round } from "../iep";
import type { RcData } from "../types";
import type { RepoScope } from "../repo";
import { callNx } from "./session";

const LTKEY = "rc-iep-tok";
type All = Record<string, LocalTokens>;

function store(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem("rc-next-public") === "1" ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}
function readAll(): All {
  try {
    const o = JSON.parse(store()?.getItem(LTKEY) || "{}");
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}
function writeAll(a: All) {
  Object.keys(a).forEach((k) => {
    if (!a[k] || !Object.keys(a[k]).length) delete a[k];
  });
  try {
    if (Object.keys(a).length) store()?.setItem(LTKEY, JSON.stringify(a));
    else store()?.removeItem(LTKEY);
  } catch {
    /* 存不進去就算了：下次要重新產生連結 */
  }
}
export function localTokens(rid: string): LocalTokens {
  return readAll()[rid] || {};
}
export function saveTokens(rid: string, t: LocalTokens) {
  const a = readAll();
  a[rid] = t;
  writeAll(a);
}
export function dropTokens(rid: string) {
  const a = readAll();
  delete a[rid];
  writeAll(a);
}

/** 公開頁的網址：新網址上的 iep.html（建置時從 repo 根目錄複製過去；舊 GitHub 網站已關閉） */
export function urlOf(R: Round, pk: string): string {
  const t = IEP.linkTok(R, localTokens(R.id), pk);
  return t ? PUBLIC_SITE() + "iep.html?k=" + t : "";
}

/** 發布（或更新線上內容）：每位出席者一份 iepTok/{雜湊}（不放任何「有課」；nxIepPublish 整份覆蓋，舊文件的 busy 也會清掉）。
    會改 R（tokH、pub、pubAt），呼叫的人要存檔 */
export async function publish(scope: RepoScope, D: RcData, R: Round): Promise<number> {
  const local = localTokens(R.id);
  const list = IEP.ensureTokens(D, R, local);
  saveTokens(R.id, local);
  const sig = IEP.pubSig(D, R);
  const docs = list.map((o) => ({ h: R.tokH![o.k], doc: { ...IEP.publicDoc(D, R, o), pk: o.k } }));
  const kept = new Set(docs.map((d) => d.h));
  const drop = (R.pub || []).filter((h) => !kept.has(h));
  await callNx("nxIepPublish", { sid: scope.sid, termId: scope.termId, roundId: R.id, docs, drop });
  Object.keys(R.tokH || {}).forEach((k) => {
    if (!list.some((o) => o.k === k)) {
      delete R.tokH![k];
      delete local[k];
    }
  });
  saveTokens(R.id, local);
  R.pub = [...kept];
  R.pubAt = Date.now();
  R.psig = sig;
  return list.length;
}

/** 這台電腦沒有鑰匙的人：換一把新的（舊連結失效） */
export async function regen(scope: RepoScope, D: RcData, R: Round, keys: string[]): Promise<number> {
  const local = localTokens(R.id);
  const ppl = IEP.webPeople(D, R).filter((o) => keys.includes(o.k) && R.tokH?.[o.k]);
  const olds: string[] = [];
  const docs = ppl.map((o) => {
    const r = IEP.regenTok(R, local, o.k);
    if (r.old && r.old !== r.h) olds.push(r.old);
    return { h: r.h, doc: { ...IEP.publicDoc(D, R, o), pk: o.k } };
  });
  await callNx("nxIepPublish", { sid: scope.sid, termId: scope.termId, roundId: R.id, docs, drop: olds });
  saveTokens(R.id, local);
  R.pub = [...new Set((R.pub || []).filter((h) => !olds.includes(h)).concat(docs.map((d) => d.h)))];
  return docs.length;
}

/** 要連線的步驟（發布、換連結、結束）只做一次：存檔被搶先、用新資料重做時（useIep 的 edit），
    不再連一次，把第一次做完的連結狀態（tokH、pub、pubAt）套到新的 R 上 */
export function once<T>(step: (D: RcData, R: Round) => Promise<T>): (D: RcData, R: Round) => Promise<T> {
  let done: { v: T; tokH: Record<string, string>; pub: string[]; pubAt?: number; psig?: string; sigSet: boolean } | null = null;
  return async (D, R) => {
    if (done) {
      R.tokH = { ...done.tokH };
      R.pub = [...done.pub];
      if (done.pubAt != null) R.pubAt = done.pubAt;
      // 簽章只在這一步改了它時才套（換連結不動簽章：別台剛更新的不要蓋回舊的）
      if (done.sigSet) {
        if (done.psig != null) R.psig = done.psig;
        else delete R.psig;
      }
      return done.v;
    }
    const sig0 = R.psig;
    const v = await step(D, R);
    done = { v, tokH: { ...(R.tokH || {}) }, pub: [...(R.pub || [])], pubAt: R.pubAt, psig: R.psig, sigSet: R.psig !== sig0 };
    return v;
  };
}

/** 結束調查：連結失效、線上回覆刪掉（已經讀回調查單的留著）。會改 R */
export async function closeOnline(scope: RepoScope, R: Round): Promise<void> {
  if ((R.pub || []).length) await callNx("nxIepClose", { sid: scope.sid, termId: scope.termId, roundId: R.id });
  R.pub = [];
  R.tokH = {};
  delete R.psig;
  dropTokens(R.id);
}

/** 讀回線上回覆（新位置），收比上次新的。回傳收了幾份；會改 R */
export async function pull(scope: RepoScope, D: RcData, R: Round): Promise<number> {
  const fb = firebase();
  if (!fb || !(R.pub || []).length) return 0;
  // 用全部的人（不只現在要發連結的）：取消「家長也發連結」之後，已經送出的家長回覆也要收進來
  const by = new Map(IEP.consolidate(D, R, { all: true }).map((o) => [o.k, o]));
  const rs = await getDocs(collection(fb.db, `schools/${scope.sid}/terms/${scope.termId}/iep/${R.id}/responses`));
  let n = 0;
  rs.forEach((d) => {
    const x = d.data() as { pk?: string; free?: string[]; note?: string; at?: { toMillis?: () => number } | number; seen?: string[] };
    const o = by.get(String(x.pk || ""));
    const at = x.at && typeof x.at === "object" && x.at.toMillis ? x.at.toMillis() : +(x.at as number) || 0;
    if (o && IEP.applyWeb(R, o, { free: x.free || [], note: x.note || "", at, seen: Array.isArray(x.seen) ? x.seen : null })) n++;
  });
  return n;
}

/* ── 連結存到雲端（2026-12 板橋：在桌機發布，換筆電就看不到連結）──
   兩個地方，換電腦（或公用電腦關掉分頁）打開 IEP 頁就自動帶過來：
   ・iep/{調查}/keys/main：每份調查單一份，管理者／編輯和這份調查單的 readers（發起人、學生的個管）讀寫。
     老師自己開的調查也有備份（2026-12 板橋：老師在辦公室電腦用「公用電腦」發布，關掉分頁連結就沒了）。格式 { tok: { 出席者代號: [鑰匙, 雜湊] } }
   ・staff/iepkeys：舊的、整間學校一份，只有管理者／編輯（照舊讀寫，之前存的拿得到）。格式 { rounds: { 調查 id: {…} } }
   只收雜湊和調查單（R.tokH）對得上的，舊的、對不上的不帶。 */
const KEYS_DOC = "iepkeys";
type KeysBlob = { rounds?: Record<string, LocalTokens> };
const parse = <T,>(s: unknown): T | null => {
  try {
    return s ? (JSON.parse(String(s)) as T) : null;
  } catch {
    return null;
  }
};

/** 雲端和這台電腦的鑰匙合併（三邊互補）；雲端少了就補上去。回傳這台電腦多拿到幾把。
    要比對的雜湊以伺服器上最新的調查單為準（同一個交易裡讀）：這台電腦的畫面可能還沒更新，
    拿舊的雜湊去比會把別台剛存上去的新鑰匙蓋掉（2026-12-16 板橋：重新產生一位家長的連結後，別台一直看不到）。
    staff：要不要一起用 staff/iepkeys（預設看 scope.role；老師讀不到那份） */
export async function syncKeys(scope: RepoScope, rounds: Round[], via?: { db: Firestore; uid: string; staff?: boolean }): Promise<number> {
  const fb = via ? null : firebase();
  const db = via ? via.db : fb?.db;
  const uid = via ? via.uid : fb?.auth.currentUser?.uid;
  if (!db || !uid || !rounds.length) return 0;
  const staff = via?.staff ?? (scope.role === "admin" || scope.role === "editor");
  const { doc, runTransaction, serverTimestamp } = await import("firebase/firestore");
  const base = `schools/${scope.sid}/terms/${scope.termId}/`;
  const ref = doc(db, base + "staff/" + KEYS_DOC);
  const stamp = (rev: number) => ({ rev, updatedBy: uid, updatedAt: serverTimestamp() });
  let got = 0;
  await runTransaction(db, async (tx) => {
    // 交易裡所有讀取都要在寫入之前
    let cur: { json?: string; rev?: number } | null = null;
    if (staff) {
      const s = await tx.get(ref);
      cur = s.exists() ? (s.data() as { json?: string; rev?: number }) : null;
    }
    const cloud = parse<KeysBlob>(cur?.json)?.rounds || {};
    const all = readAll();
    // 只讀有連結（這台、雲端或調查單上）的調查單
    const ids = rounds.map((R) => R.id).filter((id) => Object.keys(cloud[id] || {}).length || Object.keys(all[id] || {}).length || Object.keys(rounds.find((R) => R.id === id)?.tokH || {}).length);
    const fresh = new Map<string, Record<string, string>>();
    const per = new Map<string, { rev: number; exists: boolean; tok: LocalTokens }>();
    for (const id of ids) {
      const rs = await tx.get(doc(db, base + "iep/" + id));
      // 調查單已經刪掉了：不讀它的鑰匙（老師的規則要讀調查單的 readers，讀不到）
      if (!rs.exists()) {
        fresh.set(id, {});
        continue;
      }
      fresh.set(id, parse<Round>((rs.data() as { json?: string }).json)?.tokH || rounds.find((R) => R.id === id)?.tokH || {});
      const ks = await tx.get(doc(db, base + "iep/" + id + "/keys/main"));
      const kd = ks.exists() ? (ks.data() as { json?: string; rev?: number }) : null;
      per.set(id, { rev: kd?.rev || 0, exists: ks.exists(), tok: parse<{ tok?: LocalTokens }>(kd?.json)?.tok || {} });
    }
    let up = false;
    got = 0;
    const writes: (() => void)[] = [];
    ids.forEach((id) => {
      const want = fresh.get(id) || {};
      const loc = (all[id] = all[id] || {});
      const cl = staff ? (cloud[id] = cloud[id] || {}) : null;
      const p = per.get(id);
      let pup = false;
      Object.keys(want).forEach((pk) => {
        const ok = (v: [string, string] | undefined) => !!v && v[1] === want[pk];
        const best = [loc[pk], p?.tok[pk], cl?.[pk]].find(ok);
        if (!best) return;
        if (!ok(loc[pk])) {
          loc[pk] = best;
          got++;
        }
        if (cl && !ok(cl[pk])) {
          cl[pk] = best;
          up = true;
        }
        if (p && !ok(p.tok[pk])) {
          p.tok[pk] = best;
          pup = true;
        }
      });
      // 調查單已經沒有的人：雲端那份拿掉
      if (cl) {
        Object.keys(cl).forEach((pk) => {
          if (!want[pk]) {
            delete cl[pk];
            up = true;
          }
        });
        if (!Object.keys(cl).length) delete cloud[id];
      }
      if (p) {
        Object.keys(p.tok).forEach((pk) => {
          if (!want[pk]) {
            delete p.tok[pk];
            pup = true;
          }
        });
        const r = doc(db, base + "iep/" + id + "/keys/main");
        if (!Object.keys(p.tok).length) {
          if (p.exists) writes.push(() => tx.delete(r));
        } else if (pup) writes.push(() => tx.set(r, { json: JSON.stringify({ tok: p.tok }), ...stamp(p.rev + 1) }));
      }
    });
    writeAll(all);
    if (staff && up) writes.push(() => tx.set(ref, { json: JSON.stringify({ rounds: cloud }), ...stamp((cur?.rev || 0) + 1) }));
    writes.forEach((w) => w());
  });
  return got;
}

/** 連結的「指紋」：有人換了連結（數量不變）也會變，用來決定要不要再和雲端對一次 */
export const keySigOf = (rounds: Round[]) =>
  rounds
    .map((r) => r.id + ":" + Object.values(r.tokH || {}).sort().join(",") + ":" + (r.pubAt || 0))
    .join("|");
