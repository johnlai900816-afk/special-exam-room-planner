"use client";
/* 「規則」頁（§9h）：排課規則、考場規則兩個分頁。每一條編號、白話；可調整的文字由目前的設定產生（lib/nx/rules.ts）。
   - 管理者／編輯：可調整的規則旁邊直接改（或連到負責的頁面）→ 下面「預覽」列出改前改後、目前的課表／考場多了少了幾個衝突 →「套用」才寫入，
     每次套用記一筆異動紀錄（誰、何時、哪幾條、手動或 AI），可以一鍵復原。
   - 用文字改規則（接上 Gemini 才有）：只送規則清單和可以改的設定（白名單），回來的變更一律再檢查；系統固定的部分列成「改不了」，可以提出修改。
   - 老師：看規則；寫建議（可以先請 AI 整理成變更）、對系統固定的規則提出修改，都存成請求給管理者處理，不能直接改。
   - 檢視：只看。 */
import { Sparkles, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAiAsk, useAiReady } from "@/components/AiAsk";
import { failText, toast } from "@/components/Toast";
import { Badge, Button, Card, Input, Note, Select, SectionTitle, Seg, Textarea, cx } from "@/components/ui";
import { CORE } from "@/lib/core";
import { NX, type DiffOps } from "@/lib/legacy";
import type { TermRecords } from "@/lib/model";
import { examList, examName, loadExam } from "@/lib/nx/examData";
import { normalize } from "@/lib/nx/examOut";
import { defaultData, type ExamD } from "@/lib/nx/examCore";
import type { ReqStore, RuleReq } from "@/lib/nx/ruleReq";
import {
  applyExam,
  applySched,
  checkAi,
  examGet,
  examImpact,
  examKeys,
  examRules,
  planRuleChange,
  readLog,
  ruleOfKey,
  rulesAiRequest,
  schedGet,
  schedImpact,
  schedKeys,
  schedRules,
  undoChanges,
  valText,
  whenText,
  type Change,
  type Impact,
  type KeyDef,
  type LogEntry,
  type Rule,
  type Tab,
  type Val,
  type Who,
} from "@/lib/nx/rules";
import type { RcData } from "@/lib/types";

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export interface RulesProps {
  mode: "staff" | "teacher" | "viewer";
  D: RcData;
  R: TermRecords;
  who: Who;
  /** 管理者／編輯可以套用（過渡期等唯讀時 false） */
  canSched?: boolean;
  canExam?: boolean;
  /** 寫入（管理者端 useApply().run） */
  run?: (ops: DiffOps, done: string) => Promise<boolean>;
  reqs: ReqStore | null;
  tab: Tab;
  setTab(t: Tab): void;
}

/** 一份段考：管理者讀全部（和名冊對過）；老師、檢視只讀得到考程與教室 */
function examOf(R: TermRecords, D: RcData, eid: string, staff: boolean): ExamD | null {
  if (!R.exam[eid]) return null;
  if (staff) return loadExam(R, D, eid).E;
  const j = (NX.joinExam(R, eid).exam || {}) as Partial<ExamD>;
  const E = normalize(clone({ title: j.title || "", sessions: j.sessions || [], rooms: j.rooms || [] }), defaultData);
  E.settings = {};
  return E;
}

export function RulesView(p: RulesProps) {
  const exams = useMemo(() => examList(p.R), [p.R]);
  const [eid, setEid] = useState("");
  const cur = eid && p.R.exam[eid] ? eid : exams[0]?.eid || "";
  // 換分頁、換段考：待套用的修改清掉（整個重來）
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Seg
          label="規則"
          value={p.tab}
          options={[
            ["sched", "排課規則"],
            ["exam", "考場規則"],
          ]}
          onChange={(t) => p.setTab(t)}
        />
        {p.tab === "exam" && exams.length > 1 && (
          <Select aria-label="哪一份段考" className="min-h-9 max-w-full py-0 text-sm" value={cur} onChange={(e) => setEid(e.target.value)}>
            {exams.map((x) => (
              <option key={x.eid} value={x.eid}>
                {examName(x)}
              </option>
            ))}
          </Select>
        )}
      </div>
      <Body key={p.tab + "|" + cur} {...p} cur={cur} />
    </div>
  );
}

function Body(p: RulesProps & { cur: string }) {
  const { mode, D, R, tab, cur } = p;
  const staff = mode === "staff";
  const E = useMemo(() => (tab === "exam" && cur ? examOf(R, D, cur, staff) : null), [tab, cur, R, D, staff]);

  const rules: Rule[] = useMemo(
    () => (tab === "sched" ? schedRules(D, { staff }) : E ? examRules(E, { settings: staff, href: "/admin/exam/?eid=" + encodeURIComponent(cur) }) : []),
    [tab, D, E, staff, cur],
  );
  const defs: KeyDef[] = useMemo(() => (tab === "sched" ? schedKeys(D) : E && staff ? examKeys(E) : []), [tab, D, E, staff]);
  const get = useMemo(() => (tab === "sched" ? (k: string) => schedGet(D, k) : (k: string) => examGet(E!, k)), [tab, D, E]);
  const canApply = staff && !!p.run && (tab === "sched" ? !!p.canSched : !!p.canExam && !!E);

  // 待套用的修改（手動改的、AI 整理的、載入的建議）
  const [draft, setDraft] = useState<Record<string, Val>>({});
  const [ai, setAi] = useState<{ explain: string; bad: string[]; notPossible: { text: string; ruleNo: number }[] } | null>(null);
  const [via, setVia] = useState<LogEntry["via"]>("手動");
  const [reqId, setReqId] = useState("");
  const [said, setSaid] = useState("");
  const clear = () => {
    setDraft({});
    setAi(null);
    setVia("手動");
    setReqId("");
  };
  const changes: Change[] = useMemo(
    () =>
      Object.entries(draft)
        .filter(([k]) => defs.some((d) => d.key === k))
        .map(([k, v]) => ({ key: k, from: get(k), to: v, ruleNo: ruleOfKey(rules, k)?.no }))
        .filter((c) => c.from !== c.to),
    [draft, defs, get, rules],
  );
  const put = (k: string, v: Val) => setDraft((d) => ({ ...d, [k]: v }));

  const [reqList, setReqList] = useState<RuleReq[]>([]);
  useEffect(() => (p.reqs ? p.reqs.watch(setReqList, (e) => toast(failText(e))) : undefined), [p.reqs]);
  const addReq = async (r: Parameters<ReqStore["add"]>[0], msg: string) => {
    if (!p.reqs) return false;
    try {
      await p.reqs.add(r, p.who);
      toast(msg);
      return true;
    } catch (e) {
      toast(failText(e));
      return false;
    }
  };

  const apply = async (list: Change[], how: LogEntry["via"], o: { reqId?: string; undoOf?: string; eid?: string; tab?: Tab } = {}) => {
    if (!p.run) return false;
    let ops: DiffOps;
    try {
      ops = planRuleChange(R, { tab: o.tab || tab, eid: o.eid || cur, roster: D, changes: list, via: how, who: p.who, at: Date.now(), reqId: o.reqId, undoOf: o.undoOf }).ops;
    } catch (e) {
      toast(failText(e));
      return false;
    }
    const ok = await p.run(ops, how === "復原" ? "已復原" : "已套用 " + list.length + " 項");
    if (ok && o.reqId && p.reqs) await p.reqs.setStatus(o.reqId, "done", p.who).catch(() => undefined);
    return ok;
  };

  return (
    <div>
      {tab === "exam" && !E ? (
        <Card>
          <p className="text-mute">還沒有段考</p>
          {staff && (
            <Link href="/admin/exam/" className="mt-3 inline-flex min-h-10 items-center rounded-full border border-line2 bg-card px-4 text-[15px] hover:bg-hover">
              到段考
            </Link>
          )}
        </Card>
      ) : (
        <>
          {mode !== "viewer" && (
            <TextBox
              mode={mode}
              tab={tab}
              rules={rules}
              defs={defs}
              get={get}
              D={D}
              said={said}
              setSaid={setSaid}
              onAi={(r) => {
                setDraft(Object.fromEntries(r.changes.map((c) => [c.key, c.to])));
                setAi({ explain: r.explain, bad: r.bad, notPossible: r.notPossible });
                setVia("AI");
                setReqId("");
              }}
              send={async () => {
                const ok = await addReq(
                  { kind: "sug", tab, eid: tab === "exam" ? cur : undefined, text: said, changes: changes.length ? JSON.stringify(changes.map(({ key, to }) => ({ key, to }))) : undefined },
                  "已送出建議",
                );
                if (ok) {
                  setSaid("");
                  clear();
                }
              }}
            />
          )}

          {(changes.length > 0 || ai) && (
            <Preview
              tab={tab}
              D={D}
              E={E}
              rules={rules}
              defs={defs}
              changes={changes}
              ai={ai}
              impact={staff}
              canApply={canApply}
              onApply={async () => {
                if (await apply(changes, via, { reqId: reqId || undefined })) clear();
              }}
              onClear={clear}
              onAsk={
                mode === "viewer"
                  ? undefined
                  : (n) => addReq({ kind: "fix", tab, eid: tab === "exam" ? cur : undefined, ruleNo: n.ruleNo || undefined, rule: rules.find((r) => r.no === n.ruleNo)?.text, text: n.text }, "已提出修改")
              }
            />
          )}

          <SectionTitle no={1} extra={rules.filter((r) => !r.fixed).length + " 條可調整、" + rules.filter((r) => r.fixed).length + " 條系統固定"}>
            {tab === "sched" ? "排課規則" : "考場規則"}
          </SectionTitle>
          <Card className="px-3 py-2 sm:px-4 sm:py-2">
            <ol>
              {rules.map((r) => (
                <RuleRow
                  key={r.id}
                  r={r}
                  defs={defs}
                  get={get}
                  draft={draft}
                  put={put}
                  edit={canApply}
                  links={staff}
                  ask={
                    mode === "viewer" || !p.reqs
                      ? undefined
                      : (text) => addReq({ kind: "fix", tab, eid: tab === "exam" ? cur : undefined, ruleNo: r.no, rule: r.text, text }, "已提出修改")
                  }
                />
              ))}
            </ol>
          </Card>
        </>
      )}

      {p.reqs && (
        <ReqList
          no={2}
          staff={staff}
          list={reqList}
          setStatus={(id, s) => p.reqs!.setStatus(id, s, p.who).catch((e) => toast(failText(e)))}
          load={
            canApply
              ? (q) => {
                  if (q.tab !== tab || (q.tab === "exam" && q.eid && q.eid !== cur)) {
                    toast("先切到" + (q.tab === "sched" ? "排課規則" : "那一份段考的考場規則"));
                    return;
                  }
                  let j: unknown = null;
                  try {
                    j = { changes: JSON.parse(q.changes || "[]"), explain: "" };
                  } catch {
                    /* 讀不懂就當沒有 */
                  }
                  const c = checkAi(j, rules, defs, get);
                  if (!c.changes.length) return void toast(c.bad.length ? c.bad[0] : "這份建議沒有要改的設定");
                  setDraft(Object.fromEntries(c.changes.map((x) => [x.key, x.to])));
                  setAi({ explain: "「" + q.byName + "」的建議：" + q.text, bad: c.bad, notPossible: [] });
                  setVia("建議");
                  setReqId(q.id);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              : undefined
          }
        />
      )}

      {staff && (
        <LogList
          no={reqList.length ? 3 : 2}
          R={R}
          canUndo={!!p.run}
          ok={(e) => (e.tab === "sched" ? !!p.canSched : !!p.canExam)}
          undo={async (e) => {
            const g =
              e.tab === "sched"
                ? (k: string) => schedGet(D, k)
                : (() => {
                    const X = examOf(R, D, e.eid || "main", true);
                    if (!X) throw new Error("那一份段考已經不在了");
                    return (k: string) => examGet(X, k);
                  })();
            const u = undoChanges(e, g);
            if (!u.changes.length) return void toast("現在的設定已經和改之前一樣");
            if (u.drift.length && !confirm(join(u.drift) + " 之後又改過，還是要改回 " + whenText(e.at) + " 之前的值？")) return;
            await apply(u.changes, "復原", { undoOf: e.id, eid: e.eid, tab: e.tab });
          }}
        />
      )}
    </div>
  );
}
const join = (a: string[]) => a.join("、");

/* ───── 一條規則 ───── */
function RuleRow({
  r,
  defs,
  get,
  draft,
  put,
  edit,
  links,
  ask,
}: {
  r: Rule;
  defs: KeyDef[];
  get: (k: string) => Val;
  draft: Record<string, Val>;
  put: (k: string, v: Val) => void;
  edit: boolean;
  links: boolean;
  ask?: (text: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const ds = (r.keys || []).map((k) => defs.find((d) => d.key === k)).filter(Boolean) as KeyDef[];
  const many = ds.some((d) => d.key.includes("@"));
  const ctl = (d: KeyDef) => <KeyCtl key={d.key} d={d} v={d.key in draft ? draft[d.key] : get(d.key)} changed={d.key in draft && draft[d.key] !== get(d.key)} onChange={(v) => put(d.key, v)} short={!many && ds.length === 1} />;
  return (
    <li id={"rule-" + r.no} className="flex gap-3 border-t border-line py-3 first:border-t-0">
      <span className="w-7 shrink-0 pt-0.5 text-right text-[15px] font-bold text-red tabular-nums">{r.no}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 flex-[1_1_240px] break-words">{r.text}</p>
          <Badge tone={r.fixed ? "default" : "acc"}>{r.fixed ? "系統固定" : "可調整"}</Badge>
        </div>
        {(edit && ds.length > 0) || (links && r.link) || (r.fixed && ask) ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {edit && ds.length > 0 && !many && ds.map(ctl)}
            {edit && many && (
              <details className="w-full">
                <summary className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-line2 px-3.5 text-sm">各節次</summary>
                <div className="mt-2 flex flex-col gap-1.5">{ds.map(ctl)}</div>
              </details>
            )}
            {links && r.link && (
              <Link href={r.link.href} className="inline-flex min-h-9 items-center rounded-full border border-line2 bg-card px-3.5 text-sm hover:bg-hover">
                到{r.link.label}
              </Link>
            )}
            {r.fixed && ask && !open && (
              <Button size="sm" tone="ghost" onClick={() => setOpen(true)}>
                提出修改
              </Button>
            )}
          </div>
        ) : null}
        {open && ask && (
          <div className="mt-2 flex flex-col gap-2">
            <Textarea aria-label={"第 " + r.no + " 條想怎麼改"} rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="想怎麼改、為什麼" />
            <div className="flex gap-2">
              <Button size="sm" disabled={!text.trim()} onClick={async () => (await ask(text)) && (setOpen(false), setText(""))}>
                送出
              </Button>
              <Button size="sm" tone="ghost" onClick={() => setOpen(false)}>
                取消
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

function KeyCtl({ d, v, changed, onChange, short }: { d: KeyDef; v: Val; changed: boolean; onChange: (v: Val) => void; short: boolean }) {
  const lab = short ? (d.type === "bool" ? "啟用" : d.label.replace(/^.*：/, "")) : d.label;
  const ring = changed ? "ring-2 ring-blue" : "";
  if (d.type === "bool")
    return (
      <label className={cx("inline-flex min-h-9 items-center gap-2 rounded-full border border-line2 px-3 text-sm", ring)}>
        <input type="checkbox" className="size-5" checked={!!v} onChange={(e) => onChange(e.target.checked)} />
        {lab}
      </label>
    );
  if (d.type === "enum")
    return (
      <Select aria-label={d.label} className={cx("min-h-9 max-w-full py-0 text-sm", ring)} value={String(v)} onChange={(e) => onChange(e.target.value)}>
        {d.opts!.map(([o, t]) => (
          <option key={o} value={o}>
            {t}
          </option>
        ))}
      </Select>
    );
  const commit = (s: string) => {
    const n = Math.round(+s);
    if (s.trim() !== "" && Number.isFinite(n) && n >= d.min! && n <= d.max!) onChange(n);
  };
  return (
    <label className="inline-flex flex-wrap items-center gap-2 text-sm">
      <span className="text-ink2">{lab}</span>
      <Input
        type="number"
        inputMode="numeric"
        min={d.min}
        max={d.max}
        className={cx("min-h-9 w-20", ring)}
        key={String(v)}
        defaultValue={String(v)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && commit((e.target as HTMLInputElement).value)}
      />
      {d.note && <span className="text-mute">{d.note}</span>}
    </label>
  );
}

/* ───── 用文字改規則／建議 ───── */
function TextBox(o: {
  mode: "staff" | "teacher";
  tab: Tab;
  rules: Rule[];
  defs: KeyDef[];
  get: (k: string) => Val;
  D: RcData;
  said: string;
  setSaid(s: string): void;
  onAi(r: ReturnType<typeof checkAi>): void;
  send(): Promise<void>;
}) {
  const A = useAiAsk();
  const R = useAiReady();
  const teacher = o.mode === "teacher";
  const canAi = R.ready && o.defs.length > 0;
  // 管理者端：沒有接上 Gemini 就不顯示（手動改就好）
  if (!teacher && !R.ready) return null;
  const askAi = async () => {
    const req = rulesAiRequest({ tab: o.tab, rules: o.rules, defs: o.defs, cur: o.get, text: o.said, D: o.D });
    const r = await A.ask("rules", req);
    if (!r) return;
    o.onAi(checkAi(r.json, o.rules, o.defs, o.get));
  };
  return (
    <Card title={teacher ? "提出建議" : "用文字改規則"} icon={teacher ? undefined : <Sparkles size={18} />} className="mb-4">
      <Textarea
        aria-label={teacher ? "建議怎麼改規則" : "用文字描述要怎麼改"}
        rows={3}
        maxLength={1000}
        className="w-full"
        value={o.said}
        onChange={(e) => o.setSaid(e.target.value)}
        placeholder={o.tab === "sched" ? "例：學生一天最多抽離 2 節" : "例：口頭的學生每間最多 3 人"}
      />
      <div className="mt-2 flex flex-wrap gap-2">
        {teacher && (
          <Button tone="primary" disabled={!o.said.trim()} onClick={() => void o.send()}>
            送出建議
          </Button>
        )}
        {canAi && (
          <Button disabled={!o.said.trim() || A.busy} onClick={askAi}>
            <Sparkles size={15} />
            {teacher ? "請 AI 整理" : "請 AI 改"}
          </Button>
        )}
        {A.busy && (
          <Button tone="ghost" onClick={A.cancel}>
            取消
          </Button>
        )}
      </div>
      {A.view}
    </Card>
  );
}

/* ───── 預覽：改前改後、影響 ───── */
function Preview(o: {
  tab: Tab;
  D: RcData;
  E: ExamD | null;
  rules: Rule[];
  defs: KeyDef[];
  changes: Change[];
  ai: { explain: string; bad: string[]; notPossible: { text: string; ruleNo: number }[] } | null;
  impact: boolean;
  canApply: boolean;
  onApply(): Promise<void>;
  onClear(): void;
  onAsk?: (n: { text: string; ruleNo: number }) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  // 改了以後的規則文字（同一條用 id 對）
  const after = useMemo(() => {
    if (!o.changes.length) return [] as Rule[];
    try {
      if (o.tab === "sched") {
        const D2 = clone(o.D);
        applySched(D2, o.changes);
        return schedRules(CORE.normalize(D2), { staff: true });
      }
      const E2 = clone(o.E!);
      applyExam(E2, o.changes);
      return examRules(E2);
    } catch {
      return [];
    }
  }, [o.tab, o.D, o.E, o.changes]);
  const imp: Impact | null = useMemo(() => {
    if (!o.impact || !o.changes.length) return null;
    try {
      return o.tab === "sched" ? schedImpact(o.D, o.changes) : examImpact(o.E!, o.changes);
    } catch {
      return null;
    }
  }, [o.impact, o.tab, o.D, o.E, o.changes]);
  const touched = [...new Set(o.changes.map((c) => c.ruleNo).filter((n): n is number => !!n))].sort((a, b) => a - b);
  const d = (k: string) => o.defs.find((x) => x.key === k);
  return (
    <Card title="預覽" className="mb-4 border-blue">
      {o.ai?.explain && <p className="mb-2 text-ink2">{o.ai.explain}</p>}
      {o.changes.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {touched.map((n) => {
            const r0 = o.rules.find((r) => r.no === n)!,
              r1 = after.find((r) => r.id === r0.id);
            return (
              <li key={n} className="rounded-xl bg-sunk px-3 py-2 text-sm">
                <div className="font-bold">第 {n} 條</div>
                <div className="break-words text-mute line-through">{r0.text}</div>
                <div className="break-words">{r1 ? r1.text : ""}</div>
                <div className="mt-1 text-[13px] text-ink2">
                  {o.changes
                    .filter((c) => c.ruleNo === n)
                    .map((c) => (d(c.key)?.label || c.key) + "：" + valText(d(c.key), c.from) + " → " + valText(d(c.key), c.to))
                    .join("；")}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-mute">沒有要改的設定</p>
      )}
      {imp && (
        <div className="mt-3 text-sm">
          <b>{o.tab === "sched" ? "目前的正式課表" : "目前的考場"}</b>：{o.tab === "sched" ? "衝突" : "違規"} {imp.before} → {imp.after}
          {imp.added.length ? <span className="text-bad">，多 {imp.added.length} 個</span> : null}
          {imp.removed.length ? <span className="text-ok">，少 {imp.removed.length} 個</span> : null}
          {imp.open && imp.open[0] !== imp.open[1] ? "；鎖不到的節次 " + imp.open[0] + " → " + imp.open[1] : ""}
          {(imp.added.length > 0 || imp.removed.length > 0) && (
            <details className="mt-1">
              <summary className="cursor-pointer text-mute">看是哪些</summary>
              <ul className="mt-1 max-h-48 overflow-auto break-words">
                {imp.added.map((m, i) => (
                  <li key={"a" + i} className="text-bad">
                    ＋ {m}
                  </li>
                ))}
                {imp.removed.map((m, i) => (
                  <li key={"r" + i} className="text-ok">
                    － {m}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {o.ai && o.ai.bad.length > 0 && (
        <div className="mt-3">
          <Note tone="warn">{o.ai.bad.join("；")}</Note>
        </div>
      )}
      {o.ai && o.ai.notPossible.length > 0 && (
        <div className="mt-3">
          <b className="text-sm">改不了（系統固定）</b>
          <ul className="mt-1 flex flex-col gap-1.5">
            {o.ai.notPossible.map((n, i) => (
              <NotPossible key={i} n={n} onAsk={o.onAsk} />
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {o.canApply && o.changes.length > 0 && (
          <Button
            tone="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await o.onApply();
              } finally {
                setBusy(false);
              }
            }}
          >
            套用
          </Button>
        )}
        <Button onClick={o.onClear}>清除</Button>
      </div>
    </Card>
  );
}
function NotPossible({ n, onAsk }: { n: { text: string; ruleNo: number }; onAsk?: (n: { text: string; ruleNo: number }) => Promise<boolean> }) {
  const [sent, setSent] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-0 flex-[1_1_200px] break-words">
        {n.ruleNo ? "第 " + n.ruleNo + " 條：" : ""}
        {n.text}
      </span>
      {onAsk && (
        <Button size="sm" disabled={sent} onClick={async () => setSent(await onAsk(n))}>
          {sent ? "已提出" : "提出修改"}
        </Button>
      )}
    </li>
  );
}

/* ───── 請求與建議 ───── */
const ST: Record<RuleReq["status"], [string, "warn" | "ok" | "default"]> = { open: ["待處理", "warn"], done: ["已處理", "ok"], no: ["不處理", "default"] };
function ReqList({ no, staff, list, setStatus, load }: { no: number; staff: boolean; list: RuleReq[]; setStatus(id: string, s: RuleReq["status"]): void; load?: (q: RuleReq) => void }) {
  const [all, setAll] = useState(false);
  const shown = staff && !all ? list.filter((q) => q.status === "open") : list;
  if (!list.length) return null;
  return (
    <>
      <SectionTitle no={no} extra={list.filter((q) => q.status === "open").length + " 筆待處理"}>
        {staff ? "修改請求與建議" : "我提出的"}
      </SectionTitle>
      <Card className="px-3 py-2 sm:px-4 sm:py-2">
        <ul>
          {shown.map((q) => (
            <li key={q.id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 border-t border-line py-3 first:border-t-0">
              <div className="min-w-0 flex-[1_1_260px]">
                <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-mute">
                  <Badge tone={ST[q.status][1]}>{ST[q.status][0]}</Badge>
                  <span>{q.kind === "sug" ? "建議" : "修改請求"}</span>
                  <span>{q.tab === "sched" ? "排課" : "考場"}</span>
                  {q.ruleNo ? <span>第 {q.ruleNo} 條</span> : null}
                  <span>
                    {q.byName}・{whenText(q.at)}
                  </span>
                </div>
                {q.rule && <div className="mt-1 text-sm break-words text-mute">{q.rule}</div>}
                <div className="mt-0.5 break-words whitespace-pre-wrap">{q.text}</div>
                {q.changes && <div className="mt-0.5 text-[13px] text-ink2">附上 AI 整理的變更</div>}
              </div>
              {staff && q.status === "open" && (
                <div className="flex flex-wrap gap-1.5">
                  {load && q.changes && (
                    <Button size="sm" onClick={() => load(q)}>
                      載入預覽
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setStatus(q.id, "done")}>
                    已處理
                  </Button>
                  <Button size="sm" tone="ghost" onClick={() => setStatus(q.id, "no")}>
                    不處理
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {staff && list.length > shown.length + 0 && !all && (
          <Button size="sm" tone="ghost" className="my-1" onClick={() => setAll(true)}>
            看已處理的
          </Button>
        )}
      </Card>
    </>
  );
}

/* ───── 異動紀錄 ───── */
function LogList({ no, R, canUndo, ok, undo }: { no: number; R: TermRecords; canUndo: boolean; ok: (e: LogEntry) => boolean; undo: (e: LogEntry) => Promise<void> }) {
  const list = useMemo(() => readLog(R).slice().reverse(), [R]);
  const [n, setN] = useState(10);
  const [busy, setBusy] = useState("");
  const exams = useMemo(() => Object.fromEntries(examList(R).map((x) => [x.eid, examName(x)])), [R]);
  if (!list.length) return null;
  return (
    <>
      <SectionTitle no={no} extra={list.length + " 筆"}>
        異動紀錄
      </SectionTitle>
      <Card className="px-3 py-2 sm:px-4 sm:py-2">
        <ul>
          {list.slice(0, n).map((e) => (
            <li key={e.id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 border-t border-line py-3 first:border-t-0">
              <div className="min-w-0 flex-[1_1_260px] text-sm">
                <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-mute">
                  <span>{whenText(e.at)}</span>
                  <span>{e.by}</span>
                  <Badge tone={e.via === "AI" ? "acc" : "default"}>{e.via}</Badge>
                  <span>{e.tab === "sched" ? "排課" : "考場" + (e.eid && exams[e.eid] ? "・" + exams[e.eid] : "")}</span>
                  {e.undone && <Badge tone="warn">已復原</Badge>}
                </div>
                <ul className="mt-1">
                  {e.items.map((it, i) => (
                    <li key={i} className="break-words">
                      {it.ruleNo ? "第 " + it.ruleNo + " 條 " : ""}
                      {it.label}：{it.fromText ?? fmt(it.from)} → {it.toText ?? fmt(it.to)}
                    </li>
                  ))}
                </ul>
              </div>
              {canUndo && ok(e) && !e.undone && (
                <Button
                  size="sm"
                  disabled={!!busy}
                  onClick={async () => {
                    setBusy(e.id);
                    try {
                      await undo(e);
                    } catch (err) {
                      toast(failText(err));
                    } finally {
                      setBusy("");
                    }
                  }}
                >
                  <Undo2 size={15} />
                  復原
                </Button>
              )}
            </li>
          ))}
        </ul>
        {list.length > n && (
          <Button size="sm" tone="ghost" className="my-1" onClick={() => setN(n + 20)}>
            看更多
          </Button>
        )}
      </Card>
    </>
  );
}
const fmt = (v: Val) => (typeof v === "boolean" ? (v ? "是" : "否") : String(v));
