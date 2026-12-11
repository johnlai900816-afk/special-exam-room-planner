/* IEP 排時段用的「目前課表」：Excel 貼上、存進學期設定（分拆再合回來不會掉）、iep.js 的忙碌時段照設定 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { parseGrid, tsv } from "../lib/nx/iepNow";
import { splitD, toCoreD } from "../lib/repo/toCoreD";
import type { RcData } from "../lib/types";

describe("從 Excel 貼上課表", () => {
  const D = CORE.defaultData() as RcData;
  const P = D.periods;
  const reg = P.filter((p) => !p.extra);
  it("有星期表頭、第一欄節次；空堂、空白不算；引號裡的換行併成一格", () => {
    const text = ["\t一\t二\t三\t四\t五", reg[0].name + '\t"7A\n國文"\t\t空堂\t8B數學\t', reg[1].name + "\t\t9C英文\t\t\t-"].join("\n");
    expect(tsv(text)[1][1]).toBe("7A\n國文");
    const g = parseGrid(text, P);
    expect(g.cells).toEqual({ ["0-" + reg[0].id]: "7A 國文", ["3-" + reg[0].id]: "8B數學", ["1-" + reg[1].id]: "9C英文" });
    expect(g.bad).toEqual([]);
  });
  it("沒有表頭、沒有節次欄：一列一節照順序", () => {
    const g = parseGrid(["國文\t\t\t\t", "\t數學\t\t\t"].join("\n"), P);
    expect(g.cells).toEqual({ ["0-" + reg[0].id]: "國文", ["1-" + reg[1].id]: "數學" });
  });
  it("節次寫數字或第N節都認得", () => {
    const g = parseGrid(["3\t\t\t\t\t有課", "第4節\t有課\t\t\t\t"].join("\n"), P);
    expect(Object.keys(g.cells).sort()).toEqual(["0-" + reg[3].id, "4-" + reg[2].id].sort());
  });
});

describe("IEP 用目前課表排時段", () => {
  function setup(src: "" | "now" | "both") {
    const D = CORE.defaultData() as RcData;
    const R = IEP.newRoundAs(D, "r2", { name: "期末調查", stu: ["s2"] }) as Round;
    IEP.setRange(D, R, "2026-12-14", "2026-12-18", D.periods.filter((p) => !p.extra).map((p) => p.id));
    const t = D.teachers.find((x) => x.id === "r2")!;
    const p1 = D.periods.filter((p) => !p.extra)[0].id;
    (D.settings as Record<string, unknown>).iepNow = { [t.id]: { ["2-" + p1]: "9A國文" } };
    if (src) (D.settings as Record<string, unknown>).iepSrc = src;
    const M = CORE.compile(D);
    const S = CORE.toState(M, D);
    return { D, R, ctx: { M, slot: S.slot, room: null }, key: "2026-12-16|" + p1, p1 };
  }
  it("選「用目前課表」：個管那一節標成目前課表（課名）", () => {
    const { D, R, ctx } = setup("now");
    const b = IEP.busyOf(D, R, ctx) as Record<string, Record<string, string>>;
    const why = Object.values(b["t:r2"] || {});
    expect(why).toContain("目前課表（9A國文）");
    // 只用目前課表：排課系統的資源班課不算
    expect(why.some((w) => /^資源班上課/.test(w))).toBe(false);
  });
  it("沒選（預設）時和以前一樣，目前課表不算", () => {
    const { D, R, ctx } = setup("");
    const b = IEP.busyOf(D, R, ctx) as Record<string, Record<string, string>>;
    expect(Object.values(b["t:r2"] || {}).some((w) => /目前課表/.test(w))).toBe(false);
  });
  it("存進雲端再讀回來，設定不會掉", () => {
    const { D } = setup("now");
    const back = toCoreD(splitD(JSON.parse(JSON.stringify(D))));
    expect((back.settings as Record<string, unknown>).iepSrc).toBe("now");
    expect((back.settings as Record<string, unknown>).iepNow).toEqual((D.settings as Record<string, unknown>).iepNow);
  });
});
