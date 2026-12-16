/* 調查頁最上面的「下一步」：照狀態帶到對的分頁 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { nextStep } from "../lib/nx/iepNext";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const two = D.students.slice(0, 2);
  two.forEach((s) => (s.caseMgr = D.teachers[0].id));
  const R = IEP.newRoundAs(D, "", { name: "期末", stu: two.map((s) => s.id) }) as Round;
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["4", "5"]);
  R.due = "2026-12-15";
  return { D, R };
}
const NOW = new Date(2026, 11, 10).getTime();

describe("下一步", () => {
  it("沒有期限 → 名單與時段；還沒發布 → 發布（離線 → 印紙本）", () => {
    const { D, R } = setup();
    R.due = "";
    expect(nextStep(D, R, { online: true, now: NOW }).tab).toBe("list");
    R.due = "2026-12-15";
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tab: "pub", btn: "去發布" });
    expect(nextStep(D, R, { online: false, now: NOW }).btn).toBe("去印紙本");
  });
  it("發布了、還有人沒填 → 等；期限過了 → 排時間；都排好 → 印通知", () => {
    const { D, R } = setup();
    R.pub = ["h"];
    const w = nextStep(D, R, { online: true, now: NOW });
    expect(w.tone).toBe("wait");
    expect(w.text).toContain("人沒填");
    expect(nextStep(D, R, { online: true, now: new Date(2026, 11, 16).getTime() })).toMatchObject({ tab: "plan" });
    // 全部排在同一節：同一位老師同時兩場 → 先處理衝突
    R.meets.forEach((m) => (m.at = IEP.keysOf(R)[0]));
    if (R.meets.length > 1 && IEP.conflicts(D, R).length) expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tone: "todo", tab: "plan", btn: "去處理" });
    // 每場排在不同的節 → 都好了，去印通知
    R.meets.forEach((m, i) => (m.at = IEP.keysOf(R)[i]));
    expect(IEP.conflicts(D, R)).toEqual([]);
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tone: "done", tab: "note" });
  });
  it("大家都填好了 → 排時間", () => {
    const { D, R } = setup();
    R.pub = ["h"];
    IEP.progress(D, R).people.forEach((o) => IEP.fillRest(R, o.k, "y", null));
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tab: "plan", btn: "去排時間" });
  });
});
