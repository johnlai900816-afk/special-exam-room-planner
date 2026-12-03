/* 規則的修改請求與老師的建議（§9h）：schools/{sid}/terms/{tid}/ruleReq/{id}
     kind  'fix'＝系統固定的規則想改（要改程式，給管理者看）；'sug'＝老師建議改可調整的規則（管理者套用）
     text  寫的話；rule／ruleNo＝哪一條；changes＝AI 整理好的變更（JSON，管理者載入時再檢查一次）
     byUid、byName、tid、at；status 'open'|'done'|'no'，doneBy、doneAt（只有管理者／編輯改）
   規則（firestore.rules.next）：管理者／編輯讀全部、改狀態、刪；老師只讀得到自己寫的、只能新增自己的（status 一定是 open）；檢視不能寫。
   不經過 Repo（不是名冊資料、也不進備份）：Firestore 版直接讀寫；範例資料、管理者以老師身分預覽時放在記憶體。 */
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, setDoc, where, type Firestore } from "firebase/firestore";
import type { RepoScope } from "../repo";
import type { Tab } from "./rules";

export interface RuleReq {
  id: string;
  kind: "fix" | "sug";
  tab: Tab;
  eid?: string;
  ruleNo?: number;
  rule?: string;
  text: string;
  changes?: string;
  byUid: string;
  byName: string;
  tid?: string;
  at: number;
  status: "open" | "done" | "no";
  doneBy?: string;
  doneAt?: number;
  rev?: number;
}
export type NewReq = Omit<RuleReq, "id" | "byUid" | "byName" | "tid" | "at" | "status" | "doneBy" | "doneAt" | "rev">;

export const reqPath = (s: Pick<RepoScope, "sid" | "termId">) => "schools/" + s.sid + "/terms/" + s.termId + "/ruleReq";
const isStaff = (s: RepoScope) => s.role === "admin" || s.role === "editor";

/** 要存的內容（長度照規則的上限截短；沒有的欄位不寫） */
export function reqDoc(scope: RepoScope, who: { name: string }, r: NewReq, at: number): Omit<RuleReq, "id" | "rev"> {
  const d: Omit<RuleReq, "id" | "rev"> = {
    kind: r.kind === "sug" ? "sug" : "fix",
    tab: r.tab === "exam" ? "exam" : "sched",
    text: String(r.text || "").trim().slice(0, 1000),
    byUid: scope.uid,
    byName: String(who.name || "").slice(0, 60),
    at,
    status: "open",
  };
  if (r.eid) d.eid = String(r.eid).slice(0, 60);
  if (Number.isInteger(r.ruleNo) && r.ruleNo! >= 0 && r.ruleNo! <= 999) d.ruleNo = r.ruleNo;
  if (r.rule) d.rule = String(r.rule).slice(0, 300);
  if (r.changes) d.changes = String(r.changes).slice(0, 8000);
  if (scope.tid) d.tid = scope.tid;
  return d;
}
export const newReqId = (at: number) => "q" + at.toString(36) + Math.random().toString(36).slice(2, 7);

export interface ReqStore {
  watch(next: (list: RuleReq[]) => void, fail?: (e: Error) => void): () => void;
  add(r: NewReq, who: { name: string }): Promise<string>;
  /** 管理者／編輯：標成已處理或不處理 */
  setStatus(id: string, status: RuleReq["status"], who: { name: string }): Promise<void>;
}

const sortReq = (a: RuleReq[]) => a.sort((x, y) => (x.status === "open" ? 0 : 1) - (y.status === "open" ? 0 : 1) || y.at - x.at);

export function firestoreReqStore(db: Firestore, scope: RepoScope): ReqStore {
  const col = collection(db, reqPath(scope));
  return {
    watch(next, fail) {
      const q = isStaff(scope) ? col : query(col, where("byUid", "==", scope.uid));
      return onSnapshot(
        q,
        (snap) => {
          const a: RuleReq[] = [];
          snap.forEach((d) => {
            const x = d.data() as RuleReq;
            a.push({ ...x, id: d.id, rev: +(x.rev || 0) });
          });
          next(sortReq(a));
        },
        (e) => fail?.(e),
      );
    },
    async add(r, who) {
      const at = Date.now(),
        id = newReqId(at);
      await setDoc(doc(col, id), { ...reqDoc(scope, who, r, at), rev: 1, updatedBy: scope.uid, updatedAt: serverTimestamp() });
      return id;
    },
    async setStatus(id, status, who) {
      const ref = doc(col, id);
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref);
        if (!s.exists()) throw new Error("這一筆已經被刪除了");
        const rev = +(s.data().rev || 0);
        tx.update(ref, { status, doneBy: String(who.name || "").slice(0, 60), doneAt: Date.now(), rev: rev + 1, updatedBy: scope.uid, updatedAt: serverTimestamp() });
      });
    },
  };
}

/** 記憶體版（範例資料、預覽）：照同樣的規則過濾 */
const MEM: { list: RuleReq[]; subs: Set<() => void> } = { list: [], subs: new Set() };
export function memoryReqStore(scope: RepoScope): ReqStore {
  const mine = () => sortReq(MEM.list.filter((r) => isStaff(scope) || r.byUid === scope.uid).map((r) => ({ ...r })));
  const ping = () => MEM.subs.forEach((f) => f());
  return {
    watch(next) {
      const f = () => next(mine());
      MEM.subs.add(f);
      f();
      return () => void MEM.subs.delete(f);
    },
    async add(r, who) {
      if (!isStaff(scope) && scope.role !== "teacher") throw new Error("檢視不能提出");
      const at = Date.now(),
        id = newReqId(at);
      MEM.list.push({ ...reqDoc(scope, who, r, at), id, rev: 1 });
      ping();
      return id;
    },
    async setStatus(id, status, who) {
      if (!isStaff(scope)) throw new Error("只有管理者或編輯可以修改");
      const x = MEM.list.find((r) => r.id === id);
      if (!x) throw new Error("這一筆已經被刪除了");
      Object.assign(x, { status, doneBy: who.name, doneAt: Date.now(), rev: (x.rev || 0) + 1 });
      ping();
    },
  };
}
/** 測試用：清掉記憶體版 */
export function resetMemoryReqs(): void {
  MEM.list = [];
}
