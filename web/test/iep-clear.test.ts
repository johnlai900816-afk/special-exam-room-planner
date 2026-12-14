/* IEP：清掉一個人填的（測試亂填、重新產生連結後要重填） */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const R = IEP.newRoundAs(D, "r2", { name: "期末調查", stu: ["s2", "s5"] }) as Round;
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["5", "6"]);
  const o = IEP.webPeople(D, R)[0];
  return { D, R, o };
}
const done = (D: RcData, R: Round, k: string) => IEP.progress(D, R).people.find((p) => p.k === k)?.done;

describe("清掉回覆", () => {
  it("清掉後變回未填；舊的那份讀回來也不收；重填的照收、蓋過去", () => {
    const { D, R, o } = setup();
    const old = { free: [o.keys[0]], note: "亂填", at: 1000 };
    expect(IEP.applyWeb(R, o, old)).toBe(true);
    expect(done(D, R, o.k)).toBe("web");
    IEP.clearWeb(R, o.k);
    expect(done(D, R, o.k)).toBe("");
    expect(R.ans[o.k]).toBeUndefined();
    expect(IEP.applyWeb(R, o, old)).toBe(false); // 讀回線上回覆時，舊的那份不會回來
    expect(done(D, R, o.k)).toBe("");
    expect(IEP.applyWeb(R, o, { free: [o.keys[1]], note: "", at: 5000 })).toBe(true);
    expect(done(D, R, o.k)).toBe("web");
    expect(R.ans[o.k][o.keys[1]]).toBe("y");
    expect(R.ans[o.k][o.keys[0]]).toBe("n");
  });
  it("沒填過也可以清（不會壞）；不清的話重填會直接蓋過舊的", () => {
    const { D, R, o } = setup();
    IEP.clearWeb(R, o.k);
    expect(done(D, R, o.k)).toBe("");
    IEP.applyWeb(R, o, { free: [o.keys[0]], at: 10 });
    IEP.applyWeb(R, o, { free: [o.keys[1]], at: 20 });
    expect(R.ans[o.k][o.keys[0]]).toBe("n");
    expect(R.ans[o.k][o.keys[1]]).toBe("y");
  });
});
