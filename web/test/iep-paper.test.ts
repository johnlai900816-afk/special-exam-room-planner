/* IEP 時間調查：有人要紙本、不要 QR */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { paperSet, togglePaper } from "../lib/nx/iepPaper";
import { paperHtml, qrSlipsHtml } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const R = IEP.newRoundAs(D, "r2", { name: "期末調查", stu: ["s2", "s5"] }) as Round;
  R.due = "2026-12-18";
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["5", "6"]);
  IEP.addOther(D, R, R.meets[0], "陳媽媽", "家長", 1);
  return { D, R };
}

describe("紙本或 QR", () => {
  it("切換紙本；沒人選時是空的（照舊全部印）", () => {
    const { D, R } = setup();
    expect(paperSet(D, R).size).toBe(0);
    const t = IEP.webPeople(D, R)[0];
    togglePaper(R, t.k);
    expect([...paperSet(D, R)]).toContain(t.k);
    togglePaper(R, t.k);
    expect(R.paper).toBeUndefined();
  });
  it("有人選紙本時，沒有線上連結的家長也算紙本", () => {
    const { D, R } = setup();
    const t = IEP.webPeople(D, R)[0];
    togglePaper(R, t.k);
    const set = paperSet(D, R);
    const parent = IEP.consolidate(D, R, { all: true }).find((o) => o.name === "陳媽媽")!;
    expect(set.has(parent.k)).toBe(true);
    // 家長也發連結時，家長照自己的選擇（沒選＝QR）
    R.par = 1;
    expect(paperSet(D, R).has(parent.k)).toBe(false);
  });
  it("QR 小單跳過選紙本的人；紙本時段表給他們印", () => {
    const { D, R } = setup();
    const people = IEP.webPeople(D, R);
    const t = people[0];
    togglePaper(R, t.k);
    const paper = paperSet(D, R);
    const url = (k: string) => "https://x.test/iep.html?k=" + k;
    const qr = qrSlipsHtml(D, R, people.filter((o) => !paper.has(o.k)), url, { per: 4, priv: "cls", host: "" });
    expect(qr).not.toContain(url(t.k));
    const sheet = paperHtml(D, R, t, { priv: "cls", host: "特教組" });
    expect(sheet).toContain("時間調查表");
    expect(sheet).toContain("交回特教組");
  });
});
