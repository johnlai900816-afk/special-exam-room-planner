"use client";
/* 我的 IEP（舊版 iep.js 的「我的 IEP」，老師只動自己個管的學生）：
     填空堂     別人（或自己）開的調查邀請我：點有空的節次送出（iepInvite，只改得到自己的回覆）
                用連結填的、承辦登錄的紙本也算填好；已排定的場次列在卡片最上面；時間都排好的、過期的收到「已結束」（2026-12 板橋）
     我開的調查 建立調查（一個畫面：學生、日期、節次、期限、挑時段）→ 建立並產生 QR；
                一次調查一頁：QR 與連結（印 QR 小單、複製全部連結、每個人的狀態、填空堂）→ ①回覆 ②排定 ③通知（和舊版一模一樣）
     直接開會   已經知道時間：選學生、日期時間地點，建立這場會議、印通知
   沒有個管學生、也沒開過調查的老師（例：導師）只有填空堂（2026-12 板橋：點進「我的調查」不知道要做什麼）。
   舊網址 ?tab=plan 會到「我的調查」並捲到 ② 排定；?tab=inv&r=調查 捲到那一張邀請。 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Quick } from "@/components/iep/Quick";
import { Surveys } from "@/components/iep/Surveys";
import { failText, toast } from "@/components/Toast";
import { TeacherShell } from "@/components/TeacherShell";
import { Badge, Button, Card, Empty, Input, Note, Seg, cx } from "@/components/ui";
import { IEP } from "@/lib/iep";
import { NX } from "@/lib/legacy";
import type { IepInviteDoc } from "@/lib/model";
import { useQuery } from "@/lib/nx/hooks";
import { invAllSet, invAnswered, invMore, invOpen, invSeen, owedInvites } from "@/lib/nx/iepSync";
import { useNx } from "@/lib/nx/session";
import { ymd } from "@/lib/nx/today";
import { RevConflictError, revKey } from "@/lib/repo";

type Tab = "inv" | "survey" | "quick";

const LEAVE = "你點的時間還沒送出，離開就不見了。\n\n確定要離開嗎？\n（要送出請按「取消」，再按「送出」）";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 12/3 10:20 */
function whenText(ms: number): string {
  const d = new Date(ms);
  return d.getMonth() + 1 + "/" + d.getDate() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

/** 還沒送出就要離開（關分頁、重新整理、點了底下「今天」等站內連結）：先問（2026-12 板橋） */
function useLeaveGuard(dirty: () => boolean) {
  useEffect(() => {
    const bu = (e: BeforeUnloadEvent) => {
      if (!dirty()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    // 站內連結不會觸發 beforeunload：在捕獲階段先問，按取消就不換頁
    const click = (e: MouseEvent) => {
      if (!dirty() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || (a.getAttribute("href") || "").startsWith("#")) return;
      if (!confirm(LEAVE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", bu);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", bu);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);
}

/* 圖例的小格子（和表格裡的按鈕同樣的顏色） */
const chip = "inline-flex size-6 items-center justify-center rounded-md border align-middle text-xs not-italic";
const stick = { position: "sticky", left: 0, zIndex: 1 } as const;

/* ───── 填空堂：一張邀請 ───── */
function InvCard({ v, focus, onDirty }: { v: IepInviteDoc; focus: boolean; onDirty(id: string, d: boolean): void }) {
  const x = useNx();
  const id = v.roundId + "_" + v.teacherId;
  const keys = new Set(v.keys);
  const before = new Set((v.free || []).filter((k) => keys.has(k)));
  // 之前填的（在這裡、或用連結填的）先勾好
  const [free, setFree] = useState<Set<string>>(() => new Set(before));
  const [note, setNote] = useState(v.note || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [show, setShow] = useState(false);
  const ro = !x.writable("iep") || x.repo!.readOnly;
  const today = ymd(new Date());
  const past = !!v.due && v.due < today;
  // 填過之後又加的時段：標「新」，請他補填
  const more = invMore(v);
  const seen = invSeen(v);
  const answered = invAnswered(v);
  const allSet = invAllSet(v);
  const quick = !v.keys.length;
  const dates = [...new Set(v.keys.map((k) => k.split("|")[0]))].sort();
  const dirty = !ro && (free.size !== before.size || [...free].some((k) => !before.has(k)) || note.trim() !== (v.note || "").trim());
  useEffect(() => onDirty(id, dirty), [id, dirty, onDirty]);
  useEffect(() => () => onDirty(id, false), [id, onDirty]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) box.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);
  // 送出時用最新的 rev：被搶先（發起人剛改了調查、連結的回覆剛抄進來）就自己再送一次，不要叫老師再按
  const live = useRef(x);
  useEffect(() => {
    live.current = x;
  });

  const setMany = (ks: string[], on: boolean) => {
    const n = new Set(free);
    ks.forEach((k) => (on ? n.add(k) : n.delete(k)));
    setFree(n);
  };
  const send = async () => {
    if (busy || ro) return;
    const pick = [...free].filter((k) => keys.has(k));
    if (!pick.length && !confirm("你一節都沒有點，表示這段期間都不能參加。\n\n確定送出嗎？")) return;
    setBusy(true);
    setErr("");
    try {
      for (let i = 0; ; i++) {
        const L = live.current.data!;
        const cur = Object.values(L.records.iepInvite).find((d) => d.roundId === v.roundId && d.teacherId === v.teacherId) || v;
        const ck = new Set(cur.keys);
        try {
          await x.repo!.patch(
            "iepInvite",
            NX.encId(id),
            { free: pick.filter((k) => ck.has(k)), note: note.trim().slice(0, 300), ansAt: Date.now(), seen: v.keys.filter((k) => ck.has(k)) },
            L.revs[revKey("iepInvite", NX.encId(id))]?.rev || 0,
          );
          break;
        } catch (e) {
          if (e instanceof RevConflictError && i < 3) {
            await sleep(400 * (i + 1));
            continue;
          }
          throw e;
        }
      }
      toast(pick.length ? "已送出：有空 " + pick.length + " 節" : "已送出：這段期間都不能參加");
    } catch (e) {
      setErr(failText(e));
    } finally {
      setBusy(false);
    }
  };

  const allOn = v.keys.length > 0 && v.keys.every((k) => free.has(k));
  const btn = v.ansAt ? "更新" : "送出";
  return (
    <div ref={box} id={"inv-" + v.roundId} className="scroll-mt-20">
      <Card className={focus ? "ring-2 ring-blue" : undefined}>
        <h3 className="mb-2 flex flex-wrap items-baseline gap-2 text-[17px] font-bold">
          {v.round || v.kind}
          <small className="text-sm font-normal text-mute">{[v.host, v.due && !quick ? IEP.fmtDate(v.due) + " 前" : ""].filter(Boolean).join("・")}</small>
          {quick ? (
            <Badge tone="info">時間已經訂好了</Badge>
          ) : allSet ? (
            <Badge tone="ok">時間已經排好了</Badge>
          ) : answered && more ? (
            <Badge tone="warn">新增了 {more} 個時段，請補填</Badge>
          ) : answered ? (
            <Badge tone="ok">已填</Badge>
          ) : past ? (
            <Badge tone="bad">已過期限</Badge>
          ) : (
            <Badge tone="warn">還沒填</Badge>
          )}
        </h3>
        {/* 已排定、要我出席的場次（2026-12 板橋：從「今天」點進來，只看到舊的表格） */}
        {(v.meets || []).length > 0 && (
          <ul className="mb-3 flex flex-col gap-1.5">
            {v.meets.map((m) => (
              <li key={m.id} className="rounded-[10px] border border-ok/30 bg-ok-l px-3 py-2 text-[15px]">
                已排定：<b>{m.label} {m.time}</b>
                {m.room ? "・" + m.room : ""}・{m.stu}
                {m.req ? "" : "（可以不出席）"}
              </li>
            ))}
          </ul>
        )}
        {quick ? (
          <p className="text-sm text-mute">這場會議的時間已經訂好了，不用填。</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {v.stu.map((s, i) => (
                <Badge key={i}>
                  {s.c}・{s.r.split("、")[0]}
                  {s.q ? "" : "（可以不出席）"}
                </Badge>
              ))}
            </div>
            {allSet && !show ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[15px]">時間已經排好了，不用再填。</p>
                <Button size="sm" tone="ghost" onClick={() => setShow(true)}>
                  看我填的時間
                </Button>
              </div>
            ) : (
              <>
                {v.ansAt && !more ? (
                  <div className="mb-3">
                    <Note tone="ok">
                      你已經填好了（{whenText(v.ansAt)}）。{past ? "" : "期限前都可以改：改好再按「更新」。"}
                    </Note>
                  </div>
                ) : !v.ansAt && v.done ? (
                  <div className="mb-3">
                    <Note tone="ok">
                      {v.done === "paper" ? "承辦已經幫你登錄好了（紙本），不用再填。" : "你已經用連結填好了，不用再填。"}
                      要改的話，請把你有空的節次全部點好，再按「送出」。
                    </Note>
                  </div>
                ) : null}
                <p className="mb-1 text-[15px] leading-relaxed">
                  請點你<b>有空</b>的節次（會變成綠色 ○）；<b>沒點的＝不能來</b>。點完按「{btn}」。
                </p>
                <p className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-mute">
                  <span>
                    <i className={cx(chip, "border-ok/40 bg-ok-l text-ok")}>○</i> 有空
                  </span>
                  <span>
                    <i className={cx(chip, "border-line2 bg-card")} /> 空白＝不能來
                  </span>
                  <span>
                    <i className={cx(chip, "border-line bg-sunk")}>—</i> 這節不用填
                  </span>
                  {more > 0 && (
                    <span>
                      <i className={cx(chip, "border-dashed border-[#c2410c] font-bold text-[#c2410c]")}>新</i> 後來加的時段
                    </span>
                  )}
                </p>
                <div className="mb-2 flex flex-wrap gap-2">
                  <Button size="sm" disabled={ro} onClick={() => setMany(v.keys, !allOn)}>
                    {allOn ? "全部清掉" : "全部都有空"}
                  </Button>
                </div>
                {/* 手機：一天一張卡、一節一顆大按鈕（2026-12 板橋：表格要左右滑，滑過去就不知道是哪一天；和公開填寫頁一樣的排法） */}
                <div className="flex flex-col gap-3 md:hidden">
                  {dates.map((d) => {
                    const day = v.ps.map((p) => d + "|" + p.id).filter((k) => keys.has(k));
                    if (!day.length) return null;
                    const dayOn = day.every((k) => free.has(k));
                    return (
                      <section key={d} className="rounded-xl border border-line p-3">
                        <div className="mb-2 flex items-center gap-2">
                          <b className="text-[16px]">{IEP.fmtDate(d)}</b>
                          <span className="grow" />
                          <Button size="sm" disabled={ro} onClick={() => setMany(day, !dayOn)}>
                            {dayOn ? "整天清掉" : "整天有空"}
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {v.ps
                            .filter((p) => keys.has(d + "|" + p.id))
                            .map((p) => {
                              const k = d + "|" + p.id;
                              const on = free.has(k);
                              const nw = more > 0 && !seen.has(k);
                              return (
                                <button
                                  key={k}
                                  type="button"
                                  aria-pressed={on}
                                  disabled={ro}
                                  onClick={() => setMany([k], !on)}
                                  className={cx(
                                    "min-h-14 rounded-lg border-2 px-2 py-1 text-left text-[15px] leading-tight disabled:opacity-60",
                                    on ? "border-ok bg-ok-l text-ok" : nw ? "border-dashed border-[#c2410c]" : "border-line2 bg-card",
                                  )}
                                >
                                  <b>{on ? "○ " : ""}{p.n}</b>
                                  {nw && !on ? <b className="ml-1 text-[#c2410c]">新</b> : null}
                                  {p.t ? <small className="block text-[12px] opacity-80">{p.t}</small> : null}
                                  <small className="block text-[12px]">{on ? "有空" : "不能來（點一下改成有空）"}</small>
                                </button>
                              );
                            })}
                        </div>
                      </section>
                    );
                  })}
                </div>
                <div className="hidden overflow-x-auto md:block">
                  <table className="iepans iepme">
                    <thead>
                      <tr>
                        <th style={stick}>日期</th>
                        {v.ps.map((p) => (
                          <th key={p.id}>
                            {p.n}
                            {p.t ? <small className="block text-[11px] font-normal">{p.t}</small> : null}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {dates.map((d) => {
                        const day = v.ps.map((p) => d + "|" + p.id).filter((k) => keys.has(k));
                        const dayOn = day.length > 0 && day.every((k) => free.has(k));
                        return (
                          <tr key={d}>
                            <th style={stick}>
                              <div>{IEP.fmtDate(d)}</div>
                              <button type="button" className="mt-0.5 min-h-7 text-xs font-normal text-blue underline disabled:opacity-50" disabled={ro} onClick={() => setMany(day, !dayOn)}>
                                {dayOn ? "整天清掉" : "整天有空"}
                              </button>
                            </th>
                            {v.ps.map((p) => {
                              const k = d + "|" + p.id;
                              if (!keys.has(k))
                                return (
                                  <td key={k} className="text-mute" style={{ background: "var(--sunk)" }} title="這節不用填">
                                    —
                                  </td>
                                );
                              const on = free.has(k);
                              const nw = more > 0 && !seen.has(k);
                              return (
                                <td key={k}>
                                  <button
                                    type="button"
                                    className={cx("c", on ? "y" : "", nw && "nw")}
                                    aria-pressed={on}
                                    aria-label={IEP.fmtDate(d) + p.n + (on ? "有空" : "不能來") + (nw ? "（新加的時段）" : "")}
                                    title={nw ? "新加的時段" : undefined}
                                    disabled={ro}
                                    onClick={() => setMany([k], !on)}
                                  >
                                    {on ? "○" : nw ? "新" : ""}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Input className="min-w-0 flex-1" placeholder="備註（例：可以調課）" aria-label="備註" value={note} disabled={ro} onChange={(e) => setNote(e.target.value)} />
                  <Button tone="primary" disabled={ro || busy} onClick={send}>
                    {busy ? "送出中…" : btn}
                  </Button>
                </div>
                <div aria-live="polite" className="mt-2 text-sm">
                  {err ? (
                    <p className="font-medium text-bad">{err}</p>
                  ) : dirty ? (
                    <p className="font-medium text-warn">
                      已選 {free.size} 節有空，還沒送出：記得按「{btn}」。
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

/* ───── 填空堂 ───── */
function Inv({ focus, onDirty }: { focus: string; onDirty(id: string, d: boolean): void }) {
  const x = useNx();
  const today = ymd(new Date());
  const mine = Object.values(x.data!.records.iepInvite).filter((v) => v.teacherId === x.tid);
  // 還要填的在上面；時間都排好的、過期的、開完的會收到「已結束」（2026-12 板橋：九月的舊調查排在最上面）
  const isOpen = (v: IepInviteDoc) => (v.keys.length ? invOpen(v, today) : (v.meets || []).some((m) => m.at.slice(0, 10) >= today));
  const byDue = (a: IepInviteDoc, b: IepInviteDoc) => String(a.due || "~").localeCompare(String(b.due || "~"));
  const open = mine.filter(isOpen).sort((a, b) => +invAnswered(a) - +invAnswered(b) || byDue(a, b));
  const done = mine.filter((v) => !isOpen(v)).sort((a, b) => byDue(b, a));
  const [showDone, setShowDone] = useState(() => done.some((v) => v.roundId === focus));
  const card = (v: IepInviteDoc) => <InvCard key={v.roundId + v.teacherId + (v.ansAt || 0)} v={v} focus={v.roundId === focus} onDirty={onDirty} />;
  if (!mine.length) return <Empty>目前沒有要填的會議時間。別的老師或特教組邀請你開 IEP 會議時，會出現在這裡。</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">別人（或你自己）開的 IEP 會議時間調查：點你有空的節次，按「送出」。排好時間後，會議也會列在這裡和「今天」。</p>
      {open.length ? open.map(card) : <p className="text-[15px]">目前沒有要填的會議時間。</p>}
      {done.length > 0 && (
        <>
          <div>
            <Button size="sm" tone="ghost" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
              {showDone ? "▾" : "▸"} 已結束（{done.length}）
            </Button>
          </div>
          {showDone && done.map(card)}
        </>
      )}
    </div>
  );
}

/* ───── 頁面 ───── */
function MyIep() {
  const x = useNx();
  const q = useQuery();
  const router = useRouter();
  const t0 = q.get("tab");
  const D = x.D!;
  // 有個管的學生、或開過調查／直接開會，才有「我開的調查」「直接開會」
  const host = IEP.mineStu(D, x.tid).length > 0 || IEP.ownRounds(D, x.tid).length > 0;
  const owed = owedInvites(x.data!.records.iepInvite, x.tid, ymd(new Date())).length;
  const tabs: [Tab, string][] = [["inv", "填空堂" + (owed ? "（" + owed + "）" : "")]];
  if (host)
    tabs.push(["survey", "我開的調查"], ["quick", "直接開會"]);
  const [tabState, setTabState] = useState<Tab>(t0 === "plan" ? "survey" : (t0 as Tab) || "inv");
  const tab: Tab = host ? tabState : "inv";
  const [jump] = useState(t0 === "plan" ? "iepPlan" : "");
  const [pick, setPick] = useState(q.get("r") || "");
  // 填空堂點了還沒送出的卡片
  const dirty = useRef(new Set<string>());
  const onDirty = useCallback((id: string, d: boolean) => {
    if (d) dirty.current.add(id);
    else dirty.current.delete(id);
  }, []);
  const isDirty = useCallback(() => dirty.current.size > 0, []);
  useLeaveGuard(isDirty);
  const setTab = (t: Tab) => {
    if (t !== tab && isDirty() && !confirm(LEAVE)) return;
    setTabState(t);
    router.replace("/me/iep/?tab=" + t + (pick && t === "survey" ? "&r=" + encodeURIComponent(pick) : ""), { scroll: false });
  };
  return (
    <div>
      <h1 className="no-print mb-4 text-[1.75rem] font-bold tracking-[-0.02em]">我的 IEP</h1>
      {tabs.length > 1 ? (
        <div className="no-print mb-5">
          <Seg<Tab> label="分頁" value={tab} options={tabs} onChange={setTab} />
        </div>
      ) : (
        (t0 === "survey" || t0 === "quick" || t0 === "plan") && (
          <div className="no-print mb-5">
            <Note>你不是任何學生的個管，不用開調查；別人邀請你的會議在下面的「填空堂」。</Note>
          </div>
        )
      )}
      {tab === "inv" && <Inv focus={t0 === "inv" ? pick : ""} onDirty={onDirty} />}
      {tab === "survey" && <Surveys pick={pick} setPick={setPick} jump={jump} />}
      {tab === "quick" && <Quick pick={t0 === "quick" ? pick : ""} />}
    </div>
  );
}

export default function IepPage() {
  return (
    <TeacherShell title="我的 IEP">
      <MyIep />
    </TeacherShell>
  );
}
