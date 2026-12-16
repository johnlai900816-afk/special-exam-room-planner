/* 發布之後又加了時段（2026-12 板橋）：用舊表單填的人，新時段不能被記成「不行」；要提醒他補填、提醒承辦更新線上表單 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import type { IepInviteDoc } from "../lib/model";
import { invMore, owedInvites } from "../lib/nx/iepSync";
import { formStale, nextStep } from "../lib/nx/iepNext";
import { teacherLineText } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const s = D.students[0];
  s.caseMgr = D.teachers[0].id;
  const R = IEP.newRoundAs(D, "", { name: "期末", stu: [s.id] }) as Round;
  R.due = "2026-12-15";
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2"]);
  const o = IEP.consolidate(D, R, { all: true })[0];
  return { D, R, o };
}

describe("看過的時段才記", () => {
  it("seen：沒看過的時段留空，算要補填", () => {
    const { D, R, o } = setup();
    const old = IEP.keysOf(R);
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    const o2 = IEP.consolidate(D, R, { all: true }).find((p) => p.k === o.k)!;
    const nw = IEP.keysOf(R).filter((k) => !old.includes(k));
    expect(IEP.applyWeb(R, o2, { free: [old[0]], note: "", at: 1000, seen: old })).toBe(true);
    expect(R.ans[o.k][old[0]]).toBe("y");
    expect(R.ans[o.k][old[1]]).toBe("n");
    nw.forEach((k) => expect(R.ans[o.k][k]).toBeUndefined());
    const p = IEP.progress(D, R).people.find((x) => x.k === o.k)!;
    expect(p.done).toBe("");
    expect(p.more).toBe(nw.length);
    expect(IEP.webMore(R, o2)).toBe(nw.length);
    // 補填之後（看到全部）就算填好
    expect(IEP.applyWeb(R, o2, { free: [], note: "", at: 2000, seen: IEP.keysOf(R) })).toBe(true);
    expect(IEP.progress(D, R).people.find((x) => x.k === o.k)!.done).toBe("web");
  });

  it("舊的回覆（沒有 seen）：比回覆晚加的時段（R.kat）跳過；沒記時間的照舊", () => {
    const { D, R, o } = setup();
    R.pub = ["h"];
    const before = IEP.keysOf(R);
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    IEP.stampKeys(R, before, 5000);
    const nw = IEP.keysOf(R).filter((k) => !before.includes(k));
    expect(Object.keys(R.kat || {}).sort()).toEqual([...nw].sort());
    const o2 = IEP.consolidate(D, R, { all: true }).find((p) => p.k === o.k)!;
    IEP.applyWeb(R, o2, { free: [], note: "", at: 4000 });
    before.forEach((k) => expect(R.ans[o.k][k]).toBe("n"));
    nw.forEach((k) => expect(R.ans[o.k][k]).toBeUndefined());
    // 時段之後才加、回覆在那之後送：照舊記「不行」
    const R2 = JSON.parse(JSON.stringify(R)) as Round;
    delete R2.web;
    R2.ans = {};
    IEP.applyWeb(R2, o2, { free: [], note: "", at: 6000 });
    nw.forEach((k) => expect(R2.ans[o.k][k]).toBe("n"));
    // 拿掉的時段：kat 也拿掉
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2"]);
    IEP.stampKeys(R, IEP.keysOf(R).concat(nw), 7000);
    expect(R.kat).toBeUndefined();
  });

  it("還沒發布、沒有填空堂：不記時段時間（調查單不會變大）", () => {
    const { D, R } = setup();
    const before = IEP.keysOf(R);
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    IEP.stampKeys(R, before, 5000);
    expect(R.kat).toBeUndefined();
  });
});

describe("線上表單是不是舊的", () => {
  it("改了時段、期限 → 簽章不一樣；沒改 → 一樣", () => {
    const { D, R } = setup();
    const a = IEP.pubSig(D, R);
    expect(IEP.pubSig(D, R)).toBe(a);
    R.note = "內部備註";
    expect(IEP.pubSig(D, R)).toBe(a);
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    const b = IEP.pubSig(D, R);
    expect(b).not.toBe(a);
    R.due = "2026-12-14";
    expect(IEP.pubSig(D, R)).not.toBe(b);
  });

  it("下一步：發布後改了時段 → 先去更新線上表單", () => {
    const { D, R } = setup();
    R.pub = ["h"];
    R.psig = IEP.pubSig(D, R);
    const NOW = new Date(2026, 11, 10).getTime();
    expect(nextStep(D, R, { online: true, now: NOW }).btn).not.toBe("去更新");
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    expect(nextStep(D, R, { online: true, now: NOW })).toMatchObject({ tone: "todo", tab: "pub", btn: "去更新" });
    // 舊的調查單（沒有簽章）：發布之後沒加時段 → 不提醒；有加 → 提醒
    delete R.psig;
    R.pubAt = 1000;
    expect(nextStep(D, R, { online: true, now: NOW }).btn).not.toBe("去更新");
    R.kat = { [IEP.keysOf(R)[0]]: 2000 };
    expect(formStale(D, R, NOW)).toBe(true);
    // 期限過了：不叫他更新（更新不了），去排時間
    expect(formStale(D, R, new Date(2026, 11, 20).getTime())).toBe(false);
    expect(nextStep(D, R, { online: true, now: new Date(2026, 11, 20).getTime() }).btn).not.toBe("去更新");
  });

  it("LINE 訊息：要補填的人換成補填的說法", () => {
    const { D, R, o } = setup();
    const old = IEP.keysOf(R);
    IEP.applyWeb(R, o, { free: old, note: "", at: 1000, seen: old });
    expect(teacherLineText(D, R, o, "https://x.test/iep.html?k=1", { priv: "cls", host: "" })).not.toMatch(/新增了/);
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    const o2 = IEP.consolidate(D, R, { all: true }).find((p) => p.k === o.k)!;
    const t = teacherLineText(D, R, o2, "https://x.test/iep.html?k=1", { priv: "cls", host: "" });
    expect(t).toMatch(/新增了 3 個時段/);
    expect(t).toContain("https://x.test/iep.html?k=1");
  });
});

describe("填空堂填的：提醒訊息不叫他開連結補填", () => {
  it("via=inv → webMore 0（progress 照樣算要補填）", () => {
    const { D, R, o } = setup();
    const old = IEP.keysOf(R);
    IEP.applyWeb(R, o, { free: old, note: "", at: 1000, seen: old, via: "inv" });
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["1", "2", "3"]);
    const o2 = IEP.consolidate(D, R, { all: true }).find((p) => p.k === o.k)!;
    expect(IEP.webMore(R, o2)).toBe(0);
    expect(IEP.progress(D, R).people.find((p) => p.k === o.k)!.more).toBe(3);
  });
  it("publicDoc 帶 kat（只有這個人的時段、有記時間的）", () => {
    const { D, R, o } = setup();
    expect("kat" in IEP.publicDoc(D, R, o)).toBe(false);
    R.kat = { [o.keys[0]]: 123, "2099-01-01|1": 5 };
    expect(IEP.publicDoc(D, R, o).kat).toEqual({ [o.keys[0]]: 123 });
  });
});

describe("填空堂：填過之後又加了時段", () => {
  it("invMore／owedInvites", () => {
    const base: IepInviteDoc = { roundId: "r", teacherId: "t1", readers: [], keys: ["2026-12-16|1", "2026-12-16|2"], ps: [], busy: {}, stu: [], meets: [] } as unknown as IepInviteDoc;
    expect(invMore(base)).toBe(0);
    expect(owedInvites({ a: base }, "t1", "2026-12-10").length).toBe(1);
    const done = { ...base, ansAt: 1, free: [], seen: [...base.keys] };
    expect(owedInvites({ a: done }, "t1", "2026-12-10").length).toBe(0);
    const grown = { ...done, keys: [...base.keys, "2026-12-16|3"] };
    expect(invMore(grown)).toBe(1);
    expect(owedInvites({ a: grown }, "t1", "2026-12-10").length).toBe(1);
    // 舊的回覆沒有 seen：沒有 kat＝不知道，不吵；有 kat＝比他送出晚加的算新的
    const legacy = { ...grown, seen: undefined };
    expect(owedInvites({ a: legacy }, "t1", "2026-12-10").length).toBe(0);
    const legacyK = { ...legacy, kat: { "2026-12-16|3": 5 } };
    expect(invMore(legacyK)).toBe(1);
    expect(owedInvites({ a: legacyK }, "t1", "2026-12-10").length).toBe(1);
    expect(invMore({ ...legacyK, kat: { "2026-12-16|3": 0.5 } })).toBe(0);
  });
});
