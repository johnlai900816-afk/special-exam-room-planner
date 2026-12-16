/* 紙本登錄（2026-12 板橋）：「其餘都可」之後這個人要算「填好」，查到有課的節次記成不行 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import type { RcData } from "../lib/types";

describe("其餘都可", () => {
  it("有課的節次記成不行、其他記成可以；這個人算填好（紙本）", () => {
    const D = CORE.defaultData() as RcData;
    const s = D.students[0];
    s.caseMgr = D.teachers[0].id;
    const R = IEP.newRoundAs(D, "", { name: "期末", stu: [s.id] }) as Round;
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["4", "5"]);
    const keys = IEP.keysOf(R);
    const o = IEP.progress(D, R).people[0];
    const busy = { [o.k]: { [keys[0]]: "上課" } };
    IEP.record(R, o.k, keys[1], "n");
    IEP.fillRest(R, o.k, "y", null, busy, "n");
    expect(R.ans[o.k][keys[0]]).toBe("n");
    expect(R.ans[o.k][keys[1]]).toBe("n");
    expect(R.ans[o.k][keys[2]]).toBe("y");
    expect(IEP.progress(D, R).people.find((p) => p.k === o.k)!.done).toBe("paper");
    // 舊的用法（沒給 busyV）：有課的跳過
    const R2 = IEP.newRoundAs(D, "", { name: "期末", stu: [s.id] }) as Round;
    IEP.setRange(D, R2, "2026-12-16", "2026-12-18", ["4", "5"]);
    IEP.fillRest(R2, o.k, "y", null, { [o.k]: { [IEP.keysOf(R2)[0]]: "上課" } });
    expect(R2.ans[o.k]?.[IEP.keysOf(R2)[0]]).toBeUndefined();
  });
});
