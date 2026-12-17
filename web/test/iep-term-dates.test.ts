/* 2026-12 板橋：開始新學期的 IEP 提醒、目前課表重設；建立調查的學期起訖與回覆期限；導師名單的全形空白 */
import { describe, expect, it, vi } from "vitest";
import { dateChecks, newDraft } from "../components/iep/Create";
import { parseHeads } from "../lib/nx/iepHead";
import { iepLeft, iepNowUsed, NEW_TERM_DEFAULT, planNewTerm } from "../lib/nx/term";
import { demoRecords, toCoreD } from "../lib/repo";
import type { RcData } from "../lib/types";

// vitest 沒有 @/ 別名：Create.tsx 的相依改用相對路徑的真模組（畫面用的換成空的）
vi.mock("@/lib/core", async () => await import("../lib/core"));
vi.mock("@/lib/iep", async () => await import("../lib/iep"));
vi.mock("@/components/Toast", () => ({ toast: () => undefined }));
vi.mock("@/components/ui", () => ({}));
vi.mock("../components/iep/useIep", () => ({}));
vi.mock("../components/iep/ExtraSlots", () => ({ ExtraSlots: () => null }));

const withDates = (D: RcData, dates: string) => ({ ...D, settings: { ...(D.settings || {}), dates } }) as RcData;
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9);

describe("開始新學期：IEP", () => {
  it("還沒結束的調查：沒排時間或排在今天以後的才算；填空堂邀請也數", () => {
    const D = toCoreD(demoRecords()) as RcData & { iep: { rounds: { id: string; name: string; meets: { at?: string }[]; pub?: string[] }[] } };
    D.iep = {
      ...D.iep,
      rounds: [
        { id: "a", name: "期初", meets: [{ at: "2027-02-25|p1" }, { at: "" }], pub: ["t:x"] },
        { id: "b", name: "期末", meets: [{ at: "2026-12-01|p1" }] },
        { id: "c", name: "空的", meets: [] },
      ],
    };
    const L = iepLeft(D, { iepInvite: { a_t1: { roundId: "a" }, b_t1: { roundId: "b" } } as never }, "2026-12-17");
    expect(L).toEqual({ n: 1, open: 1, later: 1, pub: 1, invites: 1, names: ["期初"] });
  });
  it("目前課表改回排課系統、清掉上學期登錄的", () => {
    const R = demoRecords();
    R.term = { ...R.term!, settings: { ...((R.term!.settings as object) || {}), iepSrc: "now", iepNow: { t1: { "0-p1": "國" } }, iepNowAt: "2026-09-01" } } as never;
    expect(iepNowUsed(toCoreD(R))).toBe(true);
    const plan = planNewTerm(R, NEW_TERM_DEFAULT);
    const st = plan.D.settings as Record<string, unknown>;
    expect(st.iepSrc).toBeUndefined();
    expect(st.iepNow).toBeUndefined();
    expect(st.iepNowAt).toBeUndefined();
    expect(iepNowUsed(plan.D)).toBe(false);
  });
});

describe("建立調查：學期起訖與回覆期限", () => {
  const D0 = toCoreD(demoRecords());
  it("期末：結束日不超過學期最後一天", () => {
    const D = withDates(D0, "115.09.02-116.01.20");
    const N = newDraft(D, at(2027, 1, 8));
    expect(N.due).toBe("2027-01-13");
    expect(N.d1).toBe("2027-01-14");
    expect(N.d2).toBe("2027-01-20");
    // 學期外（寒假裡開下學期的調查）照舊兩週
    expect(newDraft(D, at(2027, 1, 25)).d2).toBe("2027-02-14");
    // 沒填學期起訖照舊
    expect(newDraft(withDates(D0, ""), at(2027, 1, 8)).d2).toBe("2027-01-27");
  });
  it("日期超過學期：黃字＋只問到最後一天", () => {
    const D = withDates(D0, "115.09.02-116.01.20");
    const c = dateChecks(D, { d1: "2027-01-14", d2: "2027-01-27", due: "2027-01-13", pick: [] }, at(2027, 1, 8));
    expect(c.bad).toBe("");
    expect(c.cut).toBe("2027-01-20");
    expect(c.warn[0]).toContain("1/21 起是寒假（學期到 1/20）");
    expect(dateChecks(D, { d1: "2027-01-14", d2: "2027-01-20", due: "2027-01-13", pick: [] }, at(2027, 1, 8)).warn).toEqual([]);
  });
  it("回覆期限：過去的擋下；晚於第一個開會日提醒", () => {
    const D = withDates(D0, "");
    expect(dateChecks(D, { d1: "2027-01-14", d2: "2027-01-20", due: "2027-01-07", pick: [] }, at(2027, 1, 8)).bad).toContain("已經過了");
    expect(dateChecks(D, { d1: "2027-01-14", d2: "2027-01-20", due: "2027-01-08", pick: [] }, at(2027, 1, 8)).bad).toBe("");
    const w = dateChecks(D, { d1: "2027-01-14", d2: "2027-01-20", due: "2027-01-15", pick: [] }, at(2027, 1, 8)).warn;
    expect(w.length).toBe(1);
    expect(w[0]).toContain("回覆期限（1/15）");
    // 有勾時段：以勾的第一天為準
    expect(dateChecks(D, { d1: "2027-01-14", d2: "2027-01-20", due: "2027-01-15", pick: ["2027-01-18|p1"] }, at(2027, 1, 8)).warn).toEqual([]);
  });
});

describe("導師名單：姓名裡的空白", () => {
  it("全形、半形空白對齊的姓名接回去；兩個完整姓名不接", () => {
    const P = parseHeads(["701\t王　明", "702 陳 小華", "703\t歐陽　明老師", "704 王明 李四", "705\t林大同\t0912345678"].join("\n"));
    expect(P.heads).toEqual({ "701": "王明", "702": "陳小華", "703": "歐陽明", "704": "王明", "705": "林大同" });
    expect(P.bad).toEqual([]);
  });
});
