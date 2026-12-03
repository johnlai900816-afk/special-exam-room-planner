/* 規則頁（§9h），端對端（模擬器）：
     1. 管理者真的登入、寫入範例資料；改兩條排課規則（學期設定＋staff/ruleLog 同一批）→ 復原
     2. 老師登入：讀得到學期設定（規則頁）；同樣的變更寫不進去；送出建議（ruleReq）只讀得到自己的
     3. 管理者讀到建議、載入檢查、套用並標成已處理；老師看到狀態變了
     4. 檢視登入：讀得到學期設定，讀不到建議與紀錄，也不能送出
   規則是 firestore.rules.next。要 Firestore＋Auth 模擬器：cd web && npm run test:e2e（這個檔案用學校 s8） */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimsOf } from "../lib/accounts";
import { CORE } from "../lib/core";
import { applyOps, diffRecords } from "../lib/nx/apply";
import { firestoreReqStore, type RuleReq } from "../lib/nx/ruleReq";
import { checkAi, planRuleChange, readLog, schedGet, schedKeys, schedRules, undoChanges } from "../lib/nx/rules";
import { SCHED_COLS } from "../lib/nx/sched";
import { createFirestoreRepo, demoRecords, scopeOf, splitD, toCoreD, type Repo, type RepoScope } from "../lib/repo";

const PROJECT = "demo-rc";
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const FS = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const T = "schools/s8/terms/t1";

let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];

async function authRest(path: string, body: unknown, owner = false) {
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/${path}?key=fake`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(owner ? { Authorization: "Bearer owner" } : {}) },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(path + " " + r.status + " " + (await r.text()));
  return r.json() as Promise<{ localId: string }>;
}
async function signIn(email: string, claims: Record<string, string>): Promise<{ repo: Repo; db: Firestore; scope: RepoScope }> {
  const u = await authRest("accounts:signUp", { email, password: "pass1234", returnSecureToken: true });
  await authRest(`projects/${PROJECT}/accounts:update`, { localId: u.localId, emailVerified: true, customAttributes: JSON.stringify(claims) }, true);
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake", authDomain: "localhost" }, email);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://" + AUTH, { disableWarnings: true });
  const cred = await signInWithEmailAndPassword(auth, email, "pass1234");
  const c = claimsOf((await cred.user.getIdTokenResult(true)).claims);
  expect(c).toMatchObject(claims);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, FS[0], +FS[1]);
  const scope = scopeOf(c, cred.user.uid, "t1")!;
  return { repo: createFirestoreRepo(db, scope), db, scope };
}
/** watch 一次拿到目前的清單 */
const listOnce = (s: ReturnType<typeof firestoreReqStore>) =>
  new Promise<RuleReq[]>((ok, bad) => {
    const stop = s.watch(
      (a) => {
        stop();
        ok(a);
      },
      (e) => bad(e),
    );
  });

/** 等到清單符合條件（第一次快照可能還是快取裡的舊內容） */
const waitFor = (s: ReturnType<typeof firestoreReqStore>, ok: (a: RuleReq[]) => boolean) =>
  new Promise<RuleReq[]>((done, bad) => {
    const t = setTimeout(() => bad(new Error("等不到")), 10000);
    const stop = s.watch(
      (a) => {
        if (!ok(a)) return;
        clearTimeout(t);
        stop();
        done(a);
      },
      (e) => bad(e),
    );
  });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, "../firestore.rules.next"), "utf8"), host: FS[0], port: +FS[1] },
  });
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "schools/s8"), { name: "測試國中八", currentTerm: "t1", mode: "native" });
    await setDoc(doc(db, T), { ...splitD(CORE.emptyData()).term, rev: 1, updatedBy: "seed", updatedAt: new Date(0) });
  });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env?.cleanup();
});

describe("規則頁：管理者套用與復原、老師建議、檢視只看", () => {
  it("一路走完", async () => {
    const A = await signIn("rl-admin@school.test", { sid: "s8", role: "admin" });
    let L = await A.repo.load();
    await applyOps(A.repo, diffRecords(L.records, demoRecords(), SCHED_COLS), L.revs, { chunk: 40 });
    L = await A.repo.load();
    const who = { uid: A.scope.uid, name: "主任" };

    // 1. 管理者改兩條、復原
    const p = planRuleChange(L.records, { tab: "sched", changes: [{ key: "sDay", from: 3, to: 2 }, { key: "regClash", from: true, to: false }], via: "手動", who, at: Date.now() });
    await applyOps(A.repo, p.ops, L.revs);
    L = await A.repo.load();
    let D = toCoreD(L.records);
    expect([schedGet(D, "sDay"), schedGet(D, "regClash")]).toEqual([2, false]);
    const e0 = readLog(L.records)[0];
    await applyOps(A.repo, planRuleChange(L.records, { tab: "sched", changes: undoChanges(e0, (k) => schedGet(D, k)).changes, via: "復原", who, at: Date.now(), undoOf: e0.id }).ops, L.revs);
    L = await A.repo.load();
    D = toCoreD(L.records);
    expect([schedGet(D, "sDay"), schedGet(D, "regClash")]).toEqual([3, true]);
    expect(readLog(L.records).map((e) => [e.via, !!e.undone])).toEqual([
      ["手動", true],
      ["復原", false],
    ]);

    // 2. 老師
    const tid = D.teachers.find((t) => t.role === "資源班")!.id;
    const Tc = await signIn("rl-teacher@school.test", { sid: "s8", role: "teacher", tid });
    const TL = await Tc.repo.load();
    expect(TL.records.term?.settings).toBeTruthy();
    expect(TL.records.staff).toEqual({});
    expect(schedRules(toCoreD(TL.records)).length).toBeGreaterThan(20);
    const tp = planRuleChange(TL.records, { tab: "sched", changes: [{ key: "sDay", from: 3, to: 2 }], via: "建議", who: { uid: Tc.scope.uid, name: "林老師" }, at: Date.now() });
    await expect(applyOps(Tc.repo, tp.ops, TL.revs)).rejects.toThrow();
    const tStore = firestoreReqStore(Tc.db, Tc.scope);
    const qid = await tStore.add({ kind: "sug", tab: "sched", text: "學生一天最多抽離 2 節", changes: JSON.stringify([{ key: "sDay", to: 2 }]) }, { name: "林老師" });
    await tStore.add({ kind: "fix", tab: "sched", ruleNo: 26, rule: "同一位學生同一節只能在一組", text: "想讓一位學生同時上兩組" }, { name: "林老師" });
    await expect(tStore.setStatus(qid, "done", { name: "林老師" })).rejects.toThrow();
    expect((await listOnce(tStore)).length).toBe(2);

    // 3. 管理者處理建議
    const aStore = firestoreReqStore(A.db, A.scope);
    const list = await listOnce(aStore);
    const q = list.find((x) => x.id === qid)!;
    expect(q).toMatchObject({ byName: "林老師", tid, status: "open" });
    L = await A.repo.load();
    D = toCoreD(L.records);
    const c = checkAi({ changes: JSON.parse(q.changes!) }, schedRules(D, { staff: true }), schedKeys(D), (k) => schedGet(D, k));
    await applyOps(A.repo, planRuleChange(L.records, { tab: "sched", changes: c.changes, via: "建議", who, at: Date.now(), reqId: qid }).ops, L.revs);
    await aStore.setStatus(qid, "done", who);
    L = await A.repo.load();
    expect(schedGet(toCoreD(L.records), "sDay")).toBe(2);
    expect(readLog(L.records).slice(-1)[0]).toMatchObject({ via: "建議", reqId: qid });
    expect((await waitFor(tStore, (a) => a.find((x) => x.id === qid)?.status === "done")).length).toBe(2);

    // 4. 檢視
    const V = await signIn("rl-viewer@school.test", { sid: "s8", role: "viewer" });
    const VL = await V.repo.load();
    expect(VL.records.term?.settings).toBeTruthy();
    await expect(getDoc(doc(V.db, T + "/staff/ruleLog"))).rejects.toThrow();
    await expect(firestoreReqStore(V.db, V.scope).add({ kind: "fix", tab: "sched", text: "x" }, { name: "教務" })).rejects.toThrow();
    await expect(listOnce(firestoreReqStore(V.db, V.scope))).rejects.toThrow();
  }, 120000);
});
