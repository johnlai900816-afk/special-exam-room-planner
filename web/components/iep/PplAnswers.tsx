"use client";
/* 回覆與媒合 →「依人」的大表（所有人放在同一張，熟手用）。
   2026-12 板橋：手機上要滑 3000px 才到「其餘都可」，滑過去就看不到是誰那一列、往下捲就看不到是哪一節。
   ・表格自己捲（最高 70% 畫面）：名字那欄和表頭固定不動。
   ・「其餘都可」放在名字旁邊，上面直接寫出它會做什麼（手機看不到滑鼠移上去的說明）。 */
import { Button } from "@/components/ui";
import { IEP, type Busy, type PersonSheet, type Round } from "@/lib/iep";
import type { RcData } from "@/lib/types";
import { ScrollX } from "./ScrollX";

type Ed = (fn: (D: RcData, R: Round) => void | false | Promise<void | false>) => Promise<boolean>;
const SYM: Record<string, string> = { y: "○", n: "╳", m: "△" };

export function PplTable({ D, R, busy, people, ro, ed }: { D: RcData; R: Round; busy: Busy; people: PersonSheet[]; ro: boolean; ed: Ed }) {
  const keys = IEP.keysOf(R);
  const inf = keys.map((k) => IEP.slotInfo(D, k));
  return (
    <>
      <p className="ieplegend">
        點格子會換：○ 可以 → ╳ 不行 → △ 不確定 → 空白。「課」＝查到有課（不排課、上課）、還沒回覆。沒有格子＝這一節不用問他（個管有課，一開始就拿掉了）。
      </p>
      <p className="mb-1 text-sm text-mute">「其餘都可」：這個人還沒點的格子都算「可以」，查到有課的算「不行」。</p>
      <ScrollX hint="左右滑動看其他時段" className="iepppl-x">
        <table className="iepans iepppl">
          <thead>
            <tr>
              <th>姓名</th>
              {inf.map((f) => (
                <th key={f.k}>
                  {IEP.fmtDate(f.date)}
                  <br />
                  {f.custom ? "午休" : f.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((o) => {
              const ks = new Set(o.keys);
              return (
                <tr key={o.k}>
                  <td className="nm">
                    <span className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
                      <span>
                        {o.name}
                        <br />
                        {o.done ? <small className="text-ok">{o.done === "web" ? "線上填好" : "紙本登錄好"}</small> : o.more ? <small className="text-warn">要補填新時段</small> : <small className="text-mute">還沒填</small>}
                      </span>
                      <Button size="sm" className="sm:ml-auto" disabled={ro} onClick={() => void ed((_, r) => IEP.fillRest(r, o.k, "y", null, busy, "n"))}>
                        其餘都可
                      </Button>
                    </span>
                  </td>
                  {keys.map((k) => {
                    if (!ks.has(k)) return <td key={k} />;
                    const st = IEP.status(R, busy, o.k, k);
                    return (
                      <td key={k}>
                        <button type="button" className={"c " + (st.auto ? "a" : st.v)} title={st.why || ""} disabled={ro} onClick={() => void ed((_, r) => void IEP.cycle(r, busy, o.k, k))}>
                          {st.auto ? "課" : SYM[st.v] || ""}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollX>
    </>
  );
}
