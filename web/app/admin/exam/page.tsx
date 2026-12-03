"use client";
/* 管理者「段考」（舊版 exam.html）：① 名單與服務 ② 考程與教室 ③ 排考場 ④ 輸出（服務表、動線、監考、交卷名單、補考名單、通知單）＋ 查考場。
   一個學期可以有好幾份段考（例：第2次段考、9年級第1次複習考）：網址 ?eid=（沒有就用上次看的、再沒有就用還沒考完的最先那一份）；
   新增（可以從這一份複製考程、教室、監考老師；選年級；服務從 IEP 帶入或空白；這次不用的服務）、改名（名稱欄）、切換、刪除。
   步驟放在網址 ?step=（今天的待辦可以直接連到某一步）；輸出的種類 ?o=。資料：exam/{eid}（＋private、placements、seats），見 components/exam/useExam.tsx。
   過渡期（native 沒有 'exam'）只能看。 */
import { Plus, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AdminShell, useAdmin } from "@/components/AdminShell";
import { RoBanner } from "@/components/admin/common";
import { BoardStep } from "@/components/exam/BoardStep";
import { FindStep } from "@/components/exam/FindStep";
import { OutStep } from "@/components/exam/OutStep";
import { SetStep, SVN } from "@/components/exam/SetStep";
import { StuStep } from "@/components/exam/StuStep";
import { ExamProvider, examHref, useExam } from "@/components/exam/useExam";
import { Dialog } from "@/components/sched/common";
import { failText, toast } from "@/components/Toast";
import { Button, Input, Select, cx } from "@/components/ui";
import { firebase } from "@/lib/firebase";
import { applyOps } from "@/lib/nx/apply";
import { GN, SV } from "@/lib/nx/examCore";
import { currentExam, deleteExamOps, examList, examName, examOps, newExam, newExamId, type ExamInfo } from "@/lib/nx/examData";
import { dropViews, regOf } from "@/lib/nx/examView";
import { useQuery } from "@/lib/nx/hooks";
import "@/components/exam/exam.css";

const STEPS: [string, string][] = [
  ["stu", "名單與服務"],
  ["set", "考程與教室"],
  ["board", "排考場"],
  ["out", "輸出"],
];
const NEXT: Record<string, [string, string]> = { stu: ["set", "下一步：考程與教室"], set: ["board", "下一步：排考場"], board: ["out", "下一步：輸出"] };
const LS = "rc-exam-eid";
const span = (x: ExamInfo) => (x.dates.length ? x.dates[0] + (x.dates.length > 1 ? "～" + x.dates[x.dates.length - 1] : "") : "");

function Exam({ list }: { list: ExamInfo[] }) {
  const q = useQuery();
  const router = useRouter();
  const { E, eid, href, canEdit, edit, busy, saving } = useExam();
  const [dlg, setDlg] = useState<"" | "new" | "del">("");
  const s0 = q.get("step");
  const step = s0 === "find" || STEPS.some((s) => s[0] === s0) ? s0! : !E.students.length || !E.sessions.length ? "stu" : "board";
  const opts = list.some((x) => x.eid === eid) ? list : [...list, { eid, title: E.title, dates: [], first: null, last: null }];
  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col">
          <h1 className="text-[1.75rem] leading-tight font-bold tracking-[-0.02em]">段考</h1>
          <input
            aria-label="段考名稱"
            placeholder="段考名稱，例：115-1 第2次段考"
            className="mt-0.5 -ml-2.5 h-9 w-[min(460px,100%)] rounded-[10px] border border-transparent bg-transparent px-2.5 text-[15px] text-mute hover:border-line2 focus:bg-card focus:text-ink"
            defaultValue={E.title}
            key={eid + "|" + E.title}
            disabled={!canEdit}
            onBlur={(e) => e.target.value !== E.title && edit((d) => void (d.title = e.target.value))}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="選段考" className="min-h-9 max-w-[min(360px,100%)] py-0 text-sm" value={eid} onChange={(e) => router.push(examHref(e.target.value, s0 ? "step=" + s0 : ""))}>
            {opts.map((x) => (
              <option key={x.eid} value={x.eid}>
                {examName(x)}
                {span(x) ? "（" + span(x) + "）" : ""}
              </option>
            ))}
          </Select>
          {canEdit && (
            <Button size="sm" onClick={() => setDlg("new")}>
              <Plus size={15} />
              新增段考
            </Button>
          )}
          {canEdit && list.length > 1 && (
            <Button size="sm" tone="danger" disabled={saving} onClick={() => setDlg("del")}>
              <Trash2 size={15} />
              刪除
            </Button>
          )}
          <span className="text-sm text-mute">{saving ? "儲存中…" : ""}</span>
        </div>
      </div>
      {!canEdit && <RoBanner what="段考" hash="#exam" />}
      <nav aria-label="段考步驟" className="no-print mb-5 flex items-center gap-0.5 overflow-x-auto rounded-full bg-sunk p-1 [scrollbar-width:none]">
        {STEPS.map(([k, n], j) => (
          <Link
            key={k}
            href={href("step=" + k)}
            aria-current={k === step ? "step" : undefined}
            className={cx("flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] whitespace-nowrap", k === step ? "bg-card font-bold text-ink shadow-[0_1px_3px_rgba(31,36,48,0.1)]" : "text-ink2 hover:text-ink")}
          >
            <span className="text-[13px] font-bold tracking-[.08em] text-red">0{j + 1}</span>
            {n}
          </Link>
        ))}
        <span className="min-w-3 grow" />
        <Link
          href={href("step=find")}
          aria-current={step === "find" ? "step" : undefined}
          className={cx("flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] whitespace-nowrap", step === "find" ? "bg-card font-bold text-ink shadow-[0_1px_3px_rgba(31,36,48,0.1)]" : "text-mute hover:text-ink")}
        >
          <Search size={16} />
          查考場
        </Link>
      </nav>
      <div key={step}>{step === "stu" ? <StuStep /> : step === "set" ? <SetStep /> : step === "out" ? <OutStep /> : step === "find" ? <FindStep /> : <BoardStep />}</div>
      {NEXT[step] && (
        <div className="no-print mt-6 flex justify-end">
          <Link href={href("step=" + NEXT[step][0])} className="inline-flex min-h-10 items-center rounded-full border border-line2 bg-card px-4 hover:bg-hover">
            {NEXT[step][1]}
          </Link>
        </div>
      )}
      {busy && <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-bg/80 text-lg">{busy}</div>}
      {dlg === "new" && <NewExam onClose={() => setDlg("")} />}
      {dlg === "del" && <DelExam list={list} onClose={() => setDlg("")} />}
    </div>
  );
}

function NewExam({ onClose }: { onClose: () => void }) {
  const { repo, R, D: roster, revs } = useAdmin();
  const { E } = useExam();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [copy, setCopy] = useState({ sessions: true, rooms: true, proctors: true });
  const [gs, setGs] = useState<number[]>([7, 8, 9]);
  const [svc, setSvc] = useState<"roster" | "none">("roster");
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const from = examName(E);
  const chip = (on: boolean) => cx("inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[15px]", on ? "border-acc bg-acc-l" : "border-line2 bg-card");
  const make = () => {
    if (!title.trim()) return toast("請填段考名稱");
    if (!gs.length) return toast("至少要有一個年級");
    setBusy(true);
    // 先讓畫面畫出「建立中」，再排列（和自動排列一樣在這個執行緒）
    setTimeout(async () => {
      try {
        const N = newExam(roster, { title: title.trim(), from: E, ...copy, grades: gs.length === 3 ? [] : gs, svc, svcOff: off });
        const id = newExamId(R);
        await applyOps(repo, examOps(R, N, null, id), revs, { chunk: 100 });
        toast("已新增「" + title.trim() + "」");
        onClose();
        router.push(examHref(id, "step=" + (N.sessions.length ? "board" : "set")));
      } catch (e) {
        toast(failText(e));
        setBusy(false);
      }
    }, 30);
  };
  return (
    <Dialog
      title="新增段考"
      onClose={onClose}
      foot={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button tone="primary" disabled={busy} onClick={make}>
            {busy ? "建立中…" : "建立"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm text-mute">名稱</span>
          <Input value={title} placeholder="例：9年級第1次複習考" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-mute">從「{from}」複製</span>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["sessions", "考試節次"],
                ["rooms", "教室"],
                ["proctors", "監考老師"],
              ] as const
            ).map(([k, n]) => (
              <label key={k} className={chip(copy[k])}>
                <input type="checkbox" checked={copy[k]} onChange={(e) => setCopy({ ...copy, [k]: e.target.checked })} />
                {n}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-mute">考試的年級（名冊只帶入這幾個年級的學生）</span>
          <div className="flex flex-wrap gap-2">
            {[7, 8, 9].map((g) => (
              <label key={g} className={chip(gs.includes(g))}>
                <input type="checkbox" checked={gs.includes(g)} onChange={(e) => setGs(e.target.checked ? [...gs, g].sort() : gs.filter((y) => y !== g))} />
                {GN[g]}年級
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-mute">服務</span>
          <div className="flex flex-wrap gap-2">
            <label className={chip(svc === "roster")}>
              <input type="radio" name="svc" checked={svc === "roster"} onChange={() => setSvc("roster")} />
              從個案的 IEP 帶入
            </label>
            <label className={chip(svc === "none")}>
              <input type="radio" name="svc" checked={svc === "none"} onChange={() => setSvc("none")} />
              先空白，自己填
            </label>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-mute">這次不用的服務（學生的服務不會改）</span>
          <div className="flex flex-wrap gap-2">
            {SV.map((v) => (
              <label key={v.id} className={chip(off.includes(v.id))}>
                <input type="checkbox" checked={off.includes(v.id)} onChange={(e) => setOff(e.target.checked ? [...off, v.id] : off.filter((y) => y !== v.id))} />
                {SVN[v.id]}
              </label>
            ))}
          </div>
        </div>
        <p className="text-sm text-mute">「{from}」不會改動。</p>
      </div>
    </Dialog>
  );
}

function DelExam({ list, onClose }: { list: ExamInfo[]; onClose: () => void }) {
  const { repo, R, revs } = useAdmin();
  const { E, eid } = useExam();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const fb = repo.kind === "firestore" ? firebase() : null;
      if (fb) await dropViews(fb.db, regOf(R.examPrivate[eid + "/view"]));
      await applyOps(repo, deleteExamOps(R, eid), revs, { chunk: 100 });
      toast("已刪除「" + examName(E) + "」");
      const next = list.filter((x) => x.eid !== eid);
      onClose();
      router.replace(examHref(currentExam(next)));
    } catch (e) {
      toast(failText(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="刪除段考"
      onClose={onClose}
      foot={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button tone="danger" disabled={busy} onClick={run}>
            {busy ? "刪除中…" : "刪除"}
          </Button>
        </>
      }
    >
      <p>
        刪除「<b>{examName(E)}</b>」：考程、名單、排法、監考、交卷勾選、通知單、查考場連結都會刪掉，不能復原。
      </p>
    </Dialog>
  );
}

function ExamRoot() {
  const { R } = useAdmin();
  const q = useQuery();
  const list = useMemo(() => examList(R), [R]);
  const want = q.get("eid") || "";
  const [stored] = useState(() => {
    try {
      return localStorage.getItem(LS) || "";
    } catch {
      return "";
    }
  });
  const has = (id: string) => list.some((x) => x.eid === id);
  const eid = has(want) ? want : has(stored) ? stored : currentExam(list);
  useEffect(() => {
    try {
      localStorage.setItem(LS, eid);
    } catch {
      /* 無痕視窗 */
    }
  }, [eid]);
  return (
    <ExamProvider key={eid} eid={eid}>
      <Exam list={list} />
    </ExamProvider>
  );
}

export default function ExamPage() {
  return (
    <AdminShell title="段考">
      <ExamRoot />
    </AdminShell>
  );
}
