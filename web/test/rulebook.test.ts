/* 「規則」頁（§9h）：lib/nx/rules.ts、lib/nx/ruleReq.ts
     1. 規則的文字由設定產生（幾種設定組合；每一個可以改的設定改了，都有一條規則的文字跟著變）
     2. AI 的回覆一律嚴格檢查（不認得的 key、超出範圍、型別不對都不收）；送給 AI 的內容沒有學生資料
     3. 影響：用新的設定重新檢查目前的課表／考場
     4. 套用＋復原（記憶體版 Repo）：設定與異動紀錄同一批寫入；復原改回原本的值並標記
     5. 老師的建議不能直接套用（寫不進學期設定、紀錄），只能存成請求 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { applyOps } from "../lib/nx/apply";
import { examOps, loadExam, EID } from "../lib/nx/examData";
import { build, runSolve } from "../lib/nx/examOut";
import { memoryReqStore, reqDoc, resetMemoryReqs } from "../lib/nx/ruleReq";
import {
  applyExam,
  applySched,
  checkAi,
  checkValue,
  examGet,
  examImpact,
  examKeys,
  examRules,
  planRuleChange,
  readLog,
  rulesAiRequest,
  schedGet,
  schedImpact,
  schedKeys,
  schedRules,
  undoChanges,
  type KeyDef,
  type Val,
} from "../lib/nx/rules";
import { createMemoryRepo, demoRecords, memoryStore, toCoreD, type RepoScope } from "../lib/repo";
import type { RcData } from "../lib/types";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const demoD = () => CORE.normalize(toCoreD(demoRecords()));
const texts = (D: RcData) => schedRules(D, { staff: true }).map((r) => r.text);
const textOf = (D: RcData, id: string) => schedRules(D, { staff: true }).find((r) => r.id === id)!.text;
/** 換一個值：是否顛倒；數字換成範圍內另一個；選項換另一個 */
function other(d: KeyDef, v: Val): Val {
  if (d.type === "bool") return !v;
  if (d.type === "enum") return d.opts!.find((o) => o[0] !== v)![0];
  return v === d.max ? d.min! : v === d.min ? d.min! + 1 : d.max!;
}

describe("規則的文字由設定產生", () => {
  it("預設：鎖課、衝堂檢查、上限都照設定寫；系統固定的在後面", () => {
    const D = demoD();
    const R = schedRules(D, { staff: true });
    expect(R.map((r) => r.no)).toEqual(R.map((_, i) => i + 1));
    expect(textOf(D, "lockMode")).toBe("鎖課：抽離課的那一節，原班要上同一科");
    expect(textOf(D, "maxDay")).toBe("同一門課一天最多 1 節（盡量）");
    expect(textOf(D, "sDay")).toBe("學生一天抽離最多 3 節（盡量）");
    expect(textOf(D, "grace")).toBe("上課超過 5 分鐘點名算遲到");
    const firstFixed = R.findIndex((r) => r.fixed);
    expect(R.slice(firstFixed).every((r) => r.fixed)).toBe(true);
    expect(R.filter((r) => r.fixed).map((r) => r.id)).toContain("teacher");
    // 老師、檢視看不到學生個人不排課的數量
    expect(schedRules(D).some((r) => r.id === "stuOff")).toBe(false);
  });

  it("彈性鎖課：國文 5 節要留連堂、英文 3 節；數學不在上限裡＝不鎖；任課老師衝堂不檢查", () => {
    const D = demoD();
    Object.assign(D.settings, { lockMode: "flex", lockCap: { 國文: 5, 英文: 3 }, lockDouble: "國文", sDay: 2, regClash: false, otCap: 4, otCountExtra: true, grace: 10 });
    expect(textOf(D, "lockMode")).toMatch(/^彈性鎖課/);
    expect(textOf(D, "lock:國文")).toBe("國文每週最多鎖 5 節，鎖到只剩 1 節或全鎖時，要留兩節相連（連堂）");
    expect(textOf(D, "lock:英文")).toBe("英文每週最多鎖 3 節，不用留連堂");
    expect(textOf(D, "lock:數學")).toBe("數學不鎖課（各科上限裡沒有數學）");
    expect(textOf(D, "regClash")).toMatch(/彈性鎖課時不檢查/);
    expect(textOf(D, "sDay")).toBe("學生一天抽離最多 2 節（盡量）");
    expect(textOf(D, "otCap")).toBe("每位老師每週超鐘點最多 4 節（老師自己填的更少時照老師的）");
    expect(textOf(D, "otCountExtra")).toBe("外加課算進超鐘點");
    expect(textOf(D, "grace")).toBe("上課超過 10 分鐘點名算遲到");
  });

  it("不是彈性鎖課：任課老師衝堂關掉、教室不檢查；鎖課上限標「彈性鎖課才用」", () => {
    const D = demoD();
    Object.assign(D.settings, { regClash: false, roomCheck: false, lockCap: { 國文: 4 } });
    expect(textOf(D, "regClash")).toBe("不檢查原班任課老師同一節被兩個班鎖住");
    expect(textOf(D, "roomCheck")).toBe("不檢查教室數與指定教室");
    expect(textOf(D, "lock:國文")).toBe("（彈性鎖課才用）國文每週最多鎖 4 節，不用留連堂");
  });

  it("每一個可以改的設定改了，規則的文字都跟著變（文字不會和系統脫節）", () => {
    const covered = new Set<string>();
    const run = (D: RcData) => {
      const before = texts(D);
      schedKeys(D).forEach((d) => {
        const D2 = clone(D);
        applySched(D2, [{ key: d.key, from: schedGet(D, d.key), to: other(d, schedGet(D, d.key)) }]);
        expect(schedGet(D2, d.key)).toBe(other(d, schedGet(D, d.key)));
        if (JSON.stringify(texts(CORE.normalize(D2))) !== JSON.stringify(before)) covered.add(d.key);
      });
    };
    run(demoD());
    const F = demoD();
    Object.assign(F.settings, { lockMode: "flex", lockCap: { 國文: 5, 英文: 3, 數學: 4 } });
    run(F);
    expect(schedKeys(demoD()).map((d) => d.key).filter((k) => !covered.has(k))).toEqual([]);
  });

  it("考場：每一節的口頭上限、自習教室、延長、分年級；關掉的服務；老師看不到段考的設定", () => {
    const E = loadExam(demoRecords(), demoD()).E;
    E.settings.svcOff = ["oral"];
    E.settings.smallMax = 12;
    E.sessions.forEach((s) => (s.oralCap = 3));
    E.sessions[1].waitExam = true;
    const R = examRules(E);
    const t = (id: string) => R.find((r) => r.id === id)!.text;
    expect(t("smallMax")).toBe("有獨立（人數調整）需求的學生，那一間最多 12 人");
    expect(t("svcOff")).toBe("這次段考不排：口頭");
    expect(t("oralCap")).toBe("口頭作答的學生每間最多：3 人");
    expect(t("waitExam")).toBe("自習等候教室開放考試的節次：" + E.sessions[1].date + " " + E.sessions[1].subject);
    expect(R.find((r) => r.id === "oralCap")!.keys!.length).toBe(E.sessions.length);
    expect(R.filter((r) => r.fixed).map((r) => r.id)).toEqual(expect.arrayContaining(["oralWait", "cap", "stuTime"]));
    const T = examRules(E, { settings: false });
    expect(T.find((r) => r.id === "smallMax")!.text).not.toMatch(/12/);
    expect(T.find((r) => r.id === "smallMax")!.keys).toBeUndefined();
    // 每一個可以改的設定改了，文字跟著變
    const before = JSON.stringify(examRules(E).map((r) => r.text));
    examKeys(E).forEach((d) => {
      // 延長 0 分鐘時，提前或延後沒有差別（文字照實寫「不延長」）
      if (d.key.startsWith("extMode@") && !examGet(E, "extMin@" + d.key.slice(8))) return;
      const E2 = clone(E);
      applyExam(E2, [{ key: d.key, from: examGet(E, d.key), to: other(d, examGet(E, d.key)) }]);
      expect(JSON.stringify(examRules(E2).map((r) => r.text)), d.key).not.toBe(before);
    });
  });
});

describe("AI：只收白名單裡、範圍內的變更；送出的內容沒有學生資料", () => {
  const D = demoD();
  const rules = schedRules(D, { staff: true });
  const defs = schedKeys(D);
  const get = (k: string) => schedGet(D, k);
  it("不認得的 key、超出範圍、型別不對、重複的都不收；和現在一樣的略過；第幾條照 key 算", () => {
    const r = checkAi(
      {
        changes: [
          { key: "sDay", from: "3", to: "2", ruleNo: 99 },
          { key: "students", to: "[]", ruleNo: 1 },
          { key: "maxDay", to: "50", ruleNo: 5 },
          { key: "regClash", to: "maybe", ruleNo: 2 },
          { key: "sDay", to: "1", ruleNo: 7 },
          { key: "grace", to: "5", ruleNo: 12 },
          { key: "lockMode", to: "flex", ruleNo: 1 },
          { key: "lockMode", to: "random", ruleNo: 1 },
          { key: "tRun", to: 2.5 },
          { key: "__proto__", to: "1" },
        ],
        notPossible: [{ text: "老師同一節可以上兩組", ruleNo: rules.find((x) => x.id === "teacher")!.no }, { text: "不存在的條", ruleNo: 999 }],
        explain: "好",
      },
      rules,
      defs,
      get,
    );
    expect(r.changes).toEqual([
      { key: "sDay", from: 3, to: 2, ruleNo: rules.find((x) => x.id === "sDay")!.no },
      { key: "lockMode", from: "same", to: "flex", ruleNo: 1 },
    ]);
    expect(r.bad.length).toBe(7);
    expect(r.notPossible).toEqual([
      { text: "老師同一節可以上兩組", ruleNo: rules.find((x) => x.id === "teacher")!.no },
      { text: "不存在的條", ruleNo: 0 },
    ]);
    expect(checkAi(null, rules, defs, get).changes).toEqual([]);
    expect(checkValue(undefined, 1).ok).toBe(false);
  });

  it("送出的內容：規則清單、白名單；學生和老師的名字換成代號，沒有學號、班級名單", () => {
    const s0 = D.students[0],
      t0 = D.teachers[0];
    const req = rulesAiRequest({ tab: "sched", rules, defs, cur: get, text: "請讓" + s0.name + "一天最多抽離 2 節，" + t0.name + "說的", D });
    const all = JSON.stringify(req);
    D.students.forEach((s) => {
      expect(all).not.toContain(s.name);
      expect(all).not.toContain('"' + s.id + '"');
    });
    D.teachers.forEach((t) => expect(all).not.toContain(t.name));
    expect(req.prompt).toContain("1. " + rules[0].text);
    expect(req.prompt).toContain("sDay｜學生一天抽離最多幾節｜整數 1～9｜現在 3");
    expect(req.prompt).toMatch(/S1/);
    expect(req.kind).toBe("rules");
    expect(req.schema).toBeTruthy();
    expect(req.scrubbed).toBeGreaterThan(0);
  });
});

describe("影響：用新的設定重新檢查目前的排法", () => {
  it("排課：教室剩 1 間時關掉教室檢查，教室的衝突消失；打開又回來", () => {
    const D = demoD();
    const M = CORE.compile(D);
    const S = CORE.solve(M, CORE.toState(M, D), { seed: 3, iters: 4000, restarts: 1 } as never);
    D.assign = CORE.fromState(M, S);
    D.rooms = D.rooms.slice(0, 1);
    const off = schedImpact(D, [{ key: "roomCheck", from: true, to: false }]);
    expect(off.removed.length).toBeGreaterThan(0);
    expect(off.removed.every((m) => /教室/.test(m))).toBe(true);
    expect(off.after).toBe(off.before - off.removed.length);
    expect(off.added).toEqual([]);
    const D2 = clone(D);
    D2.settings.roomCheck = false;
    expect(schedImpact(D2, [{ key: "roomCheck", from: false, to: true }]).added.length).toBe(off.removed.length);
    // 沒有影響的設定（遲到分鐘）
    expect(schedImpact(D, [{ key: "grace", from: 5, to: 9 }])).toMatchObject({ added: [], removed: [] });
  });
  it("考場：獨立試場上限改成 1 人，違規變多", () => {
    const L = loadExam(demoRecords(), demoD());
    L.E.students.forEach((s, i) => (s.sv = i % 2 ? { small: "*" } : { ext: "*" }));
    const X = build(L.E);
    runSolve(X, "all");
    const r = examImpact(X.D, [{ key: "smallMax", from: examGet(X.D, "smallMax"), to: 1 }]);
    expect(r.after).toBeGreaterThan(r.before);
    expect(r.added.some((m) => /超過 1/.test(m))).toBe(true);
  });
});

describe("套用、復原、老師的建議", () => {
  const admin: RepoScope = { sid: "s1", termId: "t1", uid: "u-admin", role: "admin" };
  const who = { uid: "u-admin", name: "主任" };
  it("排課：設定和異動紀錄同一批；復原改回原本的值、原本那筆標成已復原", async () => {
    const store = memoryStore(demoRecords());
    const repo = createMemoryRepo(admin, store);
    let L = await repo.load();
    const p = planRuleChange(L.records, { tab: "sched", changes: [{ key: "sDay", from: 3, to: 2, ruleNo: 7 }, { key: "lockCap.國文", from: 0, to: 5 }], via: "AI", who, at: 1000 });
    expect(p.ops.set.map((o) => o.col + "/" + o.id).sort()).toEqual(["staff/ruleLog", "term/"]);
    await applyOps(repo, p.ops, L.revs);
    L = await repo.load();
    const D1 = toCoreD(L.records);
    expect(schedGet(D1, "sDay")).toBe(2);
    expect(D1.settings.lockCap).toEqual({ 國文: 5 });
    const log = readLog(L.records);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ by: "主任", via: "AI", tab: "sched", items: [{ key: "sDay", from: 3, to: 2, ruleNo: 7 }, { key: "lockCap.國文", from: 0, to: 5, fromText: "沒有設上限", toText: "5" }] });

    const u = undoChanges(log[0], (k) => schedGet(D1, k));
    expect(u.drift).toEqual([]);
    const p2 = planRuleChange(L.records, { tab: "sched", changes: u.changes, via: "復原", who, at: 2000, undoOf: log[0].id });
    await applyOps(repo, p2.ops, L.revs);
    L = await repo.load();
    const D2 = toCoreD(L.records);
    expect(schedGet(D2, "sDay")).toBe(3);
    expect(schedGet(D2, "lockCap.國文")).toBe(0);
    const log2 = readLog(L.records);
    expect(log2.map((e) => e.via)).toEqual(["AI", "復原"]);
    expect(log2[0].undone).toBe(log2[1].id);
    expect(log2[1].undoOf).toBe(log2[0].id);
    // 不合格的值不寫
    expect(() => planRuleChange(L.records, { tab: "sched", changes: [{ key: "sDay", from: 3, to: 99 }], via: "手動", who, at: 3000 })).toThrow(/1～9/);
    expect(() => planRuleChange(L.records, { tab: "sched", changes: [{ key: "assign", from: 0, to: 1 }], via: "手動", who, at: 3000 })).toThrow();
  });

  it("考場：只寫那一份段考和紀錄；復原", async () => {
    const store = memoryStore(demoRecords());
    const repo = createMemoryRepo(admin, store);
    let L = await repo.load();
    const ld = loadExam(L.records, toCoreD(L.records));
    const X = build(ld.E);
    runSolve(X, "all");
    await applyOps(repo, examOps(L.records, X.D, null), L.revs);
    L = await repo.load();
    const sid = X.D.sessions[0].id;
    const p = planRuleChange(L.records, { tab: "exam", eid: EID, roster: toCoreD(L.records), changes: [{ key: "oralCap@" + sid, from: 2, to: 5 }, { key: "svcOff.read", from: false, to: true }], via: "手動", who, at: 1000 });
    // 段考的文件（關掉誦讀：試場與學生考場的服務標示也跟著變）＋紀錄；不動學期設定與名冊
    const cols = new Set(p.ops.set.map((o) => o.col));
    expect([...cols].every((c) => ["exam", "examPrivate", "examPlace", "examSeat", "staff"].includes(c))).toBe(true);
    expect(cols.has("staff") && cols.has("examPrivate")).toBe(true);
    expect(p.ops.del.every((o) => o.col === "examSeat" || o.col === "examPlace")).toBe(true);
    await applyOps(repo, p.ops, L.revs);
    L = await repo.load();
    const E1 = loadExam(L.records, toCoreD(L.records)).E;
    expect(examGet(E1, "oralCap@" + sid)).toBe(5);
    expect(E1.settings.svcOff).toEqual(["read"]);
    const e = readLog(L.records)[0];
    expect(e).toMatchObject({ tab: "exam", eid: EID, via: "手動" });
    const u = undoChanges(e, (k) => examGet(E1, k));
    await applyOps(repo, planRuleChange(L.records, { tab: "exam", eid: EID, roster: toCoreD(L.records), changes: u.changes, via: "復原", who, at: 2000, undoOf: e.id }).ops, L.revs);
    L = await repo.load();
    const E2 = loadExam(L.records, toCoreD(L.records)).E;
    expect(examGet(E2, "oralCap@" + sid)).toBe(2);
    expect(E2.settings.svcOff).toBeUndefined();
  });

  it("老師的建議不能直接套用：學期設定、紀錄都寫不進去；只能存成請求，狀態只有管理者能改", async () => {
    resetMemoryReqs();
    const store = memoryStore(demoRecords());
    const L = await createMemoryRepo(admin, store).load();
    const D = toCoreD(L.records);
    const tid = D.teachers.find((t) => t.role === "資源班")!.id;
    const teacher: RepoScope = { sid: "s1", termId: "t1", uid: "u-t", role: "teacher", tid };
    const tRepo = createMemoryRepo(teacher, store);
    const TL = await tRepo.load();
    const p = planRuleChange(TL.records, { tab: "sched", changes: [{ key: "sDay", from: 3, to: 2 }], via: "建議", who: { uid: "u-t", name: "林老師" }, at: 1000 });
    await expect(applyOps(tRepo, p.ops, TL.revs)).rejects.toThrow();
    expect(schedGet(toCoreD((await createMemoryRepo(admin, store).load()).records), "sDay")).toBe(3);

    const tStore = memoryReqStore(teacher);
    const id = await tStore.add({ kind: "sug", tab: "sched", text: "學生一天最多 2 節", changes: JSON.stringify([{ key: "sDay", to: 2 }]) }, { name: "林老師" });
    await expect(tStore.setStatus(id, "done", { name: "林老師" })).rejects.toThrow();
    await expect(memoryReqStore({ sid: "s1", termId: "t1", uid: "u-v", role: "viewer" }).add({ kind: "fix", tab: "sched", text: "x" }, { name: "教務" })).rejects.toThrow();
    // 別的老師看不到；管理者看得到，載入時照樣檢查
    let other: unknown[] = [];
    memoryReqStore({ ...teacher, uid: "u-t2", tid: "zz" }).watch((a) => (other = a))();
    expect(other).toEqual([]);
    let seen: { id: string; changes?: string; status: string; tid?: string }[] = [];
    const aStore = memoryReqStore(admin);
    aStore.watch((a) => (seen = a))();
    expect(seen.map((q) => q.id)).toEqual([id]);
    expect(seen[0].tid).toBe(tid);
    const c = checkAi({ changes: JSON.parse(seen[0].changes!) }, schedRules(D, { staff: true }), schedKeys(D), (k) => schedGet(D, k));
    expect(c.changes).toMatchObject([{ key: "sDay", from: 3, to: 2 }]);
    await aStore.setStatus(id, "done", who);
    aStore.watch((a) => (seen = a))();
    expect(seen[0].status).toBe("done");
  });

  it("請求文件的欄位照規則的上限截短，status 一定是 open", () => {
    const d = reqDoc({ sid: "s", termId: "t", uid: "u", role: "teacher", tid: "r1" }, { name: "x".repeat(99) }, { kind: "fix", tab: "exam", text: "y".repeat(2000), ruleNo: 3, eid: "main" }, 5);
    expect(d).toMatchObject({ kind: "fix", tab: "exam", status: "open", byUid: "u", tid: "r1", ruleNo: 3, eid: "main", at: 5 });
    expect(d.text.length).toBe(1000);
    expect(d.byName.length).toBe(60);
  });
});
