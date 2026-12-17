"use client";
/* 調查頁上方：進度、下一步、①～⑤ 分頁（2026-12 板橋：手機上只看得到①②，按「去排時間」之後畫面看起來沒變）。
   ・五個步驟一定都看得到：手機排成一排（圓圈數字＋兩個字），桌機放不下就換行，不藏在左右滑動裡。
   ・點分頁或下一步的按鈕：內容的開頭（#iepStep）在畫面下面看不到時，捲過去。
   ・下一步的按鈕不會消失：已經在那一頁，就改成「就在下面 ↓」。
   ・進度的數字直接寫出是什麼意思（手機沒有滑鼠移上去的說明）。 */
import { ArrowRight, CircleCheck, Hourglass } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button, cx } from "@/components/ui";
import type { IepTab, NextStep } from "@/lib/nx/iepNext";

/** 步驟內容外框的 id（RoundPage 把五個分頁的內容包在這個 id 裡） */
export const STEP_BODY = "iepStep";
/** 手機上的兩個字 */
const SHORT: Record<IepTab, string> = { list: "名單", pub: "發布", ans: "回覆", plan: "排定", note: "通知" };

/** 捲到步驟內容的開頭；force＝不管看不看得到都捲（RoundPage 裡其他「去某一步」的按鈕也可以用） */
export function toBody(force?: boolean) {
  const el = document.getElementById(STEP_BODY);
  if (!el) return;
  const top = el.getBoundingClientRect().top;
  if (force || top < 0 || top > window.innerHeight * 0.6) el.scrollIntoView({ block: "start", behavior: "smooth" });
}

function Bar({ n, d, cls }: { n: number; d: number; cls: string }) {
  return (
    <span className="relative hidden h-1.5 w-24 overflow-hidden rounded-full bg-sunk align-middle sm:inline-block" aria-hidden>
      <span className={cx("absolute inset-y-0 left-0 rounded-full", cls)} style={{ width: (d ? Math.round((100 * n) / d) : 0) + "%" }} />
    </span>
  );
}

export function StepNav({
  steps,
  tab,
  onTab,
  nx,
  stat,
  extra,
}: {
  /** [分頁, 名稱, 小字（例：3/12）]，順序就是 ①～⑤ */
  steps: [IepTab, string, string][];
  tab: IepTab;
  /** remind＝按的是「提醒還沒填的人」：發布頁要打開 LINE 訊息 */
  onTab(t: IepTab, o?: { remind?: boolean }): void;
  nx: NextStep;
  stat: { done: number; people: number; ready: number; meets: number; fixed: number };
  /** 進度那一行後面的東西（例：看哪位個管） */
  extra?: ReactNode;
}) {
  const want = useRef(false);
  // 換了分頁、內容畫好之後才捲
  useEffect(() => {
    if (!want.current) return;
    want.current = false;
    toBody();
  }, [tab]);
  const go = (t: IepTab, o?: { remind?: boolean; force?: boolean }) => {
    if (t === tab) {
      if (o?.remind) onTab(t, { remind: true });
      toBody(o?.force);
      return;
    }
    want.current = true;
    onTab(t, o?.remind ? { remind: true } : undefined);
  };
  const remind = nx.tone === "wait" && nx.tab === "pub";
  const here = "就在下面 ↓";
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>
            已填 <b>{stat.done}</b>/{stat.people} 人 <Bar n={stat.done} d={stat.people} cls="bg-ok" />
          </span>
          <span>
            都填好<span className="hidden sm:inline">的學生</span> <b>{stat.ready}</b>/{stat.meets} 位 <Bar n={stat.ready} d={stat.meets} cls="bg-warn" />
          </span>
          <span>
            排好<span className="hidden sm:inline">時間</span> <b>{stat.fixed}</b>/{stat.meets} 位 <Bar n={stat.fixed} d={stat.meets} cls="bg-ink" />
          </span>
        </span>
        <details className="iepwhy">
          <summary>這些數字是什麼？</summary>
          <ul>
            <li>已填：老師、家長填好的人數（線上填的、紙本登錄好的都算）。</li>
            <li>都填好：這位學生的必要出席者都填好了，可以排時間。</li>
            <li>排好：已經排定開會時間的學生。</li>
          </ul>
        </details>
        {extra}
      </div>
      <div className={cx("iepnext", nx.tone)}>
        {nx.tone === "done" ? <CircleCheck size={20} aria-hidden /> : nx.tone === "wait" ? <Hourglass size={20} aria-hidden /> : <ArrowRight size={20} aria-hidden />}
        <p>{nx.text}</p>
        <span className="go">
          <Button size="sm" tone={tab === nx.tab && !remind ? "default" : "primary"} onClick={() => go(nx.tab, { remind, force: true })}>
            {tab === nx.tab && !remind ? here : nx.btn}
          </Button>
          {nx.alt && (
            <Button size="sm" onClick={() => go(nx.alt!.tab, { force: true })}>
              {tab === nx.alt.tab ? here : nx.alt.btn}
            </Button>
          )}
        </span>
      </div>
      <div role="tablist" aria-label="步驟" className="ieptabs">
        {steps.map(([k, n, sub], i) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} aria-label={"①②③④⑤"[i] + " " + n + (sub ? "，" + sub : "") + (nx.tab === k && tab !== k ? "，下一步在這裡" : "")} onClick={() => go(k)}>
            <span className="no">{"①②③④⑤"[i]}</span>
            <span className="nm">{n}</span>
            <span className="sh">{SHORT[k]}</span>
            {sub && <small>{sub}</small>}
            {nx.tab === k && tab !== k && <i className="nextdot" />}
          </button>
        ))}
      </div>
      {nx.tab !== tab && <p className="ieptabs-h">紅點＝下一步在這裡</p>}
    </>
  );
}
