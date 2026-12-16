/* 媒合（依學生）：每個時段誰可以、誰不行；同一時段別場已排用到同一個人也算不行；依個管分組；印出來的媒合表（依學生） */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { axisOf, cellsOf, groupByCm, sumOf, takenOf } from "../lib/nx/iepCal";
import { matchStuHtml } from "../lib/nx/iepMatchTt";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const six = D.students.slice(0, 6);
  six.forEach((s, i) => (s.caseMgr = D.teachers[i < 3 ? 0 : 1].id));
  const R = IEP.newRoundAs(D, "", { name: "期末", stu: six.map((s) => s.id) }) as Round;
  R.kind = IEP.KINDS[1];
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["4", "5", "12:30-13:00"]);
  return { D, R };
}

describe("媒合（依學生）", () => {
  it("欄：節次照時間（午休在 4、5 中間）；列：日期", () => {
    const { D, R } = setup();
    const ax = axisOf(D, R);
    expect(ax.ps.map((p) => p.name)).toEqual(["第4節", "午休", "第5節"]);
    expect(ax.dates).toEqual(["2026-12-16", "2026-12-17", "2026-12-18"]);
  });
  it("必要的人勾不行 → 紅、寫出是誰；都勾可以 → 綠；有人沒回 → 黃", () => {
    const { D, R } = setup();
    const m = R.meets[0];
    const k = IEP.keysOf(R)[0];
    const req = m.p.filter((x) => x[2]);
    expect(req.length).toBeGreaterThan(0);
    expect(cellsOf(D, R, m, {}).get(k)!.cls).toBe("maybe");
    m.p.forEach((x) => IEP.record(R, x[0], k, "y"));
    expect(cellsOf(D, R, m, {}).get(k)!.cls).toBe("ok");
    IEP.record(R, req[0][0], k, "n");
    const c = cellsOf(D, R, m, {}).get(k)!;
    expect(c.cls).toBe("bad");
    expect(c.bad.map((w) => w.k)).toEqual([req[0][0]]);
    expect(sumOf(cellsOf(D, R, m, {})).bad).toBe(1);
  });
  it("同一時段別場已排、用到同一位老師 → 這場在那一格不行（理由寫出來）", () => {
    const { D, R } = setup();
    const k = IEP.keysOf(R)[0];
    const [a, b] = R.meets; // 前三位同一位個管
    a.at = k;
    const shared = b.p.find((x) => x[2] && a.p.some((y) => y[0] === x[0]))!;
    expect(shared).toBeTruthy();
    const c = cellsOf(D, R, b, {}, takenOf(R)).get(k)!;
    expect(c.cls).toBe("bad");
    expect(c.bad.find((w) => w.k === shared[0])!.why).toContain("已排別場");
    expect(cellsOf(D, R, a, {}, takenOf(R)).get(k)!.star).toBe(true);
  });
  it("依個管分組；印出來一位個管一張、一位學生一個表、★ 已排", () => {
    const { D, R } = setup();
    const g = groupByCm(D, R, R.meets);
    expect(g.length).toBe(2);
    expect(g.map((x) => x.meets.length)).toEqual([3, 3]);
    R.meets[0].at = IEP.keysOf(R)[1];
    const h = matchStuHtml(D, R, {}, { host: "特教組" });
    expect((h.match(/class="pg iepA4 mt"/g) || []).length).toBe(2);
    expect((h.match(/class="ms"/g) || []).length).toBe(6);
    expect(h).toContain("★ 排這節");
    expect(h).toContain("午休");
    const one = matchStuHtml(D, R, {}, { host: "", cmK: g[0].cmK });
    expect((one.match(/class="ms"/g) || []).length).toBe(3);
  });
});

describe("格子：每個人 ✅／❌（2026-12 板橋）", () => {
  it("有人不行的格子（印出來）列出每位必要出席的人：○ 可以、╳ 不行、？ 沒填；都可以的只有 ○", () => {
    const { D, R } = setup();
    const m = R.meets[0];
    const [k0, k1] = IEP.keysOf(R);
    const req = m.p.filter((x) => x[2]);
    req.forEach((x) => IEP.record(R, x[0], k0, "y"));
    IEP.record(R, req[0][0], k0, "n");
    req.forEach((x) => IEP.record(R, x[0], k1, "y"));
    const c = cellsOf(D, R, m, {});
    expect(c.get(k0)!.cls).toBe("bad");
    expect(c.get(k1)!.cls).toBe("ok");
    const h = matchStuHtml(D, R, {}, { host: "" });
    expect(h).toContain('class="pp n"');
    expect((h.match(/class="pp y"/g) || []).length).toBeGreaterThanOrEqual(req.length - 1);
    expect(h).toContain("╳");
  });
});
