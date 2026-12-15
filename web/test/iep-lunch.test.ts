/* IEP 線上頁：自訂時間（午休 12:30-13:00）要出現在公開頁，照時間排在第 4、5 節中間 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import type { RcData } from "../lib/types";

describe("午休時段", () => {
  it("公開頁有午休，排在第 4 節和第 5 節中間", () => {
    const D = CORE.defaultData() as RcData;
    const R = IEP.newRoundAs(D, "", { name: "x", stu: [D.students[0].id] }) as Round;
    IEP.setRange(D, R, "2026-12-16", "2026-12-16", ["4", "5", "12:30-13:00"]);
    const o = IEP.webPeople(D, R)[0];
    const doc = IEP.publicDoc(D, R, o) as { ps: { id: string; n: string; t: string }[]; keys: string[] };
    expect(doc.ps.map((p) => p.id)).toEqual(["4", "12:30-13:00", "5"]);
    expect(doc.ps[1]).toEqual({ id: "12:30-13:00", n: "午休", t: "12:30–13:00" });
    const grid = (IEP as unknown as { webGrid(d: unknown, f: Set<string>): { cells: { n: string }[] }[] }).webGrid(doc, new Set());
    const cells = grid[0].cells.map((c) => c.n);
    expect(cells).toContain("午休");
  });
});
