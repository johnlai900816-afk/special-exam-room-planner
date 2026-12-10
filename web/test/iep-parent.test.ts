/* 家長版的 IEP 時間調查：通知單（一張 A4 兩份）與 LINE 訊息 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { isParent, parentLineText, parentSlipsHtml } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const R = IEP.newRoundAs(D, "r2", { name: "期初調查", stu: ["s2", "s5", "s8"] }) as Round;
  R.kind = IEP.KINDS[0];
  R.due = "2026-12-04";
  IEP.setRange(D, R, "2026-12-07", "2026-12-11", ["5", "6", "7"]);
  IEP.addOther(D, R, R.meets[0], "陳媽媽", "家長", 1);
  IEP.addOther(D, R, R.meets[1], "林爸爸", "家長", 1);
  R.par = 1;
  const people = IEP.webPeople(D, R);
  const url = (pk: string) => "https://special-exam-rooms.web.app/iep.html?k=" + pk.replace(/\W/g, "").padEnd(32, "a");
  return { D, R, people, url };
}

describe("家長版 IEP 時間調查", () => {
  it("只挑家長，老師不算", () => {
    const { people } = setup();
    const ps = people.filter(isParent);
    expect(ps.map((o) => o.name).sort()).toEqual(["林爸爸", "陳媽媽"]);
    expect(people.some((o) => o.teacher && isParent(o))).toBe(false);
  });
  it("通知單：一張 A4 兩份、每份有 QR、期限、範圍；學生照隱私選項", () => {
    const { D, R, people, url } = setup();
    const h = parentSlipsHtml(D, R, people, url, { priv: "cls", host: "特教組" });
    expect((h.match(/class="pg iepcut n2"/g) || []).length).toBe(1);
    expect((h.match(/class="slip qs par"/g) || []).length).toBe(2);
    expect((h.match(/class="iepqr" data-t="https:\/\/special-exam-rooms\.web\.app\/iep\.html\?k=/g) || []).length).toBe(2);
    expect(h).toContain("陳媽媽 您好");
    expect(h).toContain("12/4");
    expect(h).toContain("特教組 敬啟");
    // 只印班級座號時不出現學生姓名
    const names = D.students.filter((s) => ["s2", "s5", "s8"].includes(s.id)).map((s) => s.name);
    names.forEach((n) => expect(h).not.toContain(n));
  });
  it("LINE 訊息：稱呼、學生、連結單獨一行、期限、個管老師", () => {
    const { D, R, people, url } = setup();
    const o = people.filter(isParent).find((x) => x.name === "陳媽媽")!;
    const t = parentLineText(D, R, o, url(o.k), { priv: "mask", host: "特教組" });
    const lines = t.split("\n");
    expect(lines[0]).toBe("陳媽媽您好：");
    expect(lines).toContain(url(o.k));
    expect(t).toContain("12/4（五） 前");
    expect(t).toContain("個管老師");
    expect(t).toContain("（特教組）");
  });
  it("沒有連結的家長不印", () => {
    const { D, R, people } = setup();
    expect(parentSlipsHtml(D, R, people, () => "", { priv: "cls", host: "" })).toBe("");
  });
});
