/* 老師版 LINE 訊息：點連結直接填，不用掃 QR */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { isParent, teacherLineText } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

describe("老師版 LINE 訊息", () => {
  it("稱呼老師、有學生（遮名）、日期範圍、期限、連結", () => {
    const D = CORE.defaultData() as RcData;
    const R = IEP.newRoundAs(D, "r2", { name: "期末調查", stu: ["s2"] }) as Round;
    R.kind = IEP.KINDS[0];
    R.due = "2026-12-18";
    IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["5", "6"]);
    const o = IEP.webPeople(D, R).find((p) => p.teacher && !isParent(p))!;
    const url = "https://special-exam-rooms.web.app/iep.html?k=" + "a".repeat(32);
    const t = teacherLineText(D, R, o, url, { priv: "mask", host: "特教組" });
    expect(t.split("\n")[0]).toContain("老師");
    expect(t).toContain(url);
    expect(t).toContain(IEP.fmtDate("2026-12-18") + " 前");
    expect(t).toContain(IEP.stuShow(o.meets[0].s, "mask"));
    expect(t).toContain("（特教組）");
  });
});
