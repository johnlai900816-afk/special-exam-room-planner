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
    // 每場排在不同的節，但還有必要的人沒回（期限還沒過）→ 先等，也可以先印
    R.meets.forEach((m, i) => (m.at = IEP.keysOf(R)[i]));
    expect(IEP.conflicts(D, R)).toEqual([]);
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tone: "wait", tab: "pub", alt: { tab: "note" } });
    // 期限過了 → 都好了，去印通知
    expect(nextStep(D, R, { online: true, now: new Date(2026, 11, 16).getTime() })).toMatchObject({ tone: "done", tab: "note" });
    // 大家都回了 → 都好了
    IEP.progress(D, R).people.forEach((o) => IEP.fillRest(R, o.k, "y", null));
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tone: "done", tab: "note" });
  });
  it("大家都填好了 → 排時間", () => {
    const { D, R } = setup();
    R.pub = ["h"];
    IEP.progress(D, R).people.forEach((o) => IEP.fillRest(R, o.k, "y", null));
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tab: "plan", btn: "去排時間" });
  });
  it("排好的時間有必要出席的人說不行 → 去改時間（不是「都排好了」）", () => {
    const { D, R } = setup();
    R.pub = ["h"];
    IEP.progress(D, R).people.forEach((o) => IEP.fillRest(R, o.k, "y", null));
    const ks = IEP.keysOf(R);
    R.meets.forEach((m, i) => (m.at = ks[i]));
    const m = R.meets[0];
    const req = m.p.find((x) => x[2])!;
    IEP.record(R, req[0], m.at!, "n");
    const busy = IEP.busyOf(D, R);
    expect(nextStep(D, R, { online: true, now: NOW, busy })).toMatchObject({ tone: "todo", tab: "plan", btn: "去改時間" });
    // 沒給 busy（舊的呼叫）照舊
    expect(nextStep(D, R, { online: true, now: NOW }).tone).toBe("done");
  });
  it("老師自己開的調查、自己還沒填 → 先叫他填自己的", () => {
    const { D, R } = setup();
    R.pub = ["h"];
    const tid = D.teachers[0].id;
    const me = IEP.progress(D, R).people.find((p) => p.k === "t:" + tid);
    expect(me).toBeTruthy();
    expect(nextStep(D, R, { online: true, now: NOW, tid })).toMatchObject({ tab: "ans", btn: "去填我的時間" });
    IEP.fillRest(R, "t:" + tid, "y", null);
    expect(nextStep(D, R, { online: true, now: NOW, tid }).btn).not.toBe("去填我的時間");
    // 別的老師（或管理者）不會看到這句
    expect(nextStep(D, R, { online: true, now: NOW }).btn).not.toBe("去填我的時間");
  });
  it("還沒發布、期限已經過了 → 先改期限", () => {
    const { D, R } = setup();
    expect(nextStep(D, R, { online: true, now: new Date(2026, 11, 16).getTime() })).toMatchObject({ tab: "list", btn: "去改期限" });
    expect(nextStep(D, R, { online: false, now: new Date(2026, 11, 16).getTime() }).btn).toBe("去印紙本");
  });
});
