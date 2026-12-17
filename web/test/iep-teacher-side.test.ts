/* 老師端的填空堂、今天、直接開會（2026-12 板橋）：用連結或紙本填好的算已填、排好時間的不再要求填、
   我開的調查還沒打開也算得出進度、直接開會選到假日要提醒、國定假日的直接開會也通知出席老師、錯誤訊息不給英文。 */
import { describe, expect, it } from "vitest";
import { failText } from "../components/Toast";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import type { IepInviteDoc } from "../lib/model";
import { dayIssue, invAllSet, inviteDocs, owedInvites, readyRounds, roundStats, upcomingMeets } from "../lib/nx/iepSync";
import type { RcData } from "../lib/types";

const TODAY = "2026-12-10";
const inv = (o: Partial<IepInviteDoc> = {}): IepInviteDoc =>
  ({ roundId: "r", teacherId: "t1", readers: [], keys: ["2026-12-16|1", "2026-12-16|2"], ps: [], busy: {}, stu: [{ c: "701-01", r: "導師", q: 1, cm: "" }], meets: [], ...o }) as IepInviteDoc;

function survey() {
  const D = CORE.defaultData() as RcData;
  const R = IEP.newRoundAs(D, "r1", { name: "期末", stu: ["s1"] }) as Round;
  R.due = "2026-12-15";
  R.inv = 1;
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2"]);
  return { D, R };
}

describe("填空堂：什麼時候算還要填", () => {
  it("在別的地方填好（done）、時間都排好了，都不再列在今天", () => {
    expect(owedInvites({ a: inv() }, "t1", TODAY).length).toBe(1);
    expect(owedInvites({ a: inv({ done: "paper" }) }, "t1", TODAY).length).toBe(0);
    const set = inv({ meets: [{ id: "m", at: "2026-12-16|1", label: "12/16", time: "", room: "", stu: "701-01", req: 1 }] });
    expect(invAllSet(set)).toBe(true);
    expect(owedInvites({ a: set }, "t1", TODAY).length).toBe(0);
  });
});

describe("發起人寫的邀請", () => {
  it("承辦幫他登錄紙本：done＝paper；在填空堂填的不標", () => {
    const { D, R } = survey();
    const o = IEP.consolidate(D, R, { all: true }).find((p) => p.k === "t:r1")!;
    expect(inviteDocs(D, R, ["r1"])[R.id + "_r1"].done).toBeUndefined();
    o.keys.forEach((k) => IEP.record(R, "t:r1", k, "y"));
    expect(inviteDocs(D, R, ["r1"])[R.id + "_r1"].done).toBe("paper");
    IEP.applyWeb(R, o, { free: o.keys, note: "", at: 5, seen: o.keys, via: "inv" });
    expect(inviteDocs(D, R, ["r1"])[R.id + "_r1"].done).toBeUndefined();
    // 用連結填的（舊版發布、伺服器沒抄到填空堂）：done＝link
    R.web!["t:r1"] = { at: 6, note: "" };
    expect(inviteDocs(D, R, ["r1"])[R.id + "_r1"].done).toBe("link");
  });
  it("直接開會排在國定假日：照樣通知出席老師（場次的時間，不看 keys）", () => {
    const D = CORE.defaultData() as RcData;
    const R = IEP.quickMeet(D, { sid: "s1", date: "2026-12-25", p: "1", room: "會議室", kind: "IEP 期末會議", host: "r1" })!;
    expect(IEP.keysOf(R)).toEqual([]);
    const v = inviteDocs(D, R, ["r1"])[R.id + "_r1"];
    expect(v.keys).toEqual([]);
    expect(v.meets.map((m) => m.at)).toEqual(["2026-12-25|1"]);
    expect(upcomingMeets(D, { x: v }, "r1", TODAY)[0]).toMatchObject({ rid: R.id, own: true, quick: true });
  });
});

describe("我開的調查：還沒打開也算得出進度", () => {
  it("填空堂的回覆先讀進副本再算（不動原本的調查單）", () => {
    const { D, R } = survey();
    const invites = inviteDocs(D, R, ["r1"]);
    const before = roundStats(D, "r1", invites)[0];
    expect(before.filled).toBe(0);
    const v = invites[R.id + "_r1"];
    invites[R.id + "_r1"] = { ...v, free: v.keys, ansAt: 1000, seen: v.keys };
    const after = roundStats(D, "r1", invites)[0];
    expect(after.filled).toBe(1);
    expect(R.web).toBeUndefined();
    // 只有個管一個人要填時：讀進來就齊了
    if (after.total === 1) expect(readyRounds(D, "r1", invites).map((x) => x.id)).toEqual([R.id]);
  });
});

describe("直接開會的日期", () => {
  it("週末、國定假日、學校放假日、學期外", () => {
    const D = CORE.defaultData() as RcData;
    expect(dayIssue(D, "2026-12-24")).toBe("");
    expect(dayIssue(D, "2026-12-25")).toBe("國定假日");
    expect(dayIssue(D, "2026-12-26")).toBe("星期六");
    D.settings.noClass = ["2026-12-23"];
    expect(dayIssue(D, "2026-12-23")).toBe("學校的放假日");
    D.settings.dates = "2026/8/31～2027/1/20";
    expect(dayIssue(D, "2027-02-15")).toMatch(/^不在這學期/);
    expect(dayIssue(D, "")).toBe("");
  });
});

describe("錯誤訊息", () => {
  it("網路問題講中文；不給英文原文", () => {
    const NET = "網路不穩，沒有送出，請再按一次";
    expect(failText({ code: "unavailable", message: "Failed to get document because the client is offline." })).toBe(NET);
    expect(failText({ code: "functions/deadline-exceeded", message: "deadline-exceeded" })).toBe(NET);
    expect(failText({ code: "permission-denied", message: "Missing or insufficient permissions." })).toBe("沒有權限");
    expect(failText(new Error("這份調查單太大了"))).toBe("沒有存到：這份調查單太大了");
    expect(failText({ code: "invalid-argument", message: "Bad request" })).not.toMatch(/Bad request/);
    expect(failText({ code: "rev-conflict" })).toMatch(/別人更新/);
  });
});
