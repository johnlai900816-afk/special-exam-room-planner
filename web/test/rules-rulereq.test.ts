/* 規則頁（§9h）的規則：web/firestore.rules.next。要 Firestore 模擬器：cd web && npm run test:rules
     ruleReq/{id}       管理者／編輯讀全部、改狀態、刪；老師只讀自己寫的、只能新增自己的（status＝open）；檢視只能看規則頁，不能寫也不能讀
     staff/ruleLog      異動紀錄：只有管理者／編輯（和其他 staff 文件一樣）
     學期設定            老師、檢視讀得到（規則頁要用），只有管理者／編輯寫 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const T = "schools/s1/terms/t1";
const Q = T + "/ruleReq";
let env: RulesTestEnvironment;
type Claims = { sid?: string; role?: string; tid?: string };
const as = (uid: string, c: Claims): Firestore => env.authenticatedContext(uid, { email: uid + "@school.test", email_verified: true, ...c }).firestore() as unknown as Firestore;
const admin = () => as("uAdmin", { sid: "s1", role: "admin" });
const editor = () => as("uEditor", { sid: "s1", role: "editor" });
const r1 = () => as("uR1", { sid: "s1", role: "teacher", tid: "r1" });
const r2 = () => as("uR2", { sid: "s1", role: "teacher", tid: "r2" });
const viewer = () => as("uView", { sid: "s1", role: "viewer" });
const other = () => as("uOther", { sid: "s2", role: "admin" });
const anon = () => env.unauthenticatedContext().firestore() as unknown as Firestore;

const meta = (rev: number) => ({ rev, updatedBy: "seed", updatedAt: new Date(0) });
const stamp = (uid: string, rev: number) => ({ rev, updatedBy: uid, updatedAt: serverTimestamp() });
const req = (uid: string, o: Record<string, unknown> = {}) => ({ kind: "sug", tab: "sched", text: "學生一天最多抽離 2 節", byUid: uid, byName: "林老師", at: 1700000000000, status: "open", ...o });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-nx-rules-rulereq",
    firestore: { rules: readFileSync(resolve(__dirname, "../firestore.rules.next"), "utf8") },
  });
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const set = (p: string, d: Record<string, unknown>) => setDoc(doc(db, p), d);
    await set("schools/s1", { name: "測試國中" });
    await set(T, { title: "115-1", settings: { sDay: 3 }, ...meta(1) });
    await set(T + "/staff/ruleLog", { json: '{"list":[]}', ...meta(1) });
    await set(Q + "/a1", { ...req("uR1", { tid: "r1" }), ...meta(1) });
    await set(Q + "/a2", { ...req("uR2", { tid: "r2", kind: "fix", rule: "同一位學生同一節只能在一組", ruleNo: 26 }), ...meta(1) });
  });
});

describe("規則的修改請求與建議（ruleReq）", () => {
  it("管理者／編輯讀全部；老師只讀得到自己寫的（查詢要帶 byUid）；檢視、別校、沒登入都讀不到", async () => {
    await assertSucceeds(getDocs(collection(admin(), Q)));
    await assertSucceeds(getDocs(collection(editor(), Q)));
    await assertSucceeds(getDoc(doc(r1(), Q + "/a1")));
    await assertFails(getDoc(doc(r1(), Q + "/a2")));
    await assertFails(getDoc(doc(r2(), Q + "/a1")));
    await assertSucceeds(getDocs(query(collection(r1(), Q), where("byUid", "==", "uR1"))));
    await assertFails(getDocs(collection(r1(), Q)));
    await assertFails(getDocs(collection(viewer(), Q)));
    await assertFails(getDoc(doc(viewer(), Q + "/a1")));
    await assertFails(getDocs(collection(other(), Q)));
    await assertFails(getDoc(doc(anon(), Q + "/a1")));
  });

  it("老師新增自己的建議、修改請求（open）；不能冒名、不能先標成已處理、不能寫別人的 tid", async () => {
    await assertSucceeds(setDoc(doc(r1(), Q + "/n1"), { ...req("uR1", { tid: "r1" }), ...stamp("uR1", 1) }));
    await assertSucceeds(setDoc(doc(r1(), Q + "/n2"), { ...req("uR1", { tid: "r1", kind: "fix", ruleNo: 3, rule: "第 3 條", changes: "[]" }), ...stamp("uR1", 1) }));
    await assertFails(setDoc(doc(r1(), Q + "/n3"), { ...req("uR2", { tid: "r1" }), ...stamp("uR1", 1) }));
    await assertFails(setDoc(doc(r1(), Q + "/n4"), { ...req("uR1", { tid: "r1", status: "done" }), ...stamp("uR1", 1) }));
    await assertFails(setDoc(doc(r1(), Q + "/n5"), { ...req("uR1", { tid: "r2" }), ...stamp("uR1", 1) }));
    await assertFails(setDoc(doc(r1(), Q + "/n6"), { ...req("uR1", { tid: "r1", doneBy: "我" }), ...stamp("uR1", 1) }));
    await assertFails(setDoc(doc(r1(), Q + "/n7"), { ...req("uR1", { tid: "r1" }), ...stamp("uR1", 2) }));
    await assertFails(setDoc(doc(r1(), Q + "/n8"), { ...req("uR1", { tid: "r1" }), ...stamp("uR1", 1), updatedBy: "uR2" }));
  });

  it("形狀：種類、分頁、長度、多的欄位都要對", async () => {
    const bad: Record<string, unknown>[] = [
      { kind: "apply" },
      { tab: "iep" },
      { text: "x".repeat(1001) },
      { byName: "x".repeat(61) },
      { ruleNo: 1000 },
      { ruleNo: 1.5 },
      { changes: "x".repeat(8001) },
      { at: "昨天" },
      { students: ["s1"] },
    ];
    for (const o of bad) await assertFails(setDoc(doc(r1(), Q + "/b"), { ...req("uR1", { tid: "r1", ...o }), ...stamp("uR1", 1) }));
    const lack = { ...req("uR1", { tid: "r1" }) } as Record<string, unknown>;
    delete lack.text;
    await assertFails(setDoc(doc(r1(), Q + "/b"), { ...lack, ...stamp("uR1", 1) }));
  });

  it("檢視、別校不能新增；管理者／編輯可以新增（自己的）", async () => {
    await assertFails(setDoc(doc(viewer(), Q + "/v"), { ...req("uView"), ...stamp("uView", 1) }));
    await assertFails(setDoc(doc(other(), Q + "/o"), { ...req("uOther"), ...stamp("uOther", 1) }));
    await assertSucceeds(setDoc(doc(editor(), Q + "/e"), { ...req("uEditor", { kind: "fix" }), ...stamp("uEditor", 1) }));
  });

  it("只有管理者／編輯改狀態（只能改 status、doneBy、doneAt，rev +1）；老師不能改自己的、不能刪", async () => {
    await assertSucceeds(updateDoc(doc(admin(), Q + "/a1"), { status: "done", doneBy: "主任", doneAt: 1, ...stamp("uAdmin", 2) }));
    await assertFails(updateDoc(doc(editor(), Q + "/a2"), { status: "no", text: "改掉內容", ...stamp("uEditor", 2) }));
    await assertFails(updateDoc(doc(editor(), Q + "/a2"), { status: "maybe", ...stamp("uEditor", 2) }));
    await assertFails(updateDoc(doc(editor(), Q + "/a2"), { status: "no", ...stamp("uEditor", 3) }));
    await assertSucceeds(updateDoc(doc(editor(), Q + "/a2"), { status: "no", ...stamp("uEditor", 2) }));
    await assertFails(updateDoc(doc(r1(), Q + "/a1"), { text: "改一下", ...stamp("uR1", 3) }));
    await assertFails(deleteDoc(doc(r1(), Q + "/a1")));
    await assertSucceeds(deleteDoc(doc(admin(), Q + "/a1")));
  });
});

describe("異動紀錄與學期設定", () => {
  it("staff/ruleLog 只有管理者／編輯讀寫；學期設定大家讀、只有管理者／編輯寫", async () => {
    await assertSucceeds(getDoc(doc(editor(), T + "/staff/ruleLog")));
    await assertSucceeds(setDoc(doc(editor(), T + "/staff/ruleLog"), { json: '{"list":[1]}', ...stamp("uEditor", 2) }));
    await assertFails(getDoc(doc(r1(), T + "/staff/ruleLog")));
    await assertFails(getDoc(doc(viewer(), T + "/staff/ruleLog")));
    await assertFails(setDoc(doc(r1(), T + "/staff/ruleLog"), { json: "{}", ...stamp("uR1", 3) }));
    await assertSucceeds(getDoc(doc(r1(), T)));
    await assertSucceeds(getDoc(doc(viewer(), T)));
    await assertFails(setDoc(doc(r1(), T), { title: "115-1", settings: { sDay: 2 }, ...stamp("uR1", 2) }));
    await assertFails(setDoc(doc(viewer(), T), { title: "115-1", settings: { sDay: 2 }, ...stamp("uView", 2) }));
    await assertSucceeds(setDoc(doc(admin(), T), { title: "115-1", settings: { sDay: 2 }, ...stamp("uAdmin", 2) }));
  });
});
