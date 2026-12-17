"use client";
/* 直接開會（舊版 iep.js vQuick）：已經知道時間，選學生、日期時間地點，建立這場會議（帶入出席名單）、印開會通知。
   老師端只列自己個管的學生；管理者端（tid=''）全部，承辦寫「特教組」。和舊版一樣的開會通知（lib/nx/iepPrint.ts noticesHtml）。
   建立之後在會議卡片裡改日期、時間、地點（不要再建一場）；同一位學生已經有還沒開的會，先問要改原本那場還是另外新增；
   週末、國定假日、學校放假日、學期外先問一次（2026-12 板橋）。 */
import { Printer, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/components/Toast";
import { Button, Card, Input, Note, Select, SectionTitle } from "@/components/ui";
import { IEP, type Round } from "@/lib/iep";
import { normTime } from "@/lib/nx/iepTime";
import { blankSlipsHtml, hasParents, noticesHtml, type PrintOpt } from "@/lib/nx/iepPrint";
import { dayIssue } from "@/lib/nx/iepSync";
import { ymd } from "@/lib/nx/today";
import type { RcData } from "@/lib/types";
import { PeopleEditor } from "./PeopleEditor";
import { NoticeOpts, usePer } from "./RoundPage";
import { Problems } from "@/components/Problems";
import { quickApply, quickProblems, quickSuggest, type QuickOpt } from "@/lib/nx/iepPlan";
import { useIep, useIepSource } from "./useIep";

/* ───── 日期、時間的小工具 ───── */
/** 表單上的時間 → 節次 id 或自訂時間（15:10-16:00）；不對回傳原因 */
function timeOf(p: string, pt: string): { p: string; err: string } {
  // 全形冒號、空白、各種橫線都接受（2026-12-17：15：10-16：00 存不進去）
  const v = p === "*" ? normTime(pt) : p;
  if (p === "*" && !v) return { p: "", err: pt.trim() ? "時間寫成 15:10-16:00" : "請打時間" };
  if (!v) return { p: "", err: "請選時間" };
  return { p: v, err: "" };
}
/** 不是上課日：問一次要不要照開（要換日期按取消） */
function dayOk(D: RcData, date: string): boolean {
  const why = dayIssue(D, date);
  return !why || confirm(IEP.fmtDate(date) + "：" + why + "，不是上課日。\n\n確定要在這天開會嗎？\n（要換日期請按「取消」）");
}
/** 日期欄旁邊：星期幾、不是上課日的原因 */
function DayHint({ D, date }: { D: RcData; date: string }) {
  if (!date) return null;
  const why = dayIssue(D, date);
  return <small className={why ? "text-sm font-medium text-warn" : "text-sm text-mute"}>{IEP.fmtDate(date) + (why ? "・" + why + "（不是上課日）" : "")}</small>;
}
/** 節次（或自訂時間） */
function TimeFields({ D, p, pt, set }: { D: RcData; p: string; pt: string; set(p: string, pt: string): void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Select aria-label="時間" value={p} onChange={(e) => set(e.target.value, pt)}>
        <option value="">（選擇）</option>
        {D.periods.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name} {x.start}–{x.end}
          </option>
        ))}
        <option value="*">自訂時間</option>
      </Select>
      {p === "*" && <Input className="w-36" aria-label="自訂時間" placeholder="15:10-16:00" value={pt} onChange={(e) => set(p, e.target.value)} />}
    </div>
  );
}
/** 一場直接開會的日期、時間、地點（最近的會、確認框用） */
function whenOf(D: RcData, R: Round): string {
  const at = R.meets[0]?.at;
  if (!at) return "";
  const f = IEP.slotInfo(D, at);
  return f.label + " " + f.time + (R.meets[0].room ? "・" + R.meets[0].room : "");
}

/* ───── 改這場會議的日期、時間、地點（2026-12 板橋：建立之後沒地方改，只好再建一場） ───── */
function QuickEdit({ D, R }: { D: RcData; R: Round }) {
  const io = useIep();
  const m = R.meets[0];
  const [d0, p0] = m?.at ? IEP.splitKey(m.at) : ["", ""];
  const reg = D.periods.some((p) => p.id === p0);
  const [f, setF] = useState({ date: d0, p: reg ? p0 : p0 ? "*" : "", pt: reg ? "" : p0, room: m?.room || "" });
  const [busy, setBusy] = useState(false);
  if (!m) return null;
  const t = timeOf(f.p, f.pt);
  const k = !t.err && f.date ? IEP.key(f.date, t.p) : "";
  const changed = k !== (m.at || "") || f.room.trim() !== (m.room || "");
  const save = async () => {
    if (busy) return;
    if (!f.date) return toast("請選日期");
    if (t.err) return toast(t.err);
    if (f.date !== d0 && !dayOk(D, f.date)) return;
    const room = f.room.trim();
    setBusy(true);
    const ok = await io.edit(R.id, (_, r) => {
      quickApply(r, k);
      r.place = room;
      r.rooms = room ? [room] : [];
      if (r.meets[0]) r.meets[0].room = room;
    });
    setBusy(false);
    if (ok) toast("已改好：" + IEP.slotInfo(D, k).label + "。出席的老師在「今天」會看到新的時間");
  };
  return (
    <div className="mb-4 rounded-2xl border border-line2 bg-card p-3">
      <p className="mb-2 text-sm text-mute">時間或地點要改，直接在這裡改，按「存檔」（不要在上面再建立一場）。</p>
      <div className="grid max-w-[720px] grid-cols-1 items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr]">
        <span className="text-[13px] text-mute">日期</span>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" aria-label="日期" value={f.date} disabled={io.ro} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <DayHint D={D} date={f.date} />
        </div>
        <span className="text-[13px] text-mute">時間</span>
        <TimeFields D={D} p={f.p} pt={f.pt} set={(p, pt) => setF({ ...f, p, pt })} />
        <span className="text-[13px] text-mute">地點</span>
        <Input placeholder="會議室" aria-label="地點" value={f.room} disabled={io.ro} onChange={(e) => setF({ ...f, room: e.target.value })} />
      </div>
      <Button className="mt-3" tone={changed ? "primary" : "default"} disabled={io.ro || busy || !changed} onClick={save}>
        {busy ? "存檔中…" : "存檔"}
      </Button>
    </div>
  );
}

/* ───── 這個時間誰不能來、一鍵建議別的時段 ───── */
function QuickCheck({ D, R }: { D: RcData; R: Round }) {
  const io = useIep();
  const probs = useMemo(() => quickProblems(D, R, io.busyOf(D, R)), [D, R, io]);
  const [opts, setOpts] = useState<QuickOpt[] | null>(null);
  if (!R.meets[0]?.at) return null;
  // 不是上課日：沒有大家的課表可以比對，不要顯示綠色的「都有空」
  const date = IEP.splitKey(R.meets[0].at)[0];
  const why = dayIssue(D, date);
  if (why)
    return (
      <div className="mb-3">
        <Note tone="warn">
          {IEP.fmtDate(date)} 是{why}，不是上課日，系統沒有大家的課表可以比對。請自己確認出席的人能不能來。
        </Note>
      </div>
    );
  return (
    <div className="mb-3">
      <Problems list={probs} ok="出席的人這個時間都有空">
        {probs.length > 0 && (
          <Button size="sm" disabled={io.ro} onClick={() => setOpts(quickSuggest(D, R, 3, io.ctx))} title="兩週內必要的人都有空、地點沒被用的時段；原班是主科的排後面">
            建議時段
          </Button>
        )}
        {probs.length > 0 && <span className="text-sm text-mute">（找兩週內必要的人都有空、地點沒被用的時段）</span>}
      </Problems>
      {opts && (
        <div className="rounded-2xl border border-line2 bg-card p-3">
          {opts.length ? (
            <ul className="flex flex-col gap-2">
              {opts.map((o) => (
                <li key={o.k} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <b>{o.label}</b> <small className="text-mute">{o.time}</small>
                    <small className={o.ok ? "block text-mute" : "block text-bad"}>{o.why}</small>
                  </span>
                  <Button
                    size="sm"
                    disabled={io.ro}
                    onClick={() =>
                      void io.edit(R.id, (_, r) => quickApply(r, o.k)).then((ok) => ok && (setOpts(null), toast("已改到 " + o.label)))
                    }
                  >
                    改成這個
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-mute">兩週內找不到大家都有空的時段</p>
          )}
          <div className="mt-2 flex justify-end">
            <Button size="sm" tone="ghost" onClick={() => setOpts(null)}>
              關閉
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───── 開會通知（直接開會） ───── */
function Notices({ D, R, admin }: { D: RcData; R: Round; admin: boolean }) {
  // 有家長出席就預設連家長的通知一起印（2026-12 板橋：家長的那張常漏印）
  const [o, setO] = useState<Omit<PrintOpt, "host" | "per">>(() => ({ nm: "cut", priv: "full", all: hasParents(R) }));
  const [per, setPer] = usePer();
  const fixed = R.meets.filter((m) => m.at);
  const [blank, setBlank] = useState(false);
  const host = IEP.hostLabel(D, R) || (admin ? "特教組" : "");
  return (
    <>
      <SectionTitle no={2} className="no-print mt-8">
        開會通知
      </SectionTitle>
      {!fixed.length ? (
        <p className="text-sm text-mute">排好時間才能印通知</p>
      ) : (
        <>
          <div className="mb-4">
            <NoticeOpts R={R} o={o} setO={setO} per={per} setPer={setPer}>
              <Button onClick={() => window.print()}>
                <Printer size={16} />
                印出
              </Button>
              <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
                <input type="checkbox" className="size-4" checked={blank} onChange={(e) => setBlank(e.target.checked)} />
                印空白的（手寫用）
              </label>
            </NoticeOpts>
          </div>
          <div id="outArea" dangerouslySetInnerHTML={{ __html: blank ? blankSlipsHtml(D, { per, host, kind: R.kind }) : noticesHtml(D, R, { ...o, per, host }) }} />
        </>
      )}
    </>
  );
}

/* ───── 直接開會 ───── */
export function Quick({ pick = "" }: { pick?: string }) {
  const x = useIepSource();
  const io = useIep();
  const D = x.D;
  const qs = IEP.ownRounds(D, x.tid, 1);
  const blank = { sid: "", kind: IEP.KINDS[0], date: "", p: "", pt: "", room: "" };
  const [q, setQ] = useState(blank);
  const [open, setOpen] = useState(pick);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const R = qs.find((r) => r.id === open) || null;
  const S = IEP.mineStu(D, x.tid)
    .slice()
    .sort((a, b) => String(a.cls).localeCompare(String(b.cls)) || (+a.seat || 0) - (+b.seat || 0));
  // 打開一場（剛建立的、從「最近的會」或「今天」點進來的）：捲到那張卡片（手機上卡片在表單下面，看不到）
  const shown = !!R;
  useEffect(() => {
    if (open && shown) document.getElementById("quick-open")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [open, shown]);
  const go = async () => {
    if (busyRef.current) return;
    if (!q.sid || !q.date) return toast("請選學生和日期");
    const t = timeOf(q.p, q.pt);
    if (t.err) return toast(t.err);
    // 同一位學生已經有還沒開的直接開會：先問要改原本那場還是另外新增（2026-12 板橋：改了日期再按一次，變成兩場）
    const today = ymd(new Date());
    const same = qs.filter((r) => r.meets[0]?.s === q.sid && (!r.meets[0]?.at || r.meets[0].at.slice(0, 10) >= today)).pop();
    if (same) {
      const w = whenOf(D, same);
      if (!confirm((same.name || "這位學生") + " 已經有一場還沒開的會" + (w ? "（" + w + "）" : "") + "。\n\n要另外再開一場：按「確定」。\n要改原本那場的時間地點：按「取消」，會打開原本那場。")) {
        setOpen(same.id);
        return;
      }
    }
    if (!dayOk(D, q.date)) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await io.create((d) => {
        const s = IEP.stuOf(d, q.sid);
        if (!s || (x.tid && s.caseMgr !== x.tid)) {
          toast("只能替自己個管的學生開會");
          return null;
        }
        const n = IEP.quickMeet(d, { sid: q.sid, date: q.date, p: t.p, room: q.room.trim(), kind: q.kind, host: x.tid });
        if (n) n.inv = 1; // 排定的場次告訴出席老師（今天頁的「要開的會」）
        return n;
      });
      if (r) {
        setOpen(r.id);
        setQ({ ...blank, kind: q.kind });
        toast("已建立。出席的老師登入後，在「今天」的「要開的會」看得到");
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <Card className="no-print">
        <p className="mb-3 text-sm text-mute">已經知道開會時間：選學生、日期、時間、地點，按「建立這場會議」。建立之後可以在下面改時間地點、調整出席名單、印開會通知。</p>
        <div className="grid max-w-[720px] grid-cols-1 items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr]">
          <span className="text-[13px] text-mute">學生</span>
          <Select value={q.sid} onChange={(e) => setQ({ ...q, sid: e.target.value })}>
            <option value="">（選擇）</option>
            {S.map((s) => (
              <option key={s.id} value={s.id}>
                {IEP.stuLabel(s)}
              </option>
            ))}
          </Select>
          <span className="text-[13px] text-mute">會議</span>
          <Select value={q.kind} onChange={(e) => setQ({ ...q, kind: e.target.value })}>
            {IEP.KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </Select>
          <span className="text-[13px] text-mute">日期</span>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="日期" value={q.date} onChange={(e) => setQ({ ...q, date: e.target.value })} />
            <DayHint D={D} date={q.date} />
          </div>
          <span className="text-[13px] text-mute">時間</span>
          <TimeFields D={D} p={q.p} pt={q.pt} set={(p, pt) => setQ({ ...q, p, pt })} />
          <span className="text-[13px] text-mute">地點</span>
          <Input placeholder="會議室" aria-label="地點" value={q.room} onChange={(e) => setQ({ ...q, room: e.target.value })} />
        </div>
        <Button tone="primary" className="mt-3" disabled={!S.length || io.ro || busy} onClick={go}>
          {busy ? "建立中…" : "建立這場會議"}
        </Button>
        {!S.length && <p className="mt-2 text-sm text-mute">你還沒有個管的學生，不能開會。</p>}
      </Card>
      {R && (
        <div id="quick-open" className="scroll-mt-20">
          <Card className="no-print mt-4" title={<>{R.name} <small className="text-sm font-normal text-mute">{whenOf(D, R)}</small></>}>
            <QuickEdit key={R.id + "|" + (R.meets[0]?.at || "") + "|" + (R.meets[0]?.room || "")} D={D} R={R} />
            <QuickCheck D={D} R={R} />
            {R.meets[0] && (
              <PeopleEditor
                D={D}
                R={R}
                m={R.meets[0]}
                ro={io.ro}
                edit={(fn) =>
                  void io.edit(R.id, (d, r) => (r.meets[0] ? fn(d, r, r.meets[0]) : false))
                }
              />
            )}
          </Card>
          <Notices key={R.id} D={D} R={R} admin={x.admin} />
        </div>
      )}
      {qs.length > 0 && (
        <div className="no-print">
          <SectionTitle no={1} className="mt-8">
            最近的會
          </SectionTitle>
          <ul className="flex flex-col gap-2">
            {qs
              .slice()
              .reverse()
              .slice(0, 20)
              .map((r) => (
                <li key={r.id} className="flex min-h-12 items-center gap-2 rounded-2xl border border-line bg-card px-4 py-2">
                  <span className="min-w-0 flex-1">
                    {r.name}
                    <small className="ml-2 text-mute">{whenOf(D, r)}</small>
                  </span>
                  <Button size="sm" onClick={() => setOpen(r.id)}>
                    開啟
                  </Button>
                  <Button size="sm" tone="ghost" aria-label="刪除" onClick={() => confirm("刪除這場會議的通知資料？") && io.remove(r.id).then((ok) => ok && open === r.id && setOpen(""))}>
                    <Trash2 size={15} />
                  </Button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </>
  );
}
