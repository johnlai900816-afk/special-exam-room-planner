import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { noticesHtml } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

describe("開會通知單的聯絡電話", () => {
  it("會議設定有填就每張都印；沒填不印", () => {
    const D = CORE.defaultData() as RcData;
    const R = IEP.newRoundAs(D, "", { name: "期末", stu: ["s2"] }) as Round;
    IEP.setRange(D, R, "2026-12-16", "2026-12-16", D.periods.filter((p) => !p.extra).map((p) => p.id));
    R.meets[0].at = IEP.keysOf(R)[0];
    const o = { nm: "cut" as const, per: 4 as const, priv: "cls" as const, all: true, host: "特教組" };
    expect(noticesHtml(D, R, o)).not.toContain("02-2966");
    IEP.ensure(D).cfg.phone = "02-2966-6498 轉 751、752";
    const h = noticesHtml(D, R, o);
    expect((h.match(/02-2966-6498 轉 751、752/g) || []).length).toBe((h.match(/class="slip ntc"/g) || []).length);
  });
});
