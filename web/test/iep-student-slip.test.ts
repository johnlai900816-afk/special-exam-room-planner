/* 學生版開會通知單（給學生本人，一張 A4 兩份，下面有「會議前想一想」） */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { studentSlipItems, studentSlipsHtml } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const R = IEP.newRoundAs(D, "r2", { name: "期初調查", stu: ["s2", "s5", "s8"] }) as Round;
  R.kind = IEP.KINDS[0];
  IEP.setRange(D, R, "2026-12-07", "2026-12-11", ["5", "6", "7"]);
  const k = IEP.keysOf(R)[0];
  R.meets[0].at = k;
  R.meets[0].room = "學習中心一";
  R.meets[1].at = k;
  return { D, R };
}
const nameOf = (D: RcData, R: Round, i: number) => IEP.stuOf(D, R.meets[i].s)!.name;

describe("學生版開會通知單", () => {
  it("排好時間的才印，一場一張，寫學生本人的名字", () => {
    const { D, R } = setup();
    expect(studentSlipItems(D, R, { host: "特教組" }).map((x) => x.name).sort()).toEqual([nameOf(D, R, 0), nameOf(D, R, 1)].sort());
    const h = studentSlipsHtml(D, R, { host: "特教組" });
    expect(h.match(/class="pg iepcut n2"/g)).toHaveLength(1);
    expect(h).toContain("親愛的 <u>" + nameOf(D, R, 0) + "</u> 同學，你好");
    expect(h).toContain("學習中心一");
    expect(h).toContain("會議前想一想");
    expect(h).toContain("我希望老師怎麼幫我");
    expect(h).not.toContain(nameOf(D, R, 2));
  });
  it("沒選地點留空白線；署名沒填寫特教組", () => {
    const { D, R } = setup();
    const h = studentSlipsHtml(D, R, { host: "" });
    expect(h).toContain('地點：<b><span class="ln"></span>');
    expect(h).toContain("特教組 敬上");
    expect(h).toContain("有問題請找個管 ");
  });
});
