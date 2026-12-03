/* 一個學期好幾份段考（§9g）：
     1. 這次不用的服務（settings.svcOff）：學生存的服務不動；排列、動線、通知單、老師端的試場都當作沒有；沒有關掉時和原本一模一樣
     2. 跨兩節的考試（節次「第1-2節」，延長的學生提早開始）：通知單兩節都寫同一科、同一個時間與地點
     3. 新增第二份段考（只考九年級、口頭不用、從第一份複製考程與教室）：第一份的文件一份都沒動；兩份各自存、各自刪
     4. 老師端：兩份段考的試場都讀得到；今天的待辦；選現在該看的那一份 */
import { describe, expect, it } from "vitest";
import { adminTodos } from "../lib/nx/admin";
import { applyOps } from "../lib/nx/apply";
import { compile, defaultData, gradeOf, svOff, type ExamD } from "../lib/nx/examCore";
import { currentExam, deleteExamOps, EID, examList, examOps, examTodos, loadExam, newExam, newExamId, rosterPull } from "../lib/nx/examData";
import { build, findRowsAll, itinHtml, normalize, runSolve, svcHtml } from "../lib/nx/examOut";
import { defaultData as nDefault, normalize as nNormalize, noticeHtml, syncNotice } from "../lib/nx/notice";
import { todos } from "../lib/nx/today";
import { createMemoryRepo, demoRecords, memoryStore, toCoreD } from "../lib/repo";

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const ofE = <T,>(o: Record<string, T>, e: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(e + "/")));
const arranged = (D: ExamD) => {
  const X = build(normalize(clone(D), defaultData));
  runSolve(X, "all");
  return X;
};

describe("這次不用的服務（svcOff）", () => {
  it("沒有關掉任何一種（沒有欄位、空陣列、不認得的種類）：排列模型和原本一模一樣", () => {
    const D = defaultData();
    const base = JSON.stringify(compile(clone(D)).parts.map((p: Record<string, unknown>) => ({ ...p, stu: (p.stu as { id: string }).id })));
    for (const off of [[], ["xx"]]) {
      const E = clone(D);
      E.settings.svcOff = off;
      expect(svOff(E)).toEqual([]);
      expect(JSON.stringify(compile(E).parts.map((p: Record<string, unknown>) => ({ ...p, stu: (p.stu as { id: string }).id })))).toBe(base);
    }
  });

  it("關掉口頭：學生存的服務不動；排列沒有口頭、只有口頭的學生不排；動線、服務表、查考場、通知單都沒有口頭", () => {
    const D = defaultData();
    D.settings.svcOff = ["oral"];
    const before = JSON.stringify(D.students);
    const X = arranged(D);
    expect(JSON.stringify(X.D.students)).toBe(before);
    expect(X.M.parts.some((p: { oral: boolean }) => p.oral)).toBe(false);
    // 803 吳小婷只有口頭：不排，也不列在「有服務卻沒排進去」
    expect(X.M.parts.some((p: { stu: { name: string } }) => p.stu.name === "吳小婷")).toBe(false);
    expect(X.M.noPart.some((x: { stu: { name: string } }) => x.stu.name === "吳小婷")).toBe(false);
    // 902 林小美（誦讀全科＋國文作文口頭）還在，只剩誦讀
    const lin = X.M.parts.filter((p: { stu: { name: string } }) => p.stu.name === "林小美");
    expect(lin.length).toBeGreaterThan(0);
    expect(lin.every((p: { read: boolean; oral: boolean }) => p.read && !p.oral)).toBe(true);
    expect(itinHtml(X)).not.toContain("口頭");
    expect(svcHtml(X, new Date(2026, 11, 1))).not.toMatch(/class="gp"><span class="tg2 t-o">/);
    expect(svcHtml(arranged(defaultData()), new Date(2026, 11, 1))).toMatch(/class="gp"><span class="tg2 t-o">/);
    expect(findRowsAll(X).some((r) => /口頭/.test(String(r.svc || "")))).toBe(false);
    // 沒關掉時這些地方都有口頭
    const Y = arranged(defaultData());
    expect(itinHtml(Y)).toContain("口頭");
    // 通知單：吳小婷沒有通知單
    const N = nNormalize(nDefault());
    syncNotice(N, clone(X.D));
    expect(N.students.some((s) => s.name === "吳小婷")).toBe(false);
    const M = nNormalize(nDefault());
    syncNotice(M, clone(Y.D));
    expect(M.students.some((s) => s.name === "吳小婷")).toBe(true);
  });

  it("關掉延長：通知單不寫延長的時間", () => {
    const D = defaultData();
    D.settings.svcOff = ["ext"];
    const X = arranged(D);
    const N = nNormalize(nDefault());
    syncNotice(N, clone(X.D));
    const wang = N.students.find((s) => s.name === "王小明");
    expect(wang).toBeUndefined(); // 王小明只有延長
    const huang = N.students.find((s) => s.name === "黃小傑")!;
    expect(Object.values(huang.a).every((c) => !c.s && !c.e)).toBe(true);
  });
});

describe("跨兩節的考試（複習考：社會【8:20/8:40-9:50】、英文【9:55/10:15-11:45】）", () => {
  function mock(): ExamD {
    const D = defaultData();
    D.title = "115學年度第1學期 9年級第1次複習考";
    D.students = D.students.filter((s) => s.cls.startsWith("9"));
    const T = D.sessions[0];
    D.sessions = [
      { ...T, id: "m1", date: "12/9", dow: "二", period: "第1-2節", subject: "社會", grades: [9], start: "08:40", end: "09:50", extMin: 20, extMode: "before", oralCap: 8, noRead: false, oralSep: false },
      { ...T, id: "m2", date: "12/9", dow: "二", period: "第3～4節", subject: "英文", grades: [9], start: "10:15", end: "11:45", extMin: 20, extMode: "before", oralCap: 8, noRead: false, oralSep: false },
    ];
    D.settings.svcOff = ["oral"];
    return D;
  }
  it("考程編輯的欄位就寫得出來：延長的學生 8:20 開始、其他 8:40、9:50 結束", () => {
    const X = arranged(mock());
    const T = X.M.ses[0];
    expect([T.est, T.st, T.en, T.een]).toEqual([8 * 60 + 20, 8 * 60 + 40, 9 * 60 + 50, 9 * 60 + 50]);
    const rows = findRowsAll(X);
    expect(rows.find((r) => r.name === "王小明" && r.lab === "社會")).toMatchObject({ ext: true, per: "第1-2節" });
  });
  it("通知單：第1、2節都寫社會、8:40～9:50；延長的學生兩節都是 08:20 開始；第3、4節英文", () => {
    const X = arranged(mock());
    const N = nNormalize(nDefault());
    const r = syncNotice(N, clone(X.D));
    expect(r.ok).toBe(true);
    expect(N.days[0].date).toBe("12月9日");
    for (const i of [0, 1]) expect(N.periods[i].d[0]).toMatchObject({ s: "08:40", e: "09:50", subj: "社會" });
    for (const i of [2, 3]) expect(N.periods[i].d[0]).toMatchObject({ s: "10:15", e: "11:45", subj: "英文" });
    const wang = N.students.find((s) => s.name === "王小明")!;
    expect(wang.a["0-0"]).toMatchObject({ s: "08:20", shade: true });
    expect(wang.a["0-1"]).toMatchObject({ s: "08:20", shade: true });
    expect(wang.a["0-0"].loc).toBe(wang.a["0-1"].loc);
    expect(wang.a["0-2"]).toMatchObject({ s: "09:55" });
    expect(wang.a["0-3"]).toMatchObject({ s: "09:55" });
    const h = noticeHtml(N, wang);
    expect(h.split("社會").length - 1).toBe(2);
    expect(h).toContain('<span class="bx sh">08:20</span>');
    // 張小安（電腦、只有國文作文）不考
    expect(N.students.some((s) => s.name === "張小安")).toBe(false);
  });
  it("板橋的寫法「第1.2節」「第3、4節」也算兩節", () => {
    const D = mock();
    D.sessions[0].period = "第1.2節";
    D.sessions[1].period = "第3、4節";
    const N = nNormalize(nDefault());
    syncNotice(N, clone(arranged(D).D));
    for (const i of [0, 1]) expect(N.periods[i].d[0]).toMatchObject({ s: "08:40", e: "09:50", subj: "社會" });
    for (const i of [2, 3]) expect(N.periods[i].d[0]).toMatchObject({ s: "10:15", e: "11:45", subj: "英文" });
  });
  it("節次只寫一節（第1節）時和原本一樣只填那一節", () => {
    const D = mock();
    D.sessions[0].period = "第1節";
    const N = nNormalize(nDefault());
    syncNotice(N, clone(arranged(D).D));
    expect(N.periods[0].d[0]).toMatchObject({ s: "08:40", subj: "社會" });
    expect(N.periods[1].d[0].subj).toBe("自習");
  });
});

/** 範例名冊（記憶體版 Repo，和規則同一套） */
function setup() {
  const store = memoryStore(demoRecords());
  const admin = createMemoryRepo({ sid: "demo", termId: "t", uid: "a", role: "admin" }, store);
  return { store, admin };
}

describe("一個學期好幾份段考", () => {
  it("新增九年級複習考（口頭不用、複製考程與教室）：第一份一份文件都沒動；各自存；刪掉第二份只刪它自己的", async () => {
    const { store, admin } = setup();
    let L = await admin.load();
    const roster = toCoreD(L.records);
    // 第一份：第2次段考，排好、勾一位未到
    const ld = loadExam(L.records, roster);
    ld.E.title = "115學年度第1學期第2次段考";
    ld.E.students.forEach((s, i) => (s.sv = i % 3 === 0 ? { ext: "*" } : i % 3 === 1 ? { oral: "*" } : { small: "*", read: "*" }));
    const X = build(ld.E);
    runSolve(X, "all");
    const k0 = Object.keys(X.D.assign)[0];
    X.D.handIn = { [k0.split("|")[1]]: { [k0.split("|")[0]]: "absent" } };
    await applyOps(admin, examOps(L.records, X.D, null), L.revs);
    L = await admin.load();
    const snap1 = JSON.stringify([L.records.exam[EID], L.records.examPrivate[EID + "/data"], ofE(L.records.examPlace, EID), ofE(L.records.examSeat, EID)]);
    const revs1 = JSON.stringify(Object.entries(L.revs).filter(([k]) => /exam/.test(k)));

    // 第二份
    const first = loadExam(L.records, toCoreD(L.records)).E;
    // 個案頁的 IEP：九年級都有延長與口頭
    const rd = toCoreD(L.records);
    rd.students.forEach((s) => gradeOf(s) === 9 && ((s as unknown as { examSvc: unknown }).examSvc = { ext: "*", oral: "*" }));
    const E2 = newExam(rd, { title: "9年級第1次複習考", from: first, sessions: true, rooms: true, proctors: true, grades: [9], svc: "roster", svcOff: ["oral"] });
    expect(E2.students.every((s) => s.sv.oral === "*")).toBe(true);
    expect(E2.students.length).toBeGreaterThan(0);
    expect(E2.students.every((s) => gradeOf(s) === 9)).toBe(true);
    expect(E2.sessions.length).toBeGreaterThan(0);
    expect(E2.sessions.every((s) => s.grades.join() === "9")).toBe(true);
    expect(E2.rooms).toEqual(first.rooms);
    expect(E2.handIn).toEqual({});
    expect(E2.settings.svcOff).toEqual(["oral"]);
    const eid2 = newExamId(L.records, 1_000_000);
    expect(eid2).not.toBe(EID);
    const ops2 = examOps(L.records, E2, null, eid2);
    expect(ops2.del).toEqual([]);
    expect(ops2.set.every((o) => (o.col === "exam" ? o.id === eid2 : o.id.startsWith(eid2 + "/")))).toBe(true);
    await applyOps(admin, ops2, L.revs);
    L = await admin.load();
    // 第一份完全沒動（內容與 rev）
    expect(JSON.stringify([L.records.exam[EID], L.records.examPrivate[EID + "/data"], ofE(L.records.examPlace, EID), ofE(L.records.examSeat, EID)])).toBe(snap1);
    expect(JSON.stringify(Object.entries(L.revs).filter(([k]) => /exam/.test(k) && !k.includes(eid2)))).toBe(revs1);
    // 第二份：排好了、沒有口頭；試場、學生考場只有九年級
    const l2 = loadExam(L.records, rd, eid2);
    expect(l2.saved).toBe(true);
    expect(l2.changed).toBe(false);
    expect(examOps(L.records, l2.E, l2.N, eid2).set.length).toBe(0);
    const X2 = build(l2.E);
    expect(X2.M.parts.some((p: { oral: boolean }) => p.oral)).toBe(false);
    expect(Object.values(X2.D.assign).some((a) => a.room)).toBe(true);
    const pl2 = Object.entries(L.records.examPlace).filter(([k]) => k.startsWith(eid2 + "/"));
    expect(pl2.length).toBeGreaterThan(0);
    pl2.forEach(([, p]) => p.stu.forEach((s) => expect(s.c[0]).toBe("9")));
    // 再存第一份也不會動到第二份
    const again = loadExam(L.records, toCoreD(L.records));
    again.E.notes = { x: "備註" };
    const ops1 = examOps(L.records, again.E, again.N);
    expect(ops1.set.length).toBeGreaterThan(0);
    expect([...ops1.set, ...ops1.del].every((o) => o.id === EID || o.id.startsWith(EID + "/"))).toBe(true);
    // 清單、現在該看的那一份
    const list = examList(L.records, new Date(2026, 11, 3));
    expect(list.map((x) => x.eid).sort()).toEqual([EID, eid2].sort());
    // 待辦：每一份一行（都排好了就沒有）
    expect(examTodos(L.records).map((x) => x.eid).sort()).toEqual([EID, eid2].sort());
    // 刪掉第二份：只刪它的文件
    const del = deleteExamOps(L.records, eid2);
    expect(del.set).toEqual([]);
    expect(del.del.length).toBeGreaterThan(2);
    expect(del.del.every((o) => (o.col === "exam" ? o.id === eid2 : o.id.startsWith(eid2 + "/")))).toBe(true);
    await applyOps(admin, del, L.revs);
    L = await admin.load();
    expect(Object.keys(L.records.exam)).toEqual([EID]);
    expect(Object.keys(L.records.examPlace).every((k) => k.startsWith(EID + "/"))).toBe(true);
    expect(JSON.stringify(L.records.examPrivate[EID + "/data"])).toBe(JSON.stringify(JSON.parse(snap1)[1]));
    void store;
  });

  it("老師：兩份段考的試場都讀得到（只有自己的）；今天的待辦列出今天的監考", async () => {
    const { store, admin } = setup();
    let L = await admin.load();
    const E1 = loadExam(L.records, toCoreD(L.records)).E;
    E1.title = "第2次段考";
    E1.students.forEach((s) => (s.sv = { ext: "*" }));
    const X = build(E1);
    runSolve(X, "all");
    await applyOps(admin, examOps(L.records, X.D, null), L.revs);
    L = await admin.load();
    const E2 = newExam(toCoreD(L.records), { title: "9年級第1次複習考", from: X.D, sessions: true, rooms: true, proctors: true, grades: [9], svc: "none", svcOff: ["oral"] });
    E2.students.forEach((s) => (s.sv = { small: "*" }));
    E2.sessions.forEach((s) => (s.date = "12/3"));
    const X2 = build(E2);
    runSolve(X2, "all");
    await applyOps(admin, examOps(L.records, X2.D, null, "e2"), L.revs);
    const all = (await admin.load()).records;
    const both = Object.values(all.examPlace).flatMap((p) => p.proctorIds);
    const tid = both.find((id) => Object.keys(all.examPlace).some((k) => k.startsWith("e2/") && all.examPlace[k].proctorIds.includes(id)) && Object.keys(all.examPlace).some((k) => k.startsWith(EID + "/") && all.examPlace[k].proctorIds.includes(id)));
    expect(tid).toBeTruthy();
    const T = createMemoryRepo({ sid: "demo", termId: "t", uid: "u" + tid, role: "teacher", tid: tid! }, store);
    const r = (await T.load()).records;
    const eids = new Set(Object.keys(r.examPlace).map((k) => k.split("/")[0]));
    expect([...eids].sort()).toEqual([EID, "e2"].sort());
    Object.values(r.examPlace).forEach((p) => expect(p.proctorIds).toContain(tid));
    expect(Object.keys(r.examPrivate)).toEqual([]);
    // 今天（12/3）有複習考的監考
    const rd = toCoreD(all);
    const board = { M: { L: [], G: [], NP: 1, P: [], D: rd }, S: { slot: new Int16Array(0) }, room: new Int16Array(0) } as never;
    const t = todos({ D: rd, board, tid: tid!, today: "2026-12-03", hm: "08:00", attendance: {}, invites: {}, examPlace: r.examPlace, examTitle: { e2: "9年級第1次複習考" } });
    const ex = t.filter((x) => x.kind === "exam");
    expect(ex.length).toBe(1);
    expect(ex[0].text).toMatch(/^今天監考 \d+ 場（9年級第1次複習考）$/);
    expect(ex[0].href).toBe("/me/exam/");
    void adminTodos;
  });

  it("現在該看的那一份：還沒考完的最先那一份；都考完了就是最後考的", () => {
    const mk = (eid: string, title: string, dates: string[]) => ({ title, sessions: dates.map((d) => ({ date: d, dow: "" })) }) as never;
    const R = { exam: { main: mk("main", "115學年度第1學期第2次段考", ["12/1", "12/2"]), e1: mk("e1", "115學年度 9年級第1次複習考", ["12/9"]), e0: mk("e0", "115學年度第1學期第1次段考", ["10/14", "10/15"]) } };
    const list = examList(R, new Date(2026, 11, 3));
    expect(list.map((x) => x.eid)).toEqual(["e0", "main", "e1"]);
    expect(currentExam(list, new Date(2026, 11, 3))).toBe("e1");
    expect(currentExam(list, new Date(2026, 11, 2))).toBe("main");
    expect(currentExam(list, new Date(2026, 11, 20))).toBe("e1");
    expect(currentExam([], new Date())).toBe(EID);
  });

  it("改年級：其他年級的學生拿掉；服務不從 IEP 帶入", () => {
    const R = toCoreD(demoRecords()) as unknown as { students: { id: string; cls: string; examSvc?: unknown }[] };
    R.students.forEach((s) => (s.examSvc = { ext: "*" }));
    const E = normalize(defaultData(), defaultData);
    E.students = [];
    rosterPull(E, R);
    const n = E.students.length;
    expect(E.students.every((s) => s.sv.ext === "*")).toBe(true);
    E.settings.grades = [9];
    rosterPull(E, R);
    expect(E.students.length).toBe(R.students.filter((s) => s.cls.startsWith("9")).length);
    expect(E.students.length).toBeLessThan(n);
    const F = normalize(defaultData(), defaultData);
    F.students = [];
    F.settings.svcSrc = "none";
    rosterPull(F, R);
    expect(F.students.every((s) => !Object.keys(s.sv).length)).toBe(true);
  });
});
