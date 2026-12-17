"use client";
/* 我的 IEP 的資料操作：調查單存在 iep/{id}（json＝iep.js 的 round），寫入一律 Repo.put 帶 rev；
   發過填空堂邀請（R.inv）的調查單，每次存檔順便更新 iepInvite（內容一樣的不寫）。 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { failText, toast } from "@/components/Toast";
import { IEP, type Busy, type Round } from "@/lib/iep";
import type { IepRoundDoc } from "@/lib/model";
import { inviteDocs, inviteWrites, nextOrd, roundDoc } from "@/lib/nx/iepSync";
import { useNx } from "@/lib/nx/session";
import { roText } from "@/lib/oldApp";
import { RevConflictError, revKey, toCoreD, type Loaded, type Repo, type RepoScope } from "@/lib/repo";
import type { Board } from "@/lib/schedule";
import type { RcData } from "@/lib/types";

/** IEP 畫面的資料來源：老師端（我的 IEP，只有自己的）或管理者端（IEP 會議，全部；tid＝''，iep.js 的 SC='' 管理者模式） */
export interface IepSource {
  repo: Repo;
  data: Loaded;
  D: RcData;
  board: Board | null;
  /** 名冊老師 id；''＝管理者（全部的調查、全部的學生、個管篩選、會議設定） */
  tid: string;
  ro: boolean;
  scope: RepoScope;
  demo: boolean;
  /** 可以發布線上連結（登入、不是範例資料） */
  online: boolean;
  admin: boolean;
}
const SrcCtx = createContext<IepSource | null>(null);
/** 管理者頁面包一層，下面的 IEP 元件就用管理者的資料與範圍 */
export const IepSourceProvider = SrcCtx.Provider;

export function useIepSource(): IepSource {
  const s = useContext(SrcCtx);
  const x = useNx();
  if (s) return s;
  return {
    repo: x.repo!,
    data: x.data!,
    D: x.D!,
    board: x.board,
    tid: x.tid,
    ro: !x.writable("iep") || x.repo!.readOnly,
    scope: x.scope!,
    demo: x.demo,
    online: !x.demo && !!x.user,
    admin: false,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* 存檔狀態（2026-12 板橋：網路慢時點了格子沒反應、斷線也看不出來，老師不知道哪些有存到）。
   調查頁最上面顯示：存檔中…（N 個）／已存檔 10:32／沒有存到（N 個） */
export interface SaveState {
  /** 還在排隊或正在存的改動 */
  pending: number;
  /** 最後一次存好的時間（ms） */
  at: number;
  /** 上次成功之後，沒存到的改動數 */
  failed: number;
  /** 最後一次失敗的原因（白話） */
  why: string;
}
let saveState: SaveState = { pending: 0, at: 0, failed: 0, why: "" };
const saveSubs = new Set<() => void>();
function setSave(f: (s: SaveState) => SaveState) {
  saveState = f(saveState);
  // 自動更新要看：還有沒存完的就先不要重新整理（components/UpdateWatcher.tsx）
  if (typeof window !== "undefined") (window as unknown as { __rcSaving?: number }).__rcSaving = saveState.pending;
  saveSubs.forEach((cb) => cb());
}
export function useSaveState(): SaveState {
  return useSyncExternalStore(
    (cb) => {
      saveSubs.add(cb);
      return () => void saveSubs.delete(cb);
    },
    () => saveState,
    () => saveState,
  );
}
/** 調查單 json 的上限（和 firestore.rules 的 iepShape 一樣） */
const JSON_CAP = 800000;
/** 這份調查單有沒有填空堂的邀請要跟著更新 */
const hasInv = (data: Loaded, R: Round) => !!R.inv || Object.values(data.records.iepInvite).some((v) => v.roundId === R.id);

export function useIep() {
  const x = useIepSource();
  const R0 = x.data.records;
  const revs = x.data.revs;
  const tid = x.tid;
  const ro = x.ro;
  const legacy = useNx().school?.mode === "legacy";

  /** iep.js 的 ctx（M、排好的節次、教室）：用畫面上已經算好的課表，不再算一次；weekBusy 會把結果快取在 ctx 上 */
  const ctx = useMemo(() => {
    const b = x.board;
    return b ? { M: b.M, slot: b.S.slot, room: b.room } : undefined;
  }, [x.board]);

  /** 忙碌時段（有課、不排課、別場已排的 IEP）：只在 app 裡排時間用，不放進公開資料 */
  const busyOf = useCallback(
    (D: RcData, R: Round): Busy => {
      try {
        return IEP.busyOf(D, R, ctx);
      } catch {
        return {};
      }
    },
    [ctx],
  );

  /** 照日期、節次、承辦有課、勾選重算候選時段（iep.js buildSlots）；失敗回傳 null */
  const rebuild = useCallback(
    (D: RcData, R: Round) => {
      try {
        return IEP.buildSlots(D, R, ctx);
      } catch {
        return null;
      }
    },
    [ctx],
  );

  const syncInvites = useCallback(
    async (D: RcData, R: Round, readers: string[], data: Loaded = x.data) => {
      // 時段暫時是空的（日期打到一半、節次全取消重選）：先不動，不然老師在填空堂填好的會整份被刪掉
      if (R.inv && !R.slots.length) return 0;
      const want = R.inv ? inviteDocs(D, R, readers, busyOf(D, R)) : {};
      const have = Object.fromEntries(Object.entries(data.records.iepInvite).filter(([, v]) => v.roundId === R.id));
      const ops = inviteWrites(want, have, R.id);
      for (const s of ops.set) await x.repo.put("iepInvite", s.id, s.data, s.isNew ? 0 : data.revs[revKey("iepInvite", s.id)]?.rev || 0);
      for (const id of ops.del) await x.repo.remove("iepInvite", id);
      return ops.set.length;
    },
    [x.repo, x.data, busyOf],
  );

  /** 調查單寫進去（rev 用算出 R 的那一份資料的）；被搶先就丟 RevConflictError。回傳新的 rev 和 readers */
  const putRound = useCallback(
    async (data: Loaded, D: RcData, R: Round) => {
      const prev: IepRoundDoc | undefined = data.records.iep[R.id];
      const doc = roundDoc(D, R, nextOrd(data.records.iep), prev);
      // 規則的上限（firestore.rules iepShape）：超過會被當成「沒有權限」，先講清楚
      if (doc.json.length > JSON_CAP)
        throw new Error("這份調查單太大了（約 " + Math.round(doc.json.length / 10000) + " 萬字，上限 " + JSON_CAP / 10000 + " 萬字），存不進去。請刪掉不用的學生、縮短日期，或拆成兩份調查。");
      const rev = await x.repo.put("iep", R.id, doc, prev ? data.revs[revKey("iep", R.id)]?.rev || 0 : 0);
      return { rev, readers: doc.readers };
    },
    [x.repo],
  );

  /** 存一份調查單（新的也一樣） */
  const save = useCallback(
    async (D: RcData, R: Round): Promise<boolean> => {
      if (ro) {
        toast(roText(legacy));
        return false;
      }
      try {
        const w = await putRound(x.data, D, R);
        if (hasInv(x.data, R)) await syncInvites(D, R, w.readers);
        return true;
      } catch (e) {
        toast(failText(e));
        return false;
      }
    },
    [ro, legacy, x.data, putRound, syncInvites],
  );

  // 改調查單一律排隊、用最新的資料（watch 一直在更新）：一次存一份；被搶先（別台剛存、或自己上一下的畫面還沒更新）
  // 就等一下用新的資料再做一次（2026-12 板橋：登錄紙本連點格子，第二下常常跳「內容剛被別人更新，請再改一次」）。
  // 所以 fn 可能會跑不只一次：要連線的（發布、換連結）把結果記在外面，第二次直接用，不要再連一次。
  const live = useRef(x.data);
  useEffect(() => {
    live.current = x.data;
  });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const mine = useRef<Record<string, number>>({});

  /** 改一份調查單：用一份新的 D（不動畫面上的那份），改完存檔 */
  const edit = useCallback(
    (rid: string, fn: (D: RcData, R: Round) => void | false | Promise<void | false>, opt?: { quiet?: boolean }): Promise<boolean> => {
      // quiet：使用者沒有按任何東西的背景合併（讀回線上回覆、填空堂）：失敗不跳訊息、不算「沒有存到」，下次打開會再做
      const quiet = !!opt?.quiet;
      if (ro) {
        if (quiet) return Promise.resolve(false);
        toast(roText(legacy));
        return Promise.resolve(false);
      }
      const revOf = (d: Loaded) => d.revs[revKey("iep", rid)]?.rev || 0;
      const run = async (): Promise<boolean> => {
        for (let i = 0; ; i++) {
          // 自己剛存的還沒回到畫面：等一下（最多 3 秒）
          for (let t = 0; t < 30 && revOf(live.current) < (mine.current[rid] || 0); t++) await sleep(100);
          const data = live.current;
          const D = toCoreD(data.records);
          const R = IEP.ensure(D).rounds.find((r) => r.id === rid);
          if (!R || !IEP.canEdit(D, R, tid)) {
            toast("只能改自己開的調查");
            return false;
          }
          const before = IEP.keysOf(R);
          // 舊的調查單（這次更新前發布的）沒有線上表單簽章：把改之前的內容當作線上的，之後改了期限、時段、名單才會提醒「更新線上表單」
          const sig0 = (R.pub || []).length && !R.psig ? IEP.pubSig(D, R) : "";
          if ((await fn(D, R)) === false) return false;
          if (sig0 && !R.psig && (R.pub || []).length) R.psig = sig0;
          // 新加的時段記下時間：讀回舊的線上回覆時，不會把他沒看過的時段當成「不行」
          IEP.stampKeys(R, before, Date.now());
          let w: { rev: number; readers: string[] };
          try {
            w = await putRound(data, D, R);
            mine.current[rid] = w.rev;
          } catch (e) {
            if (e instanceof RevConflictError && i < 5) {
              await sleep(300 * (i + 1));
              continue;
            }
            if (quiet) return false;
            toast(failText(e));
            setSave((st) => ({ ...st, failed: st.failed + 1, why: failText(e) }));
            return false;
          }
          // 調查單已經存好了：填空堂的邀請另外重試（不要再跑一次 fn，像「切換紙本」跑兩次就切回去了）
          if (!hasInv(data, R)) return true;
          for (let j = 0; ; j++) {
            try {
              await syncInvites(D, R, w.readers, live.current);
              return true;
            } catch (e) {
              if (e instanceof RevConflictError && j < 4) {
                await sleep(300 * (j + 1));
                continue;
              }
              if (!quiet) toast("調查單已存好，但填空堂沒有更新成功：" + failText(e));
              return true;
            }
          }
        }
      };
      const track = async (): Promise<boolean> => {
        let ok = false;
        try {
          ok = await run();
          return ok;
        } finally {
          // fn 自己回傳 false（沒有要改）也算正常：只有真的寫失敗才算沒存到（run 裡已經跳過訊息）
          setSave((st) => ({ ...st, pending: Math.max(0, st.pending - 1), ...(ok ? { at: Date.now(), failed: 0, why: "" } : {}) }));
        }
      };
      if (quiet) {
        const q = queue.current.then(run, run);
        queue.current = q.catch(() => {});
        return q;
      }
      setSave((st) => ({ ...st, pending: st.pending + 1 }));
      const p = queue.current.then(track, track);
      queue.current = p.catch(() => {});
      return p;
    },
    [ro, legacy, tid, putRound, syncInvites],
  );

  const create = useCallback(
    async (fn: (D: RcData) => Round | null): Promise<Round | null> => {
      const D = toCoreD(x.data.records);
      IEP.ensure(D);
      const R = fn(D);
      if (!R) return null;
      return (await save(D, R)) ? R : null;
    },
    [x.data, save],
  );

  const remove = useCallback(
    async (rid: string) => {
      try {
        // 先刪調查單，再刪填空堂的邀請：中途失敗時，調查單還在的話填空堂填的也還在
        await x.repo.remove("iep", rid);
        for (const [id, v] of Object.entries(x.data.records.iepInvite)) if (v.roundId === rid) await x.repo.remove("iepInvite", id);
        return true;
      } catch (e) {
        toast(failText(e));
        return false;
      }
    },
    [x.repo, x.data],
  );

  return { R0, revs, tid, ro, D: x.D, ctx, busyOf, rebuild, save, edit, create, remove, syncInvites, src: x };
}
