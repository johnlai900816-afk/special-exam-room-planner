/* 媒合表（課表形式）：每位個管一張、一週一表、★已排、同一位老師同時段被別場佔走就不算 */
import { describe, expect, it } from "vitest";
import { CORE } from "../lib/core";
import { IEP, type Round } from "../lib/iep";
import { matchTtHtml, matchTtPages } from "../lib/nx/iepMatchTt";
import type { RcData } from "../lib/types";

function setup() {
  const D = CORE.defaultData() as RcData;
  const six = D.students.slice(0, 6);
  six.forEach((s, i) => (s.caseMgr = D.teachers[i < 3 ? 0 : 1].id));
  const R = IEP.newRoundAs(D, "", { name: "期末", stu: six.map((s) => s.id) }) as Round;
  R.kind = IEP.KINDS[1];
  IEP.setRange(D, R, "2026-12-16", "2026-12-24", ["4", "5", "12:30-13:00"]);
  return { D, R };
}

describe("媒合表（課表形式）", () => {
  it("每位個管一張，可只印一位；有午休列、跨兩週", () => {
    const { D, R } = setup();
    const pages = matchTtPages(D, R, {});
    expect(pages.length).toBe(2);
    expect(matchTtPages(D, R, {}, pages[0].cmK).length).toBe(1);
    const h = matchTtHtml(D, R, pages, { host: "特教組" });
    expect((h.match(/class="pg iepA4 mt"/g) || []).length).toBe(2);
    expect(h).toContain("午休");
    expect((h.match(/class="mtw"/g) || []).length).toBe(4); // 2 位個管 × 2 週
    expect(h).toContain("12/16（三）");
  });
  it("已排的打 ★；同一位必要出席者在同一時段已經有會，那格不列別的學生", () => {
    const { D, R } = setup();
    const k = IEP.keysOf(R)[0];
    const m0 = R.meets[0];
    m0.at = k;
    const pages = matchTtPages(D, R, {});
    const pg = pages.find((p) => p.stus.some((s) => s.id === m0.id))!;
    const st0 = pg.stus.find((s) => s.id === m0.id)!;
    expect(pg.stus[pg.stus.length - 1].id).toBe(m0.id); // 已排的排最後
    pg.stus.filter((s) => s.id !== m0.id).forEach((s) => expect(s.ok).not.toContain(k)); // 同一位個管不能同時兩場
    const h = matchTtHtml(D, R, [pg], { host: "" });
    expect(h).toContain("★" + st0.code + "</b>");
  });
});
