/* 2026-12 板橋 印出來的東西修正：午休的順序與寫法、家長的聯絡電話、提醒訊息、LINE 開會通知、通知印不到的場次、QR 畫不出來 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { matchHtml, matchRows } from "../lib/nx/iepMatch";
import { hasParents, lineText, meetLineText, noticesHtml, parentLineText, parentSlipsHtml, printGaps, qrSlipsHtml, slipC, teacherLineText } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

const url = (pk: string) => "https://x.test/iep.html?k=" + pk.replace(/\W/g, "").padEnd(24, "a");
function setup() {
  const D = CORE.defaultData() as RcData;
  const R = IEP.newRoundAs(D, "r2", { name: "期末", stu: ["s2", "s5", "s8"] }) as Round;
  R.kind = "轉銜會議";
  R.due = "2026-12-24";
  IEP.setRange(D, R, "2026-12-21", "2026-12-22", ["1", "2", "12:30-13:00"]);
  IEP.addOther(D, R, R.meets[0], "陳媽媽", "家長", 1);
  R.par = 1;
  IEP.ensure(D).cfg.phone = "02-1234-5678 轉 751";
  return { D, R };
}

describe("時段的順序：先日期、再開始時間", () => {
  it("cmpKey：午休排在第 2 節後面，不是第 1、2 節中間", () => {
    const { D, R } = setup();
    const ks = IEP.keysOf(R).filter((k) => k.startsWith("2026-12-21"));
    const s = ks.slice().sort((a, b) => IEP.cmpKey(D, a, b));
    expect(s.map((k) => IEP.splitKey(k)[1])).toEqual(["1", "2", "12:30-13:00"]);
    expect(ks.slice().sort()[1]).toBe("2026-12-21|12:30-13:00"); // 直接比字串就會排錯
  });
  it("安排總表、小通知單：12:30 那場排在 09:15 那場後面", () => {
    const { D, R } = setup();
    R.meets[0].at = "2026-12-21|12:30-13:00";
    R.meets[1].at = "2026-12-21|2";
    const sum = noticesHtml(D, R, { nm: "sum", per: 4, priv: "cls", all: true, host: "特教組" });
    const stu = (i: number) => IEP.stuLabel(IEP.stuOf(D, R.meets[i].s));
    expect(sum.indexOf(stu(1))).toBeLessThan(sum.indexOf(stu(0)));
    const items = IEP.slipItems(D, R, { all: true });
    expect(items[0].m.id).toBe(R.meets[1].id);
    const cut = noticesHtml(D, R, { nm: "cut", per: 4, priv: "cls", all: true, host: "特教組" });
    expect(cut).toContain("午休 12:30–13:00");
  });
  it("共同空堂表：午休印成「午休 12:30–13:00」，不是只有日期；已排定的打 ★", () => {
    const { D, R } = setup();
    R.meets[0].at = "2026-12-22|1";
    const rows = matchRows(D, R, {});
    expect(rows[0].fixed).toBe(true);
    expect(rows[0].ok).toEqual(rows[0].ok.slice().sort((a, b) => IEP.cmpKey(D, a, b)));
    const h = matchHtml(D, R, rows, { host: "特教組", max: 20 });
    expect(h).toContain("午休 12:30–13:00");
    expect(h).toContain("★ " + rows[0].atLabel);
    expect(h).toContain("必要出席的人都可以");
  });
});

describe("家長：聯絡電話、提醒", () => {
  it("家長通知單、LINE 訊息有會議設定的電話", () => {
    const { D, R } = setup();
    const ppl = IEP.webPeople(D, R);
    const p = ppl.find((o) => o.name === "陳媽媽")!;
    expect(parentLineText(D, R, p, url(p.k), { priv: "cls", host: "特教組" })).toContain("（02-1234-5678 轉 751）");
    expect(parentSlipsHtml(D, R, ppl, url, { priv: "cls", host: "特教組" })).toContain("02-1234-5678 轉 751");
  });
  it("提醒：第一行有【提醒】、寫會議種類；家長寫「時段」、老師寫「節次」；網址單獨一行", () => {
    const { D, R } = setup();
    const ppl = IEP.webPeople(D, R);
    const p = ppl.find((o) => o.name === "陳媽媽")!;
    const t = ppl.find((o) => o.teacher)!;
    const pt = lineText(D, R, p, url(p.k), { priv: "cls", host: "", remind: true });
    expect(pt.startsWith("【提醒】")).toBe(true);
    expect(pt).toContain("轉銜會議");
    expect(pt).toContain("時段");
    expect(pt.split("\n")).toContain(url(p.k));
    const tt = lineText(D, R, t, url(t.k), { priv: "cls", host: "", remind: true });
    expect(tt).toBe(teacherLineText(D, R, t, url(t.k), { priv: "cls", host: "", remind: true }));
    expect(tt).toContain("節次");
    // 舊的 remindText 也一樣
    const old = IEP.remindText(D, R, p, url(p.k));
    expect(old).toContain("轉銜會議");
    expect(old).not.toContain("IEP 會議");
    expect(old).toContain("方便的時段");
    expect(old).toContain("02-1234-5678");
    expect(old.split("\n")).toContain(url(p.k));
  });
});

describe("QR 小單", () => {
  it("家長不印（家長有自己的家長通知單）；教怎麼掃、網址前面有說明", () => {
    const { D, R } = setup();
    const ppl = IEP.webPeople(D, R);
    expect(ppl.some((o) => o.name === "陳媽媽")).toBe(true);
    const h = qrSlipsHtml(D, R, ppl, url, { per: 4, priv: "cls", host: "" });
    expect(h).not.toContain("陳媽媽");
    expect((h.match(/class="slip qs"/g) || []).length).toBe(ppl.filter((o) => o.teacher).length);
    expect(h).toContain("LINE 的「掃描 QR 碼」");
    expect(h).toContain("掃不到時，在瀏覽器輸入：");
  });
});

describe("開會通知", () => {
  it("有家長就預設也印給家長", () => {
    const { R } = setup();
    expect(hasParents(R)).toBe(true);
    R.par = 0;
    expect(hasParents(R)).toBe(true);
    R.meets.forEach((m) => (m.p = m.p.filter((y) => !y[1].includes("家長"))));
    expect(hasParents(R)).toBe(false);
  });
  it("印不到的：還沒排時間、沒有地點", () => {
    const { D, R } = setup();
    R.meets[0].at = "2026-12-21|1";
    R.meets[0].room = "會議室";
    R.meets[1].at = "2026-12-21|2";
    const g = printGaps(D, R, null);
    expect(g.noTime.map((x) => x.id)).toEqual([R.meets[2].id]);
    expect(g.noRoom.map((x) => x.id)).toEqual([R.meets[1].id]);
    expect(printGaps(D, R, new Set([R.meets[0].id]))).toEqual({ noTime: [], noRoom: [] });
  });
  it("LINE 開會通知：日期、時間、地點、個管、電話", () => {
    const { D, R } = setup();
    R.meets[0].at = "2026-12-21|12:30-13:00";
    R.meets[0].room = "會議室";
    const x = IEP.slipItems(D, R, { all: true, privacy: "cls" }).find((y) => y.name === "陳媽媽")!;
    const t = meetLineText(D, x);
    expect(t).toContain(IEP.fmtDate("2026-12-21") + "　午休 12:30–13:00");
    expect(t).toContain("地點：會議室");
    expect(t).toContain("02-1234-5678 轉 751");
    expect(t).toContain("轉銜會議");
  });
  it("回條交回的日期印在小通知單上（不能來要在哪天前說）", () => {
    const { D, R } = setup();
    R.meets[0].at = "2026-12-21|1";
    R.cdue = "2026-12-18";
    const x = IEP.slipItems(D, R, { all: true })[0];
    expect(slipC(D, x)).toContain("請於 <b>" + IEP.fmtDate("2026-12-18") + "</b> 前告知個管老師");
    R.cdue = "";
    expect(slipC(D, IEP.slipItems(D, R, { all: true })[0])).not.toContain("告知個管老師");
  });
});

describe("國定假日：115 學年下學期也扣掉", () => {
  it("清明、兒童節補假、勞動節補假、端午不問", () => {
    const D = CORE.defaultData() as RcData;
    const R = IEP.newRoundAs(D, "", { name: "x", stu: [D.students[0].id] }) as Round;
    IEP.setRange(D, R, "2027-04-05", "2027-06-11", ["1"]);
    const ds = new Set(IEP.keysOf(R).map((k) => IEP.splitKey(k)[0]));
    ["2027-04-05", "2027-04-06", "2027-04-30", "2027-06-09"].forEach((d) => expect(ds.has(d)).toBe(false));
    expect(ds.has("2027-04-07")).toBe(true);
    expect(IEP.HOL_END >= "2027-07-31").toBe(true);
  });
});
