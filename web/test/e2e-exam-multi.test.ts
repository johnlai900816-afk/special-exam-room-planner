/* 一個學期好幾份段考，端對端（模擬器，§9g）：管理者真的登入，寫入範例資料後
     1. 第一份（第2次段考）排好、勾一位未到、存
     2. 新增第二份（9年級第1次複習考：只考九年級、口頭不用、從第一份複製考程與教室）並自動排列、存
        → 第一份的每一份文件內容與 rev 都沒變；第二份沒有口頭、只有九年級
     3. 兩份都有的監考老師登入：load() 與 watch() 都讀得到兩份段考裡自己的試場；讀不到 private、別人的試場
     4. 第二份的查考場連結；刪掉第二份（連結跟著失效），第一份還在
   規則是 firestore.rules.next。要 Firestore＋Auth 模擬器：cd web && npm run test:e2e（這個檔案用學校 s7） */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimsOf } from "../lib/accounts";
import { CORE } from "../lib/core";
import { applyOps, diffRecords } from "../lib/nx/apply";
import { gradeOf } from "../lib/nx/examCore";
import { deleteExamOps, EID, examList, examOps, loadExam, newExam, newExamId } from "../lib/nx/examData";
import { build, runSolve } from "../lib/nx/examOut";
import { dropViews, pushViews, readView, regOf, withClassKeys } from "../lib/nx/examView";
import { SCHED_COLS } from "../lib/nx/sched";
import { createFirestoreRepo, demoRecords, scopeOf, splitD, toCoreD, type Repo } from "../lib/repo";
import type { Loaded } from "../lib/repo";

const PROJECT = "demo-rc";
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const FS = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const T = "schools/s7/terms/t1";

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
async function signIn(email: string, claims: Record<string, string>): Promise<{ repo: Repo; db: Firestore }> {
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
  return { repo: createFirestoreRepo(db, scopeOf(c, cred.user.uid, "t1")!), db };
}
/** 沒登入（查考場連結的人） */
function anon(): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake" }, "anon-exam-multi");
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, FS[0], +FS[1]);
  return db;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, "../firestore.rules.next"), "utf8"), host: FS[0], port: +FS[1] },
  });
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "schools/s7"), { name: "測試國中七", currentTerm: "t1", mode: "native" });
    await setDoc(doc(db, T), { ...splitD(CORE.emptyData()).term, rev: 1, updatedBy: "seed", updatedAt: new Date(0) });
  });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env?.cleanup();
});

const ofE = <T,>(o: Record<string, T>, e: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(e + "/")));
const firstOf = (L: Loaded) => JSON.stringify([
  L.records.exam[EID],
  L.records.examPrivate[EID + "/data"],
  ofE(L.records.examPlace, EID),
  ofE(L.records.examSeat, EID),
  Object.entries(L.revs).filter(([k]) => /^exam/.test(k) && k.split("/")[1] === EID).sort(),
]);


// 段考日期是寫死的（115 學年 11 月），過了「最後一天＋7 天」連結就到期、規則不收。測連結時把考程挪到 10 天後
function liveCtx<T extends { D: { title?: string; sessions: { date: string; dow?: string }[] } }>(X: T): T {
  const d = new Date(Date.now() + 10 * 864e5), md = d.getMonth() + 1 + "/" + d.getDate();
  return { ...X, D: { ...X.D, title: "", sessions: X.D.sessions.map((s) => ({ ...s, date: md, dow: "" })) } };
}

describe("一個學期好幾份段考", () => {
  it("新增九年級複習考（口頭不用）並排好 → 第一份沒變 → 老師兩份的監考都看得到 → 刪掉第二份", async () => {
    const { repo, db } = await signIn("mx-admin@school.test", { sid: "s7", role: "admin" });
    let L = await repo.load();
    await applyOps(repo, diffRecords(L.records, demoRecords(), SCHED_COLS), L.revs, { chunk: 40 });
    L = await repo.load();

    // 1. 第一份：第2次段考
    const ld = loadExam(L.records, toCoreD(L.records));
    ld.E.title = "115學年度第1學期第2次段考";
    ld.E.students.forEach((s, i) => (s.sv = i % 3 === 0 ? { ext: "*" } : i % 3 === 1 ? { small: "*" } : { read: "*", oral: "*" }));
    const X = build(ld.E);
    runSolve(X, "all");
    const k0 = Object.keys(X.D.assign)[0];
    X.D.handIn = { [k0.split("|")[1]]: { [k0.split("|")[0]]: "absent" } };
    await applyOps(repo, examOps(L.records, X.D, null), L.revs, { chunk: 100 });
    L = await repo.load();
    const before = firstOf(L);
    expect(L.records.examPrivate[EID + "/data"].json).toContain("absent");

    // 2. 第二份：9年級第1次複習考（和段考頁「新增段考」一樣）
    const rd = toCoreD(L.records);
    rd.students.forEach((s) => gradeOf(s) === 9 && ((s as unknown as { examSvc: unknown }).examSvc = { ext: "*", oral: ["國文"] }));
    const E2 = newExam(rd, { title: "115學年度 9年級第1次複習考", from: loadExam(L.records, rd).E, sessions: true, rooms: true, proctors: true, grades: [9], svc: "roster", svcOff: ["oral"] });
    const eid2 = newExamId(L.records);
    await applyOps(repo, examOps(L.records, E2, null, eid2), L.revs, { chunk: 100 });
    L = await repo.load();
    expect(firstOf(L)).toBe(before);
    expect(examList(L.records).map((x) => x.eid).sort()).toEqual([EID, eid2].sort());
    const l2 = loadExam(L.records, rd, eid2);
    expect(l2.saved).toBe(true);
    expect(l2.changed).toBe(false);
    expect(l2.E.students.length).toBeGreaterThan(0);
    expect(l2.E.students.every((s) => gradeOf(s) === 9)).toBe(true);
    expect(l2.E.settings.svcOff).toEqual(["oral"]);
    const X2 = build(l2.E);
    expect(X2.M.parts.length).toBeGreaterThan(0);
    expect(X2.M.parts.some((p: { oral: boolean }) => p.oral)).toBe(false);
    const pl2 = ofE(L.records.examPlace, eid2);
    expect(Object.keys(pl2).length).toBeGreaterThan(0);
    Object.values(pl2).forEach((p) => p.stu.forEach((s) => expect(s.c[0]).toBe("9")));
    Object.values(pl2).forEach((p) => p.stu.forEach((s) => expect(s.sv).not.toContain("口頭")));

    // 3. 兩份都有監考的老師
    const tids = (e: string) => new Set(Object.values(ofE(L.records.examPlace, e)).flatMap((p) => p.proctorIds));
    const t1 = tids(EID),
      t2 = tids(eid2);
    const tid = [...t2].find((id) => t1.has(id))!;
    expect(tid).toBeTruthy();
    const t = await signIn("mx-" + tid + "@school.test", { sid: "s7", role: "teacher", tid });
    const TL = (await t.repo.load()).records;
    const mine = (e: string) => Object.keys(ofE(L.records.examPlace, e)).filter((k) => L.records.examPlace[k].proctorIds.includes(tid)).sort();
    expect(Object.keys(ofE(TL.examPlace, EID)).sort()).toEqual(mine(EID));
    expect(Object.keys(ofE(TL.examPlace, eid2)).sort()).toEqual(mine(eid2));
    expect(mine(EID).length).toBeGreaterThan(0);
    expect(mine(eid2).length).toBeGreaterThan(0);
    expect(Object.keys(TL.examPrivate)).toEqual([]);
    expect(Object.keys(TL.exam).sort()).toEqual([EID, eid2].sort());
    await expect(getDoc(doc(t.db, T + "/exam/" + eid2 + "/private/data"))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(getDocs(collection(t.db, T + "/exam/" + eid2 + "/placements"))).rejects.toMatchObject({ code: "permission-denied" });
    // watch()：段考的試場跟著段考增減一起監看
    const W = await new Promise<Loaded>((ok, no) => {
      const off = t.repo.watch(
        (x) => {
          off();
          ok(x);
        },
        (e) => no(e),
      );
    });
    expect(Object.keys(W.records.examPlace).sort()).toEqual([...mine(EID), ...mine(eid2)].sort());

    // 4. 第二份的查考場連結 → 刪掉第二份（連結失效），第一份還在
    const reg = withClassKeys({ link: "0123456789abcdef0123456789abcd77", vcls: {} }, X2);
    await pushViews(db, repo.scope, liveCtx(X2), reg, 0, [], eid2);
    L = await repo.load();
    expect(regOf(L.records.examPrivate[eid2 + "/view"]).link).toBe(reg.link);
    expect(regOf(L.records.examPrivate[EID + "/view"]).link).toBe("");
    const a = anon();
    expect((await readView(a, reg.link))?.all).toBe(true);
    expect(await dropViews(db, reg)).toBe(0);
    await applyOps(repo, deleteExamOps(L.records, eid2), L.revs, { chunk: 100 });
    L = await repo.load();
    expect(await readView(a, reg.link)).toBeNull();
    expect(Object.keys(L.records.exam)).toEqual([EID]);
    expect(Object.keys(L.records.examPlace).every((k) => k.startsWith(EID + "/"))).toBe(true);
    expect(firstOf(L)).toBe(before);
    expect(Object.keys((await t.repo.load()).records.examPlace).sort()).toEqual(mine(EID));
  }, 240000);
});
