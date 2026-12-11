/* 2026-12 板橋：國定假日不問、不邀請資源班、共同空堂表（不用等大家填，照課表媒合個管＋導師） */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { matchHtml, matchRows } from "../lib/nx/iepMatch";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  (D as Record<string, unknown>).classHead = { "701": "張老師（國）", "702": "吳老師（國）" };
  return D;
}

describe("國定假日", () => {
  it("12/25、1/1 不會變成候選時段（新建、調整範圍、已建立的都一樣）", () => {
    const D = setup();
    const R = IEP.newRoundAs(D, "r2", { name: "期末", stu: ["s2"] }) as Round;
    IEP.setRange(D, R, "2026-12-21", "2027-01-08", ["5"]);
    const dates = IEP.keysOf(R).map((k) => k.split("|")[0]);
    expect(dates).not.toContain("2026-12-25");
    expect(dates).not.toContain("2027-01-01");
    expect(dates).toContain("2026-12-24");
    // 舊的調查（時段清單裡有放假日）：讀的時候跳過
    R.slots.push(["2027-01-01", "5"]);
    expect(IEP.keysOf(R).some((k) => k.startsWith("2027-01-01"))).toBe(false);
  });
});

describe("不邀請的身分", () => {
  it("勾了資源班：帶入的出席名單沒有資源班老師，個管一定在", () => {
    const D = setup();
    const sid = D.students.find((s) => D.groups.some((g) => g.students.includes(s.id)))!.id;
    const before = IEP.derive(D, sid).map((x) => x[1]);
    expect(before.some((r) => r.includes("資源班"))).toBe(true);
    IEP.ensure(D).cfg.skip = ["資源班", "個管"];
    const after = IEP.derive(D, sid);
    expect(after.some((x) => x[1] === "資源班")).toBe(false);
    if (D.students.find((s) => s.id === sid)!.caseMgr) expect(after.some((x) => x[1].includes("個管"))).toBe(true);
  });
});

describe("共同空堂表", () => {
  it("每位學生列出個管、導師、建議時間與都可以的時段；有課的節次不會出現", () => {
    const D = setup();
    IEP.ensure(D).cfg.skip = ["資源班"];
    const R = IEP.newRoundAs(D, "r2", { name: "期末", stu: ["s2", "s5"] }) as Round;
    IEP.setRange(D, R, "2026-12-21", "2026-12-24", D.periods.filter((p) => !p.extra).map((p) => p.id));
    const M = CORE.compile(D);
    const S = CORE.toState(M, D);
    const busy = IEP.busyOf(D, R, { M, slot: S.slot, room: null }) as Record<string, Record<string, string>>;
    const rows = matchRows(D, R, busy);
    expect(rows.length).toBe(2);
    rows.forEach((r) => {
      expect(r.at).toBeTruthy();
      expect(r.ok).toContain(r.at);
      // 都可以的時段裡沒有任何必要出席的人有課
      const m = R.meets.find((x) => x.id === r.id)!;
      r.ok.forEach((k) => m.p.filter((x) => x[2]).forEach((x) => expect(busy[x[0]]?.[k]).toBeUndefined()));
    });
    // 兩場的建議時間：同一位必要的人不會同時兩場
    const shared = R.meets[0].p.filter((x) => x[2] && R.meets[1].p.some((y) => y[0] === x[0] && y[2]));
    if (shared.length) expect(rows[0].at).not.toBe(rows[1].at);
    const h = matchHtml(D, R, rows, { host: "特教組" });
    expect(h).toContain("共同空堂表");
    expect(h).toContain(rows[0].atLabel);
    // 沒有寫回調查單
    expect(R.meets.every((m) => !m.at)).toBe(true);
  });
});
