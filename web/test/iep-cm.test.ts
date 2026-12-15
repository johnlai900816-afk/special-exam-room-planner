/* IEP：通知單預設不印給個管自己；QR 小單、通知單可以只印某位個管的學生 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { cmMeetIds, cmOptions, inMeets } from "../lib/nx/iepCm";
import { noticesHtml } from "../lib/nx/iepPrint";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const six = D.students.slice(0, 6);
  // 兩位個管：前三位一位、後三位另一位
  six.forEach((s, i) => (s.caseMgr = D.teachers[i < 3 ? 0 : 1].id));
  const stu = six.map((s) => s.id);
  const R = IEP.newRoundAs(D, "", { name: "期末調查", stu }) as Round; // 特教組開的：全部學生
  R.kind = IEP.KINDS[1];
  IEP.setRange(D, R, "2026-12-16", "2026-12-18", ["5", "6"]);
  R.meets.forEach((m) => (m.at = IEP.key("2026-12-16", "5")));
  return { D, R };
}
const cmKeyOf = (D: RcData, sid: string) => IEP.tKey(D, IEP.stuOf(D, sid)!.caseMgr!);

describe("個管", () => {
  it("小通知單預設不印給個管自己；勾「個管自己也印」才印", () => {
    const { D, R } = setup();
    const cms = new Set(R.meets.map((m) => cmKeyOf(D, m.s)));
    const items = IEP.slipItems(D, R, { noCm: true });
    expect(items.length).toBeGreaterThan(0);
    items.forEach((x) => expect(x.k === cmKeyOf(D, x.m.s)).toBe(false));
    const withCm = IEP.slipItems(D, R, {});
    expect(withCm.some((x) => cms.has(x.k) && x.k === cmKeyOf(D, x.m.s))).toBe(true);
    const n = (h: string) => (h.match(/class="slip ntc/g) || []).length;
    const base = { nm: "cut" as const, priv: "full" as const, all: false, per: 4 as const, host: "特教組" };
    expect(n(noticesHtml(D, R, base))).toBe(items.length);
    expect(n(noticesHtml(D, R, { ...base, cmToo: true }))).toBe(withCm.length);
  });
  it("只印某位個管的學生：QR 的人、通知單都只剩那幾場", () => {
    const { D, R } = setup();
    const opts = cmOptions(D, R);
    expect(opts.length).toBeGreaterThan(1);
    const c = opts[0];
    const ids = cmMeetIds(D, R, c.k)!;
    expect(ids.size).toBe(c.n);
    expect(cmMeetIds(D, R, "")).toBeNull();
    const ppl = IEP.webPeople(D, R).filter((o) => inMeets(o, ids));
    expect(ppl.length).toBeGreaterThan(0);
    ppl.forEach((o) => expect(o.meets.some((x) => ids.has(x.m.id))).toBe(true));
    const items = IEP.slipItems(D, R, { only: [...ids], noCm: true });
    items.forEach((x) => expect(ids.has(x.m.id)).toBe(true));
    expect(items.length).toBeLessThan(IEP.slipItems(D, R, { noCm: true }).length);
    const each = noticesHtml(D, R, { nm: "each", priv: "full", all: false, per: 4, host: "", cmK: c.k });
    const all = noticesHtml(D, R, { nm: "each", priv: "full", all: false, per: 4, host: "" });
    const rows = (h: string) => (h.match(/<tr><td>/g) || []).length;
    expect(rows(each)).toBeGreaterThan(0);
    expect(rows(each)).toBeLessThan(rows(all));
  });
});
