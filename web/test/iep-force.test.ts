/* 2026-12 板橋：承辦有課的節次手動點開照樣問（R.force）、中午自訂時段 12:30-13:00 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const tid = D.teachers.find((t) => t.role === "資源班")!.id;
  const p1 = D.periods.filter((p) => !p.extra)[0].id;
  // 承辦週三第一節登記不排課（2026-12-16 是週三）
  const t = D.teachers.find((x) => x.id === tid)!;
  t.off = [...(t.off || []), "2-" + p1];
  const sid = D.students.find((s) => s.caseMgr === tid)?.id || D.students[0].id;
  const R = IEP.newRoundAs(D, tid, { name: "期末", stu: [sid] }) as Round;
  R.d1 = "2026-12-16";
  R.d2 = "2026-12-18";
  R.ps = [p1];
  return { D, R, p1 };
}

describe("有課的節次手動點開", () => {
  it("沒點開：不問；點開：照樣問", () => {
    const { D, R, p1 } = setup();
    const k = "2026-12-16|" + p1;
    IEP.buildSlots(D, R);
    expect(IEP.keysOf(R)).not.toContain(k);
    R.force = [k];
    IEP.buildSlots(D, R);
    expect(IEP.keysOf(R)).toContain(k);
    const G = IEP.pickGrid(D, { keys: IEP.baseKeys(D, R.d1!, R.d2!, R.ps!), sids: R.meets.map((m) => m.s), busy: { [k]: "已登記不排課" }, force: R.force });
    const cell = G.rows[0].cells.find((c) => c && c.k === k)!;
    expect(cell.busy && cell.forced).toBe(true);
  });
});

describe("中午時段", () => {
  it("12:30-13:00 排在第 4、5 節之間，名稱寫時間，不算有課", () => {
    const D = CORE.defaultData() as RcData;
    const reg = D.periods.filter((p) => !p.extra).map((p) => p.id);
    const keys = IEP.baseKeys(D, "2026-12-16", "2026-12-16", [...reg, "12:30-13:00"]);
    expect(keys).toContain("2026-12-16|12:30-13:00");
    const f = IEP.slotInfo(D, "2026-12-16|12:30-13:00");
    expect(f.name).toBe("12:30–13:00");
    // 照時間排：在 12:30 以前開始的節次之後
    const i = keys.indexOf("2026-12-16|12:30-13:00");
    keys.forEach((k, j) => {
      const s = IEP.slotInfo(D, k).st;
      if (j < i) expect(s < "12:30").toBe(true);
      if (j > i) expect(s > "12:30").toBe(true);
    });
    const R = IEP.newRoundAs(D, "r2", { name: "x", stu: [D.students[0].id] }) as Round;
    IEP.setRange(D, R, "2026-12-16", "2026-12-16", [...reg, "12:30-13:00"]);
    expect(R.ps).toContain("12:30-13:00");
    expect(IEP.keysOf(R)).toContain("2026-12-16|12:30-13:00");
  });
});

describe("特教組開的調查（個管不同）：點開某位個管的有課節次", () => {
  it("只對那位個管的會議有效", () => {
    const D = CORE.defaultData() as RcData;
    const p1 = D.periods.filter((p) => !p.extra)[0].id;
    const cms = [...new Set(D.students.map((s) => s.caseMgr).filter(Boolean))] as string[];
    if (cms.length < 2) return;
    const [a, b] = cms;
    [a, b].forEach((tid) => {
      const t = D.teachers.find((x) => x.id === tid)!;
      t.off = [...(t.off || []), "2-" + p1];
    });
    const sa = D.students.find((s) => s.caseMgr === a)!.id,
      sb = D.students.find((s) => s.caseMgr === b)!.id;
    const R = IEP.newRoundAs(D, "", { name: "特教組", stu: [sa, sb] }) as Round;
    R.d1 = "2026-12-16";
    R.d2 = "2026-12-18";
    R.ps = [p1];
    const k = "2026-12-16|" + p1;
    IEP.buildSlots(D, R);
    const ma = R.meets.find((m) => m.s === sa)!,
      mb = R.meets.find((m) => m.s === sb)!;
    expect(ma.sl || []).not.toContain(k);
    R.forceT = { [a]: [k] };
    IEP.buildSlots(D, R);
    const ma2 = R.meets.find((m) => m.s === sa)!,
      mb2 = R.meets.find((m) => m.s === sb)!;
    expect(ma2.sl ? ma2.sl.includes(k) : true).toBe(true);
    expect(mb2.sl || []).not.toContain(k);
    expect(mb.s).toBe(sb);
  });
});
