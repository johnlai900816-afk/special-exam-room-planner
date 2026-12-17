"use client";
/* 媒合（2026-12 板橋：「選單式的人腦無法操作」「想看是誰不行，一個學生一個學生的」）
   ・依學生：每位學生一張卡（依個管分組）。點開是一張月曆（列＝日期、欄＝節次含午休）：
     綠＝必要的人都可以、黃＝還有人還沒填、紅＝寫出誰不行、黑★＝已排。點一格看每個人勾了什麼，可以直接改、直接排在這節。
   ・依課表：一週一張，格子裡是那個時段大家都可以的學生（★＝已排），點學生跳到他的卡片。
   2026-12 板橋（手機）：月曆格子縮成「一個字＋記號」（上面寫哪個字是誰）；點格子的詳細從畫面下方升起；
   依課表在手機上改成一天一塊、節次往下排；學生按鈕直接寫名字（手機看不到滑鼠移上去的說明）。 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Seg, cx } from "@/components/ui";
import { IEP, type Busy, type Meet, type Round } from "@/lib/iep";
import { axisOf, cellsOf, groupByCm, nickOf, sumOf, takenOf, type Cell, type Who } from "@/lib/nx/iepCal";
import type { RcData } from "@/lib/types";
import { RoomPick } from "./RoomPick";
import { ScrollX } from "./ScrollX";

type Ed = (fn: (D: RcData, R: Round) => void | false | Promise<void | false>) => Promise<boolean>;
const DOW = "日一二三四五六";
const md = (d: string) => {
  const [, m, dd] = d.split("-").map(Number);
  return m + "/" + dd;
};
const dow = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return DOW[new Date(y, m - 1, dd).getDay()];
};
const code = (D: RcData, m: Meet) => {
  const s = IEP.stuOf(D, m.s);
  return s ? String(s.cls) + (s.seat ? "-" + String(s.seat).padStart(2, "0") : "") : "?";
};
/** 格子裡每個人的記號；下面的回覆、按鈕用同一組記號（2026-12 板橋：原本格子是 ✅❌、按鈕是 ○╳，對不起來） */
const MARK: Record<string, string> = { y: "✅", n: "❌", m: "△", "": "？" };
const ANS: Record<string, string> = { y: "✅ 可以", n: "❌ 不行", m: "△ 不確定", "": "？ 還沒填" };
const SET: [string, string][] = [
  ["y", "✅ 可以"],
  ["n", "❌ 不行"],
  ["m", "△ 不確定"],
  ["", "清除"],
];
const PHONE = "(max-width: 639px)";

/** 手機格子裡的一個字：老師取姓，家長寫「家」；撞到了用兩個字，再撞就加數字 */
function tagsOf(cells: Map<string, Cell>): { tag: Map<string, string>; list: Who[] } {
  const by = new Map<string, Who>();
  cells.forEach((c) => c.who.forEach((w) => w.req && !by.has(w.k) && by.set(w.k, w)));
  const list = [...by.values()];
  const base = (w: Who, n: number) => {
    const s = nickOf(w, list);
    return s === "家長" ? "家" : s.slice(0, n);
  };
  const tag = new Map(list.map((w) => [w.k, base(w, 1)]));
  const count = () => {
    const c = new Map<string, number>();
    tag.forEach((v) => c.set(v, (c.get(v) || 0) + 1));
    return c;
  };
  let c = count();
  list.forEach((w) => (c.get(tag.get(w.k)!) || 0) > 1 && tag.set(w.k, base(w, 2)));
  c = count();
  const seen = new Map<string, number>();
  list.forEach((w) => {
    const t = tag.get(w.k)!;
    if ((c.get(t) || 0) < 2) return;
    const i = (seen.get(t) || 0) + 1;
    seen.set(t, i);
    tag.set(w.k, t + i);
  });
  return { tag, list };
}

/* ── 一位學生的月曆 ── */
function StuCal({ D, R, m, cells, ro, ed }: { D: RcData; R: Round; m: Meet; cells: Map<string, Cell>; ro: boolean; ed: Ed }) {
  const ax = useMemo(() => axisOf(D, R), [D, R]);
  const tg = useMemo(() => tagsOf(cells), [cells]);
  const [sel, setSel] = useState("");
  const c = sel ? cells.get(sel) : undefined;
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // 點了格子：桌機把下面的詳細捲進畫面；手機的詳細從下方升起，被蓋住的格子往上捲
  useEffect(() => {
    const b = box.current;
    if (!sel || !b) return;
    if (!window.matchMedia(PHONE).matches) {
      b.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }
    const btn = wrap.current?.querySelector<HTMLElement>("button.sel");
    if (!btn) return;
    const top = b.getBoundingClientRect().top;
    const r = btn.getBoundingClientRect();
    if (r.bottom > top - 8) window.scrollBy({ top: r.bottom - top + 16, behavior: "smooth" });
  }, [sel]);
  const setAt = (k: string) =>
    ed((_, r) => {
      const mm = r.meets.find((y) => y.id === m.id);
      if (!mm) return false;
      mm.at = k;
      mm.pin = k ? 1 : 0;
    });
  const named = [...cells.values()].some((x) => !x.star && x.cls !== "ok");
  return (
    <div ref={wrap} className={cx("iepcalw", c && "sheet")}>
      {named && tg.list.length > 0 && (
        <p className="ieptags">
          {tg.list.map((w) => (
            <span key={w.k}>
              <b>{tg.tag.get(w.k)}</b>＝{w.name}
            </span>
          ))}
        </p>
      )}
      <ScrollX>
        <table className="iepcal">
          <thead>
            <tr>
              <th />
              {ax.ps.map((p) => (
                <th key={p.p}>
                  {p.name}
                  <small>{p.time}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ax.dates.map((d) => (
              <tr key={d}>
                <th>
                  {md(d)}
                  <small>（{dow(d)}）</small>
                </th>
                {ax.ps.map((p) => {
                  const k = d + "|" + p.p;
                  const x = cells.get(k);
                  if (!x) return <td key={k} className="off" />;
                  const tip = x.who.map((w) => w.name + "：" + (ANS[w.v] || "") + (w.auto && w.why ? "（" + w.why + "）" : "")).join("\n");
                  // 2026-12 板橋：都可以的只打勾；有人不行（紅）、有人沒填（黃）的，每位必要出席的人各一行：名字＋✅／❌／？（手機只寫一個字）
                  const req = x.who.filter((w) => w.req);
                  return (
                    <td key={k}>
                      <button type="button" className={cx(x.star ? "st" : x.cls, sel === k && "sel")} title={tip} aria-pressed={sel === k} aria-label={md(d) + " " + p.name + "：" + (x.star ? "已排" : x.cls === "ok" ? "必要的人都可以" : req.map((w) => w.name + (ANS[w.v] || "")).join("，"))} onClick={() => setSel(k)}>
                        {x.star ? (
                          <b className="big">★</b>
                        ) : x.cls === "ok" ? (
                          <b className="big">✓</b>
                        ) : (
                          <span className="who">
                            {req.map((w) => (
                              <span key={w.k} className={"wv " + (w.v || "u")}>
                                <span className="nm">{nickOf(w, req)}</span>
                                <span className="tg">{tg.tag.get(w.k)}</span>
                                <i>{MARK[w.v] || "？"}</i>
                              </span>
                            ))}
                          </span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      {c && (
        <div ref={box} className="iepsheet rounded-xl border border-line bg-sunk p-3 text-sm" role="region" aria-label="這一節每個人的回覆">
          <div className="hd mb-2 flex flex-wrap items-center gap-2">
            <b className="text-[15px]">{IEP.slotInfo(D, c.k).label}</b>
            {c.star ? <Badge tone="acc">已排這節</Badge> : c.cls === "ok" ? <Badge tone="ok">必要的人都可以</Badge> : c.cls === "maybe" ? <Badge tone="warn">還有人還沒填</Badge> : <Badge tone="bad">有人不行</Badge>}
            <span className="grow" />
            {c.star ? (
              <Button size="sm" disabled={ro} onClick={() => void setAt("")}>
                取消這個時間
              </Button>
            ) : (
              <Button size="sm" tone="primary" disabled={ro} onClick={() => (c.cls !== "bad" || confirm("有必要出席的人不行，還是要排在這節？")) && void setAt(c.k)}>
                排在這個時間
              </Button>
            )}
            <Button size="sm" onClick={() => setSel("")}>
              關閉
            </Button>
          </div>
          <ul className="flex flex-col gap-2">
            {c.who.map((w) => (
              <WhoRow key={w.k} w={w} ro={ro} onSet={(v) => void ed((_, r) => IEP.record(r, w.k, c.k, v))} />
            ))}
          </ul>
          <p className="mt-2 text-sm text-mute">改某個人的回覆（例：電話問過）會套用到他所有的會議。</p>
        </div>
      )}
    </div>
  );
}

function WhoRow({ w, ro, onSet }: { w: Who; ro: boolean; onSet(v: string): void }) {
  const lock = w.auto && w.why && (w.why.startsWith("已排") || w.why.startsWith("這個時段已排"));
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={cx("min-w-[7.5em] font-medium", w.req ? "" : "text-mute")}>{w.name}</span>
      <small className="text-sm text-mute">
        {w.role}・{w.req ? "必要" : "邀請"}
      </small>
      <span className={cx("ans", w.v || "u")}>
        {ANS[w.v]}
        {w.auto && w.why ? "（" + w.why + "）" : ""}
      </span>
      {!lock && (
        <span className="ansbs">
          {SET.map(([v, n]) => (
            <button key={v || "x"} type="button" disabled={ro} className="ansb" aria-pressed={!!v && !w.auto && w.v === v} aria-label={w.name + " 改成" + n} onClick={() => onSet(v)}>
              {n}
            </button>
          ))}
        </span>
      )}
    </li>
  );
}

/* ── 依學生：卡片 ── */
export function StuCards({ D, R, busy, meets, ro, ed, open, setOpen }: { D: RcData; R: Round; busy: Busy; meets: Meet[]; ro: boolean; ed: Ed; open: string; setOpen(id: string): void }) {
  const taken = useMemo(() => takenOf(R), [R]);
  const [show, setShow] = useState<"all" | "todo">("all");
  const [sort, setSort] = useState<"cls" | "hard">("cls");
  const prog = useMemo(() => new Map(IEP.progress(D, R).meets.map((y) => [y.m.id, y])), [D, R]);
  const info = useMemo(() => new Map(meets.map((m) => [m.id, cellsOf(D, R, m, busy, taken)])), [D, R, busy, taken, meets]);
  const groups = groupByCm(D, R, meets.filter((m) => show === "all" || !m.at));
  const hard = (m: Meet) => {
    const s = sumOf(info.get(m.id)!);
    return (m.at ? 10000 : 0) + s.ok * 10 + s.maybe;
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Seg
          label="顯示"
          value={show}
          onChange={setShow}
          options={[
            ["all", "全部學生"],
            ["todo", "還沒排的"],
          ]}
        />
        <Seg
          label="排序"
          value={sort}
          onChange={setSort}
          options={[
            ["cls", "照班級座號"],
            ["hard", "難排的先"],
          ]}
        />
        <span className="ieplegend">
          <i className="lg ok" />✓ 都可以
          <i className="lg bad" />
          有人不行（✅ 可以 ❌ 不行）
          <i className="lg maybe" />
          有人還沒填（？）
          <i className="lg st" />★ 已排
        </span>
      </div>
      {!groups.length && <p className="text-sm text-mute">沒有要排的學生</p>}
      {groups.map((g) => (
        <section key={g.cmK}>
          <h4 className="mb-2 flex items-baseline gap-2 font-bold">
            個管 {g.cm}
            <small className="text-sm font-normal text-mute">
              {g.meets.length} 位・已排 {g.meets.filter((m) => m.at).length}
            </small>
          </h4>
          <div className="flex flex-col gap-2">
            {(sort === "hard" ? g.meets.slice().sort((a, b) => hard(a) - hard(b)) : g.meets).map((m) => {
              const cells = info.get(m.id)!;
              const sm = sumOf(cells);
              const rd = prog.get(m.id);
              const isOpen = open === m.id;
              return (
                <div key={m.id} id={"c-" + m.id} className={cx("rounded-xl border bg-card", isOpen ? "border-ink2" : "border-line")}>
                  <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : m.id)}>
                    <b className="min-w-[8em]">{IEP.stuLabel(IEP.stuOf(D, m.s))}</b>
                    {m.at ? <Badge tone="acc">★ {IEP.slotInfo(D, m.at).label + (m.room ? "・" + m.room : "")}</Badge> : <Badge tone={sm.ok ? "default" : "bad"}>未排</Badge>}
                    <span className="text-sm text-ok">都可以 {sm.ok}</span>
                    {sm.maybe > 0 && <span className="text-sm text-warn">要再問 {sm.maybe}</span>}
                    {!sm.ok && !sm.maybe && sm.block.length > 0 && <span className="text-sm text-bad">常卡在：{sm.block.join("、")}</span>}
                    <span className="ml-auto text-sm text-mute">{rd?.ready ? "都填好了" : "還沒填：" + (rd?.wait || []).join("、")}</span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-line px-3 pt-2 pb-3">
                      {/* 地點也在這裡選（2026-12-17 板橋：在這裡排好時間，卻找不到地方選地點） */}
                      <label className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-medium">地點</span>
                        <RoomPick R={R} m={m} ro={ro} ed={ed} className="w-auto min-w-[10em]" />
                        {!(R.rooms || []).length && <span className="text-mute">（地點清單是空的：選「其他地點」直接打，或到「① 名單與時段」填）</span>}
                      </label>
                      <StuCal D={D} R={R} m={m} cells={cells} ro={ro} ed={ed} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ── 依課表：一週一張，格子裡是大家都可以的學生 ── */
export function CalOverview({ D, R, busy, meets, onPick }: { D: RcData; R: Round; busy: Busy; meets: Meet[]; onPick(id: string): void }) {
  const [maybe, setMaybe] = useState(false);
  const ax = useMemo(() => axisOf(D, R), [D, R]);
  const taken = useMemo(() => takenOf(R), [R]);
  const cell = useMemo(() => {
    const out = new Map<string, { m: Meet; cls: string }[]>();
    meets.forEach((m) => {
      cellsOf(D, R, m, busy, taken).forEach((c, k) => {
        if (m.at && !c.star) return; // 已排的只出現在排定的那一格
        if (!c.star && c.cls !== "ok" && !(maybe && c.cls === "maybe")) return;
        out.set(k, [...(out.get(k) || []), { m, cls: c.star ? "st" : c.cls }]);
      });
    });
    return out;
  }, [D, R, busy, taken, meets, maybe]);
  // 週：從第一天的星期一開始
  const weeks = useMemo(() => {
    const ws: string[][] = [];
    const ds = ax.dates;
    if (!ds.length) return ws;
    const [y, mo, d] = ds[0].split("-").map(Number);
    const d0 = new Date(y, mo - 1, d);
    d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
    const ymd = (x: Date) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
    for (const x = d0; ymd(x) <= ds[ds.length - 1]; x.setDate(x.getDate() + 7)) {
      const w = [0, 1, 2, 3, 4].map((i) => ymd(new Date(x.getFullYear(), x.getMonth(), x.getDate() + i)));
      if (w.some((z) => ds.includes(z))) ws.push(w);
    }
    return ws;
  }, [ax]);
  const asked = new Set(IEP.keysOf(R));
  const chips = (k: string) =>
    (cell.get(k) || []).map(({ m, cls }) => {
      const st = IEP.stuOf(D, m.s);
      return (
        <button key={m.id} type="button" className={"chip " + cls} title={IEP.stuLabel(st)} onClick={() => onPick(m.id)}>
          {cls === "st" ? "★" : ""}
          {code(D, m)}
          {st?.name ? <span className="n"> {st.name}</span> : null}
        </button>
      );
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
          <input type="checkbox" className="size-4" checked={maybe} onChange={(e) => setMaybe(e.target.checked)} />
          也列出還有人還沒填的（黃色）
        </label>
        <span className="ieplegend">
          <i className="lg ok" />
          必要的人都可以
          <i className="lg st" />
          已排
          {maybe && (
            <>
              <i className="lg maybe" />
              還有人還沒填
            </>
          )}
        </span>
        <span className="text-sm text-mute">點學生看他的月曆</span>
      </div>
      {weeks.map((w) => (
        <div key={w[0]}>
          {/* 桌機、平板：一週一張表（節次那欄固定不動） */}
          <ScrollX className="iepwk-t" hint="左右滑動看其他天">
            <table className="iepwk">
              <thead>
                <tr>
                  <th />
                  {w.map((d) => (
                    <th key={d}>
                      {md(d)}（{dow(d)}）
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ax.ps.map((p) => (
                  <tr key={p.p}>
                    <th>
                      {p.name}
                      <small>{p.time}</small>
                    </th>
                    {w.map((d) => {
                      const k = d + "|" + p.p;
                      if (!asked.has(k)) return <td key={k} className="off" />;
                      return <td key={k}>{chips(k)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
          {/* 手機：一天一塊，節次往下排；只列有學生的節次 */}
          <div className="iepwkd">
            {w
              .filter((d) => ax.dates.includes(d))
              .map((d) => {
                const ps = ax.ps.filter((p) => asked.has(d + "|" + p.p) && (cell.get(d + "|" + p.p) || []).length);
                return (
                  <section key={d}>
                    <h5>
                      {md(d)}（{dow(d)}）
                    </h5>
                    {!ps.length ? (
                      <p className="text-sm text-mute">這天沒有大家都可以的節次</p>
                    ) : (
                      <ul>
                        {ps.map((p) => (
                          <li key={p.p}>
                            <span className="p">
                              {p.name}
                              <small>{p.time}</small>
                            </span>
                            <span className="cs">{chips(d + "|" + p.p)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}
