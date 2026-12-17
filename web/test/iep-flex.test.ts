/* 2026-12-17 板橋：時段順序、補加導師、點「課」、自訂時間的寫法 */
import { describe, expect, it } from "vitest";
import { normTime } from "../lib/nx/iepTime";
import { IEP, type Meet, type Round } from "../lib/iep";
import type { RcData } from "../lib/types";

const D = {
  periods: [
    { id: "p1", name: "第1節", start: "08:10", end: "08:55" },
    { id: "p4", name: "第4節", start: "11:15", end: "12:00" },
    { id: "lun", name: "午休", start: "", end: "" },
    { id: "p5", name: "第5節", start: "13:10", end: "13:55" },
  ],
  settings: {},
} as unknown as RcData;

describe("時段順序", () => {
  it("沒填開始時間的午休排在第 4 節後面，不是第 1 節前面", () => {
    const ks = ["2026-12-21|p5", "2026-12-21|lun", "2026-12-21|p1", "2026-12-21|16:00-16:50", "2026-12-21|p4"];
    expect(ks.sort((a, b) => IEP.cmpKey(D, a, b)).map((k) => k.split("|")[1])).toEqual(["p1", "p4", "lun", "p5", "16:00-16:50"]);
  });
  it("自訂時段的標題：中午叫午休，其他寫時間", () => {
    expect(IEP.slotName(IEP.slotInfo(D, "2026-12-21|12:30-13:00"))).toBe("午休");
    expect(IEP.slotName(IEP.slotInfo(D, "2026-12-21|16:00-16:50"))).toBe("16:00–16:50");
  });
});

describe("出席名單與登錄", () => {
  it("任課老師再用「導師」加一次：身分補上，也變成必要", () => {
    const m = { p: [["t:a", "任課", 0, 0]], no: [] } as unknown as Meet;
    IEP.addPerson(D, {} as Round, m, "t:a", "導師", 1);
    expect(m.p[0][1]).toBe("任課、導師");
    expect(m.p[0][2]).toBe(1);
  });
  it("點查到有課的格子：第一下是「不行」", () => {
    const R = { ans: {} } as unknown as Round;
    expect(IEP.cycle(R, { "t:a": { s: "課" } }, "t:a", "s")).toBe("n");
  });
});

describe("自訂時間的寫法", () => {
  it.each([
    ["15:10-16:00", "15:10-16:00"],
    ["15：10－16：00", "15:10-16:00"],
    [" 15:10 ~ 16:00 ", "15:10-16:00"],
    ["9:05-9:50", "09:05-09:50"],
    ["16:00-15:00", ""],
    ["下午", ""],
  ])("%s → %s", (a, b) => expect(normTime(a)).toBe(b));
});
