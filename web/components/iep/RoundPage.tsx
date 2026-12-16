"use client";
/* 一次調查的頁面（舊版 iep.js roundPage）：上面是進度與「看哪位個管」，下面五個分頁：① 名單與時段 ② 發布 ③ 回覆與媒合（依學生／依課表／依人） ④ 排定 ⑤ 通知；最下面是預覽區。
   要印的東西只有一個預覽區（#outArea），列印時只印這裡（iep.css／globals.css 的列印規則）。
   寫入一律 useIep().edit（Repo.put 帶 rev）。 */
import { ArrowRight, CircleCheck, Hourglass, Printer, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { failText, toast } from "@/components/Toast";
import { Badge, Button, Card, Input, Seg, Select, cx } from "@/components/ui";
import { IEP, type Round } from "@/lib/iep";
import { pull, urlOf } from "@/lib/nx/iepOnline";
import { paperSet } from "@/lib/nx/iepPaper";
import { matchHtml, matchRows } from "@/lib/nx/iepMatch";
import { cmMeetIds, cmOptions, inMeets } from "@/lib/nx/iepCm";
import { matchStuHtml, matchTtHtml, matchTtPages } from "@/lib/nx/iepMatchTt";
import { groupByCm } from "@/lib/nx/iepCal";
import { nextStep } from "@/lib/nx/iepNext";
import { CalOverview, StuCards } from "./Match";
import { blankSlipsHtml, noticesHtml, paperHtml, perOf, parentSlipsHtml, qrSlipsHtml, type Per, type PrintOpt } from "@/lib/nx/iepPrint";
import type { RcData } from "@/lib/types";
import { LUNCH, SlotGrid, StuPicker, cutLine, md, orderPs } from "./Create";
import { PeopleEditor } from "./PeopleEditor";
import { PRIV_OPTS, Publish, type Priv } from "./Publish";
import { drawQr } from "./QrSlips";
import { AiExplain } from "@/components/AiAsk";
import { Problems, SuggestBox } from "@/components/Problems";
import { applyPlanChanges, iepAiRequest, iepAiRestore, planProblems, planSuggest, type PlanChange } from "@/lib/nx/iepPlan";
import { useIep, useIepSource } from "./useIep";

const SYM: Record<string, string> = { y: "○", n: "╳", m: "△" };
const F = "text-[13px] text-mute";
type Pr = "" | "qr" | "paper" | "notice" | "parent" | "match" | "blank" | "mtt" | "mts";

/** 一張幾份：和舊版同一個鍵（rc-iep-per），QR 小單與開會通知共用 */
const PERKEY = "rc-iep-per";
function perGet(): Per {
  try {
    return perOf(localStorage.getItem(PERKEY));
  } catch {
    return 4;
  }
}
export function usePer(): [Per, (v: Per) => void] {
  const [per, setPerS] = useState<Per>(() => (typeof window === "undefined" ? 4 : perGet()));
  const setPer = (v: Per) => {
    const n = perOf(v);
    setPerS(n);
    try {
      localStorage.setItem(PERKEY, String(n));
    } catch {
      /* 存不進去就算了 */
    }
  };
  return [per, setPer];
}

function H({ n, children, extra }: { n?: string; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <span className="flex flex-wrap items-baseline gap-2">
      {n && <i className="iepn">{n}</i>}
      {children}
      {extra && <small className="text-sm font-normal text-mute">{extra}</small>}
    </span>
  );
}

/* ── 調整名單／時段 ── */
/** 日期欄：離開欄位時才存（一邊打一邊存會存到「0002 年」這種半成品）；不對就說明並還原 */
function DateField({ value, disabled, label, empty, check, onSave }: { value: string; disabled: boolean; label: string; empty?: boolean; check?: (v: string) => string; onSave(v: string): unknown }) {
  const [n, setN] = useState(0);
  return (
    <Input
      type="date"
      aria-label={label}
      disabled={disabled}
      defaultValue={value}
      key={value + "|" + n}
      onBlur={(e) => {
        const v = e.target.value;
        if (v === value) return;
        const bad = empty && !v ? "" : !/^20[2-9]\d-\d{2}-\d{2}$/.test(v) ? "「" + label + "」的日期不對，請按欄位右邊的小日曆來選" : check?.(v) || "";
        if (bad) {
          toast(bad);
          setN((x) => x + 1);
          return;
        }
        void onSave(v);
      }}
    />
  );
}

function Adjust({ D, R, ed, meets }: { D: RcData; R: Round; ed(fn: (D: RcData, R: Round) => void | false): void; meets: Round["meets"] }) {
  const io = useIep();
  const ro = io.ro;
  const ps = useMemo(() => R.ps || [], [R]);
  // 拿掉了哪些節次（和 buildSlots 同一套：承辦有課的；不改 R）
  const r = useMemo(() => {
    const base = IEP.baseKeys(D, R.d1 || "", R.d2 || "", R.ps || []);
    const hosts = IEP.hostsOf(D, R);
    const why: Record<string, string> = {};
    if (!R.inclBusy)
      hosts.forEach((t) => {
        const b = IEP.tBusy(D, t, base, io.ctx, R);
        for (const k in b) if (!why[k]) why[k] = b[k];
      });
    return { base: base.length, cut: Object.keys(why).length, kept: R.slots.length, why, hosts };
  }, [io.ctx, D, R]);
  // 個管不同（特教組開的）：選一位個管看他有課的節次，點開只對他的會議有效
  const cms = useMemo(() => (r.hosts.length ? [] : [...new Set(R.meets.map((m) => IEP.stuOf(D, m.s)?.caseMgr).filter((x): x is string => !!x && D.teachers.some((t) => t.id === x)))]), [D, R, r.hosts]);
  const [who, setWho] = useState("");
  const whoBusy = useMemo(() => (who ? (IEP.tBusy(D, who, IEP.baseKeys(D, R.d1 || "", R.d2 || "", ps), io.ctx, R) as Record<string, string>) : null), [D, R, ps, who, io.ctx]);
  const G = useMemo(
    () =>
      IEP.pickGrid(D, {
        keys: IEP.baseKeys(D, R.d1 || "", R.d2 || "", ps),
        sids: R.meets.map((m) => m.s),
        busy: R.inclBusy ? {} : whoBusy || r.why,
        pick: R.pick || [],
        force: who ? R.forceT?.[who] || [] : R.force || [],
      }),
    [D, R, ps, r, who, whoBusy],
  );
  const reb = (fn: (d: RcData, r: Round) => void | false) =>
    ed((d, rr) => {
      if (fn(d, rr) === false) return false;
      io.rebuild(d, rr);
    });
  const noHr = [...new Set(R.meets.map((m) => IEP.stuOf(D, m.s)).filter((s) => s && !(D.classHead as Record<string, string> | undefined)?.[String(s.cls)]).map((s) => String(s!.cls)))];
  return (
    <>
      <Card className="no-print" title={<H extra={(R.pub || []).length ? "改完到「發布」按「更新線上表單」" : ""}>名單與時段</H>}>
        <Lead>選要開會的學生、要問哪幾天哪幾節。承辦有課的節次已經先拿掉了。</Lead>
        <div className="mb-3">
          <Button
            size="sm"
            disabled={ro || !R.meets.length}
            onClick={() =>
              confirm("全部 " + R.meets.length + " 場都照名冊重新帶入出席名單？（手動加的家長、專業人員和改過的必要／邀請會保留）") &&
              ed((d, rr) => void rr.meets.forEach((m) => IEP.rederive(d, rr, m)))
            }
          >
            全部照名冊重新帶入
          </Button>
          <Button
            size="sm"
            className="ml-2"
            disabled={ro || !R.meets.length}
            onClick={() =>
              ed((d, rr) => {
                const req = IEP.ensure(d).cfg.req["家長"] ? 1 : 0;
                let n = 0;
                rr.meets.forEach((m) => {
                  if (m.p.some((x) => x[1].split("、").includes("家長"))) return;
                  const st = IEP.stuOf(d, m.s);
                  if (!st) return;
                  IEP.addOther(d, rr, m, st.name + "家長", "家長", req);
                  n++;
                });
                if (!n) return false;
                rr.par = 1;
              })
            }
          >
            每位學生加家長
          </Button>
        </div>
        <div className="grid max-w-[720px] grid-cols-1 items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr]">
          <span className={F}>名稱</span>
          <Input disabled={ro} defaultValue={R.name} key={"n" + R.name} onBlur={(e) => e.target.value.trim() !== R.name && ed((_, rr) => void (rr.name = e.target.value.trim()))} />
          <span className={F}>會議</span>
          <Select disabled={ro} value={R.kind || IEP.KINDS[0]} onChange={(e) => ed((_, rr) => void (rr.kind = e.target.value))}>
            {IEP.KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </Select>
          <span className={F}>回覆期限</span>
          <DateField label="回覆期限" disabled={ro} value={R.due} onSave={(v) => ed((_, rr) => void (rr.due = v))} />
          <span className={F}>承辦</span>
          {!io.tid && !IEP.hostId(D, R) ? (
            <Input
              disabled={ro}
              placeholder="特教組"
              aria-label="承辦"
              defaultValue={String(R.host || "")}
              key={"h" + (R.host || "")}
              onBlur={(e) => e.target.value.trim() !== String(R.host || "") && ed((_, rr) => void (rr.host = e.target.value.trim()))}
            />
          ) : (
            <span className="font-medium">{IEP.hostLabel(D, R)}</span>
          )}
          <span className={F}>地點</span>
          <Input
            disabled={ro}
            placeholder="會議室、資源教室一"
            defaultValue={R.rooms.join("、")}
            key={"r" + R.rooms.join()}
            onBlur={(e) =>
              ed((_, rr) => {
                const v = e.target.value.split(/[、,，;；\s]+/).map((y) => y.trim()).filter(Boolean);
                if (v.join() === rr.rooms.join()) return false;
                rr.rooms = v;
              })
            }
          />
          <span className={F}>日期</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <DateField label="開始日期" disabled={ro} value={R.d1 || ""} check={(v) => (R.d2 && v > R.d2 ? "開始日期要在結束日期（" + md(R.d2) + "）之前" : "")} onSave={(v) => reb((_, rr) => void (rr.d1 = v))} />
            <span>～</span>
            <DateField label="結束日期" disabled={ro} value={R.d2 || ""} check={(v) => (R.d1 && v < R.d1 ? "結束日期要在開始日期（" + md(R.d1) + "）之後" : "")} onSave={(v) => reb((_, rr) => void (rr.d2 = v))} />
          </div>
          <span className={F}>節次</span>
          <div className="flex flex-wrap gap-x-3">
            {D.periods.map((p) => {
              const on = ps.includes(p.id);
              return (
                <label key={p.id} className="inline-flex min-h-10 items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    disabled={ro}
                    checked={on}
                    onChange={() =>
                      reb((d, rr) => {
                        const n = on ? (rr.ps || []).filter((y) => y !== p.id) : [...(rr.ps || []), p.id];
                        // 全部取消會沒有時段（填空堂的邀請也會跟著被清掉）：至少留一節
                        if (!n.length) {
                          toast("至少要問一節；要換節次，先勾新的再取消舊的");
                          return false;
                        }
                        rr.ps = orderPs(d, n);
                      })
                    }
                  />
                  {p.name}
                </label>
              );
            })}
            <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4"
                disabled={ro}
                checked={ps.includes(LUNCH)}
                onChange={(e) =>
                  reb((d, rr) => {
                    const n = (rr.ps || []).filter((y) => y !== LUNCH).concat(e.target.checked ? [LUNCH] : []);
                    if (!n.length) {
                      toast("至少要問一節；要換節次，先勾新的再取消舊的");
                      return false;
                    }
                    rr.ps = orderPs(d, n);
                  })
                }
              />
              午休 12:30–13:00
            </label>
          </div>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-blue">線上頁與家長</summary>
          <div className="mt-2 grid max-w-[720px] grid-cols-1 items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr]">
            <span className={F}>學生顯示</span>
            <Select disabled={ro} value={R.priv || "cls"} onChange={(e) => ed((_, rr) => void (rr.priv = e.target.value))}>
              <option value="cls">班級座號</option>
              <option value="mask">班級座號＋王○明</option>
            </Select>
            <span className={F}>家長</span>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5"
                disabled={ro}
                checked={!!R.par}
                onChange={(e) => {
                  const on = e.target.checked;
                  // 已經發給家長的連結：取消後按「更新線上表單」就會失效
                  const sent = (R.pub || []).length > 0 && Object.keys(R.tokH || {}).some((k) => !k.startsWith("t:"));
                  if (!on && sent && !confirm("不發連結給家長、專業人員了？\n\n按「更新線上表單」之後，已經發給他們的連結和印好的 QR 都會失效。\n點錯了請按「取消」。")) return;
                  ed((_, rr) => void (rr.par = on ? 1 : 0));
                }}
              />
              家長、專業人員也發連結
            </label>
            <span className={F}>保存期間</span>
            <Input disabled={ro} placeholder="排定後刪除，最晚到學期結束" defaultValue={String(R.keep || "")} onBlur={(e) => e.target.value.trim() !== (R.keep || "") && ed((_, rr) => void (rr.keep = e.target.value.trim()))} />
          </div>
        </details>

        <h4 className="mt-5 mb-2 flex flex-wrap items-baseline gap-2 font-bold">
          時段<small className="text-sm font-normal text-mute">{R.inclBusy ? "有課的節次也問・" + r.kept + " 節" : cutLine(D, io.tid, r.hosts, r.cut, r.base - r.cut, 1)}</small>
        </h4>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {G.hasTT && (
            <Button
              size="sm"
              disabled={ro}
              onClick={() =>
                reb((d, rr) => {
                  const b = io.rebuild(d, rr) || { why: {} };
                  rr.pick = IEP.suggestPick(IEP.pickGrid(d, { keys: IEP.baseKeys(d, rr.d1 || "", rr.d2 || "", rr.ps || []), sids: rr.meets.map((m) => m.s), busy: rr.inclBusy ? {} : b.why }));
                  if (!rr.pick.length) toast("沒有建議的時段");
                })
              }
            >
              勾選建議時段
            </Button>
          )}
          {(R.pick || []).length > 0 && (
            <Button size="sm" disabled={ro} onClick={() => reb((_, rr) => void (rr.pick = []))}>
              清除勾選
            </Button>
          )}
          <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              className="size-4"
              disabled={ro}
              checked={!!R.inclBusy}
              onChange={(e) =>
                reb((_, rr) => {
                  if (e.target.checked) rr.inclBusy = 1;
                  else delete rr.inclBusy;
                })
              }
            />
            有課的節次也問
          </label>
        </div>
        {cms.length > 0 && !R.inclBusy && (
          <label className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-mute">看哪位個管有課</span>
            <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="看哪位個管有課">
              <option value="">（不看）</option>
              {cms.map((t) => (
                <option key={t} value={t}>
                  {IEP.pName(D, R, "t:" + t)}
                </option>
              ))}
            </Select>
            {who && <span className="text-mute">點「有課」可以照樣問（只對他的學生）</span>}
          </label>
        )}
        <SlotGrid
          G={G}
          ro={ro}
          onPick={(k) =>
            reb((_, rr) => {
              const p = Array.isArray(rr.pick) ? rr.pick : [];
              rr.pick = p.includes(k) ? p.filter((y) => y !== k) : [...p, k];
            })
          }
          onForce={(k) =>
            reb((_, rr) => {
              if (who) {
                const all = { ...(rr.forceT || {}) };
                const f = all[who] || [];
                all[who] = f.includes(k) ? f.filter((y) => y !== k) : [...f, k];
                if (!all[who].length) delete all[who];
                if (Object.keys(all).length) rr.forceT = all;
                else delete rr.forceT;
                return;
              }
              const f = Array.isArray(rr.force) ? rr.force : [];
              rr.force = f.includes(k) ? f.filter((y) => y !== k) : [...f, k];
              if (!rr.force.length) delete rr.force;
            })
          }
        />

        <h4 className="mt-5 mb-2 flex flex-wrap items-baseline gap-2 font-bold">
          學生<small className="text-sm font-normal text-mute">已選 {R.meets.length} 位</small>
        </h4>
        <StuPicker
          D={D}
          tid={io.tid}
          ro={ro}
          sel={new Set(R.meets.map((m) => m.s))}
          onToggle={(sid, on) => {
            // 取消勾選會把這位學生的會議整個拿掉（排好的時間、家長、出席名單的修改）
            const m0 = on ? null : R.meets.find((y) => y.s === sid);
            if (m0 && (m0.at || (R.pub || []).length || m0.p.some((x) => x[0].startsWith("x:")))) {
              const st = IEP.stuOf(D, sid);
              const lost = [m0.at ? "已排的時間 " + IEP.slotInfo(D, m0.at).label : "", m0.p.some((x) => x[0].startsWith("x:")) ? "家長和其他人（按「更新線上表單」後他們的連結會失效）" : "", "出席名單的修改"].filter(Boolean);
              if (!confirm("把 " + (st ? IEP.stuShow(st, "cls") + " " + st.name : "這位學生") + " 移出這次調查？\n\n會一起拿掉：" + lost.join("、") + "。\n點錯了請按「取消」。")) return;
            }
            void reb((d, rr) => {
              if (on) {
                if (!IEP.addMeetAs(d, rr, sid, io.tid)) return false;
              } else {
                const m = rr.meets.find((y) => y.s === sid);
                if (m) IEP.delMeet(rr, m.id);
              }
            });
          }}
          onAll={(on, S) => {
            const ids = new Set(S);
            if (!on && R.meets.some((m) => ids.has(m.s)) && !confirm("把這些學生移出這次調查？\n\n他們排好的時間、家長（連結會失效）、出席名單的修改都會一起拿掉。\n點錯了請按「取消」。")) return;
            reb((d, rr) => {
              if (on) S.forEach((sid) => IEP.addMeetAs(d, rr, sid, io.tid));
              else rr.meets.filter((m) => ids.has(m.s)).forEach((m) => IEP.delMeet(rr, m.id));
            });
          }}
        />
      </Card>
      {meets.length > 0 && (
        <details className="no-print rounded-2xl border border-line bg-card p-5 sm:p-6">
          <summary className="cursor-pointer font-bold">出席名單（{meets.length} 場，依個管分）</summary>
          {noHr.length > 0 && <p className="mt-2 text-sm text-bad">還沒設定導師：{noHr.join("、")}</p>}
          {groupByCm(D, R, meets).map((g) => (
            <section key={g.cmK} className="mt-5">
              <h3 className="border-b border-line pb-1 text-[15px] font-bold">
                個管 {g.cm}
                <small className="ml-2 font-normal text-mute">{g.meets.length} 位</small>
              </h3>
              {g.meets.map((m) => {
              const s = IEP.stuOf(D, m.s);
              return (
                <div key={m.id} className="mt-5">
                  <h4 className="mb-2 flex flex-wrap items-baseline gap-2 font-bold">
                    {IEP.stuLabel(s)}
                    <small className="text-sm font-normal text-mute">
                      個管 {s?.caseMgr ? IEP.pName(D, R, "t:" + s.caseMgr) : "未指定"}・{m.p.length} 人，必要 {m.p.filter((p) => p[2]).length}
                    </small>
                  </h4>
                  <PeopleEditor
                    D={D}
                    R={R}
                    m={m}
                    ro={ro}
                    edit={(fn) =>
                      void ed((d, rr) => {
                        const mm = rr.meets.find((y) => y.id === m.id);
                        return mm ? fn(d, rr, mm) : false;
                      })
                    }
                  />
                </div>
              );
              })}
            </section>
          ))}
        </details>
      )}
    </>
  );
}

/** 每個分頁最上面的一行說明：這一頁是做什麼的（給第一次用的老師） */
function Lead({ children }: { children: ReactNode }) {
  return <p className="mb-3 text-[15px] leading-relaxed text-ink2">{children}</p>;
}

/* ── 回覆（依學生／依課表／依人） ── */
type AView = "stu" | "cal" | "ppl";
const AVKEY = "rc-iep-aview";
function Answers({ D, R, ed, meets, ids }: { D: RcData; R: Round; ed(fn: (D: RcData, R: Round) => void | false | Promise<void | false>): Promise<boolean>; meets: Round["meets"]; ids: Set<string> | null }) {
  const x = useIepSource();
  const io = useIep();
  const busy = useMemo(() => io.busyOf(D, R), [io, D, R]);
  const pg = IEP.progress(D, R);
  const pub = (R.pub || []).length;
  const online = x.online;
  const [view, setViewS] = useState<AView>(() => {
    try {
      const v = localStorage.getItem(AVKEY);
      return v === "cal" || v === "ppl" ? v : "stu";
    } catch {
      return "stu";
    }
  });
  const setView = (v: AView) => {
    setViewS(v);
    try {
      localStorage.setItem(AVKEY, v);
    } catch {
      /* 存不進去就算了 */
    }
  };
  const [open, setOpen] = useState("");
  const doPull = () => {
    let n = -1;
    ed(async (d, r) => {
      n = await pull(x.scope, d, r);
      if (!n) return false;
    }).then(
      (ok) => n >= 0 && toast(!n ? "沒有新的回覆" : ok ? "收到 " + n + " 份新的回覆" : "收到 " + n + " 份新的回覆，但沒有存成功，請再按一次"),
      (e) => toast(failText(e)),
    );
  };
  const people = pg.people.filter((o) => inMeets(o, ids));
  const wait = people.filter((o) => !o.done && (o.teacher || R.par));
  const keys = IEP.keysOf(R);
  const inf = keys.map((k) => IEP.slotInfo(D, k));
  const notes = people.filter((o) => o.note);
  const copyAll = () => {
    const L = wait.map((o) => [o, urlOf(R, o.k)] as const).filter((y) => y[1]);
    if (!L.length) return toast("這台電腦沒有連結");
    navigator.clipboard?.writeText(L.map(([o, u]) => IEP.remindText(D, R, o, u)).join("\n\n")).then(
      () => toast("已複製 " + L.length + " 則提醒"),
      () => toast("沒辦法自動複製，請手動複製"),
    );
  };
  const pick = (id: string) => {
    setView("stu");
    setOpen(id);
    setTimeout(() => document.getElementById("c-" + id)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
  };
  return (
    <Card className="no-print" title={<H extra={"已填 " + people.filter((o) => o.done).length + " / " + people.length + " 人・填齊的學生 " + pg.meets.filter((y) => !ids || ids.has(y.m.id)).filter((y) => y.ready).length + " / " + meets.length + " 位"}>回覆與媒合</H>}>
      <Lead>
        看大家填了什麼、幫學生排時間。<b className="text-ok">綠色</b>＝必要出席的人都可以；<b className="text-warn">黃色</b>＝還有人沒填；<b className="text-bad">紅色</b>寫的是誰不行。點一格可以看每個人填什麼，也可以直接排在那一節。
      </Lead>
      <span id="iepAns" />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Seg
          label="怎麼看"
          value={view}
          onChange={setView}
          options={[
            ["stu", "依學生（誰不行）"],
            ["cal", "依課表（誰可以）"],
            ["ppl", "依人（手動登錄）"],
          ]}
        />
        <span className="grow" />
        {online && pub > 0 && (
          <Button size="sm" onClick={() => void doPull()}>
            抓取回覆
          </Button>
        )}
        {wait.length > 0 && pub > 0 && (
          <Button size="sm" onClick={copyAll}>
            複製提醒（{wait.length}）
          </Button>
        )}
      </div>
      {notes.length > 0 && (
        <details className="mb-3">
          <summary className="cursor-pointer text-sm text-blue">備註（{notes.length}）</summary>
          <ul className="iepnotes">
            {notes.map((o) => (
              <li key={o.k}>
                <b>{o.name}</b>：{o.note}
              </li>
            ))}
          </ul>
        </details>
      )}
      {view === "stu" && <StuCards D={D} R={R} busy={busy} meets={meets} ro={io.ro} ed={ed} open={open} setOpen={setOpen} />}
      {view === "cal" && <CalOverview D={D} R={R} busy={busy} meets={meets} onPick={pick} />}
      {view === "ppl" && (
        <>
          <p className="ieplegend">點格子：○ 可 → ╳ 不可 → △ 不確定 → 空白。「課」＝查到有課（不排課、上課）、還沒回覆；沒有格子＝這一節不用問他（個管有課，一開始就拿掉了）</p>
          <div className="overflow-x-auto">
            <table className="iepans">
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
                  <th />
                </tr>
              </thead>
              <tbody>
                {people.map((o) => {
                  const ks = new Set(o.keys);
                  return (
                    <tr key={o.k}>
                      <td className="nm">
                        {o.name}
                        {o.done ? <small className="ml-1 text-ok">{o.done === "web" ? "線上" : "紙本"}</small> : o.more ? <small className="ml-1 text-warn">要補填新時段</small> : null}
                      </td>
                      {keys.map((k) => {
                        if (!ks.has(k)) return <td key={k} />;
                        const st = IEP.status(R, busy, o.k, k);
                        return (
                          <td key={k}>
                            <button type="button" className={"c " + (st.auto ? "a" : st.v)} title={st.why || ""} disabled={io.ro} onClick={() => ed((_, r) => void IEP.cycle(r, busy, o.k, k))}>
                              {st.auto ? "課" : SYM[st.v] || ""}
                            </button>
                          </td>
                        );
                      })}
                      <td className="whitespace-nowrap">
                        <Button size="sm" disabled={io.ro} title="還沒點的都當作「可以」；查到有課的當作「不行」" onClick={() => ed((_, r) => IEP.fillRest(r, o.k, "y", null, busy, "n"))}>
                          其餘都可
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

/* ── ② 排定 ── */
function Plan({ D, R, ed, meets, onPrint }: { D: RcData; R: Round; ed(fn: (D: RcData, R: Round) => void | false): Promise<boolean>; meets: Round["meets"]; onPrint(w: "match" | "mtt" | "mts"): void }) {
  const io = useIep();
  const busy = useMemo(() => io.busyOf(D, R), [io, D, R]);
  const [un, setUn] = useState<Record<string, string>>({});
  const prog = IEP.progress(D, R);
  const ready = new Map(prog.meets.map((y) => [y.m.id, y]));
  const probs = useMemo(() => planProblems(D, R, busy).map((p) => ({ ...p, at: p.id ? "m-" + p.id : undefined })), [D, R, busy]);
  const [sug, setSug] = useState<{ changes: PlanChange[]; un: { id: string; stu: string; why: string }[] } | null>(null);
  return (
    <Card className="no-print" title={<H>排定</H>}>
      <Lead>按「排出時間」幫還沒排的學生找時間（已經排好的不會動），也可以在下面每一列自己選時間和地點。排好再到「通知」印開會通知。</Lead>
      <span id="iepPlan" />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          disabled={!R.meets.length || io.ro}
          onClick={() =>
            ed((d, r) => {
              // 已經排好的不動（可能已經印了通知）：當成固定的，只幫還沒排的找時間。要整個重排，先按「清除沒固定的」
              const r2 = JSON.parse(JSON.stringify(r)) as Round;
              r2.meets.forEach((m) => void (m.at && (m.pin = 1)));
              const res = IEP.schedule(d, r2, { busy: io.busyOf(d, r) });
              let n = 0;
              r.meets.forEach((m) => {
                const k = m.at || m.pin ? "" : res.at[m.id];
                if (!k) return;
                m.at = k;
                m.room = res.room[m.id] || "";
                n++;
              });
              const kept = r.meets.filter((m) => m.at).length - n;
              setUn(Object.fromEntries(res.un.map((u) => [u.id, u.why])));
              toast((n ? "幫 " + n + " 位排好時間" : "沒有新排的") + (kept ? "，已經排好的 " + kept + " 位沒有動" : "") + (res.un.length ? "，" + res.un.length + " 位排不進去" : ""));
            })
          }
        >
          排出時間
        </Button>
        <Button
          disabled={io.ro}
          onClick={() => {
            const n = R.meets.filter((m) => m.at && !m.pin).length;
            if (n && !confirm("清掉 " + n + " 位排好、但還沒固定的時間和地點？\n\n固定的（自己選的）不會動。清掉之後可以再按「排出時間」重排。")) return;
            setUn({});
            void ed((_, r) => r.meets.forEach((m) => !m.pin && ((m.at = ""), (m.room = ""))));
          }}
        >
          清除沒固定的
        </Button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-mute">印出來比對：</span>
        <Button size="sm" disabled={!meets.length} onClick={() => onPrint("mts")} title="一位學生一個表（列＝日期、欄＝節次）：○ 都可以；其他格列出每個人 ○ 可以、╳ 不行、？ 還沒填；★ 已排">
          <Printer size={15} />
          媒合表（依學生・誰不行）
        </Button>
        <Button size="sm" disabled={!meets.length} onClick={() => onPrint("mtt")} title="每位個管一張，一週一表：每個時段寫出大家都可以的學生，★＝已排定">
          <Printer size={15} />
          媒合表（依個管・課表）
        </Button>
        <Button size="sm" disabled={!meets.length} onClick={() => onPrint("match")} title="不用等大家填：照課表找出個管、導師都沒課的節次">
          <Printer size={15} />
          共同空堂表
        </Button>
      </div>
      {R.meets.length > 0 && (
        <Problems list={probs} ok="每一場都排好了，沒有衝突">
          {probs.length > 0 && (
            <Button size="sm" disabled={io.ro} onClick={() => setSug(planSuggest(D, R, busy))} title="有問題的場次（固定的也算）和還沒排的重新找時間；先看再套用">
              建議
            </Button>
          )}
          {probs.length > 0 && (
            <AiExplain
              kind="iepPlan"
              what="只送會議代號、出席者的身分（不送姓名）、候選時段與每個人可不可以；不送學生姓名、班級座號、障別與服務。"
              build={() => {
                const { req, codes } = iepAiRequest(D, R, busy);
                return { req, restore: (t) => iepAiRestore(D, R, t, codes) };
              }}
            />
          )}
        </Problems>
      )}
      {sug && (
        <SuggestBox
          key={sug.changes.map((c) => c.id + c.to).join()}
          title="建議的時間"
          items={sug.changes.map((c) => ({ id: c.id, text: c.stu + "：" + c.fromLabel + " → " + c.toLabel + (c.room ? "　" + c.room : ""), sub: c.pinned ? "原本固定" : undefined }))}
          empty="找不到更好的時間"
          disabled={io.ro}
          extra={
            sug.un.length > 0 && (
              <div className="mt-2 text-sm text-bad">
                {sug.un.map((u) => (
                  <div key={u.id}>
                    {u.stu}：{u.why}
                  </div>
                ))}
              </div>
            )
          }
          onApply={(ids) =>
            void ed((_, r) => {
              if (!applyPlanChanges(r, sug.changes, ids)) return false;
            }).then((ok) => ok && (setSug(null), setUn({}), toast("已改 " + ids.size + " 場")))
          }
          onClose={() => setSug(null)}
        />
      )}
      {!R.meets.length ? (
        <p className="text-sm text-mute">還沒有學生</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-sunk text-left text-[13px] text-mute">
                <th className="px-2 py-2 font-normal">學生</th>
                <th className="px-2 py-2 font-normal">回覆</th>
                <th className="px-2 py-2 font-normal">時間</th>
                <th className="px-2 py-2 font-normal">地點</th>
                <th className="px-2 py-2 font-normal">固定</th>
                <th className="px-2 py-2 font-normal">情形</th>
              </tr>
            </thead>
            <tbody>
              {groupByCm(D, R, meets).flatMap((g) => [
                <tr key={"g-" + g.cmK} className="bg-sunk/60">
                  <td colSpan={6} className="px-2 pt-3 pb-1 font-bold">
                    個管 {g.cm}
                    <small className="ml-2 font-normal text-mute">
                      {g.meets.length} 位・已排 {g.meets.filter((m) => m.at).length}
                    </small>
                  </td>
                </tr>,
                ...g.meets
                .slice()
                .sort((a, b) => String(a.at || "~").localeCompare(String(b.at || "~")))
                .map((m) => {
                  const rk = IEP.rank(D, R, m, busy);
                  const cur = rk.find((r) => r.k === m.at);
                  const rd = ready.get(m.id);
                  const rooms = [...R.rooms];
                  if (m.room && !rooms.includes(m.room)) rooms.push(m.room);
                  const setM = (fn: (mm: typeof m) => void) =>
                    ed((_, r) => {
                      const mm = r.meets.find((y) => y.id === m.id);
                      if (!mm) return false;
                      fn(mm);
                    });
                  return (
                    <tr key={m.id} id={"m-" + m.id} className="border-b border-line align-top">
                      <td className="px-2 py-2 whitespace-nowrap">{IEP.stuLabel(IEP.stuOf(D, m.s))}</td>
                      <td className="min-w-[9.5em] px-2 py-2">
                        {rd?.ready ? (
                          <Badge tone="ok">齊了</Badge>
                        ) : (
                          <small className="text-mute" title={(rd?.wait || []).join("、")}>
                            等 {(rd?.wait || []).length > 2 ? (rd?.wait || []).slice(0, 2).join("、") + " 等 " + (rd?.wait || []).length + " 人" : (rd?.wait || []).join("、")}
                          </small>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <Select aria-label="時間" disabled={io.ro} value={m.at || ""} onChange={(e) => (setUn((u) => ({ ...u, [m.id]: "" })), setM((mm) => ((mm.at = e.target.value), (mm.pin = e.target.value ? 1 : 0))))}>
                          <option value="">（未排）</option>
                          {rk.map((r) => (
                            <option key={r.k} value={r.k}>
                              {(r.ok ? "" : "✗ ") + IEP.slotInfo(D, r.k).label + "　" + (r.ok ? r.yes + "/" + r.tot + " 人可" : r.bad.join("、") + " 不行")}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-2">
                        <Select aria-label="地點" disabled={io.ro} value={m.room || ""} onChange={(e) => setM((mm) => void ((mm.room = e.target.value), mm.at && (mm.pin = 1)))}>
                          <option value="">（未定）</option>
                          {rooms.map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-2">
                        <input type="checkbox" className="size-5" aria-label="固定" disabled={io.ro} checked={!!m.pin} onChange={(e) => setM((mm) => void (mm.pin = e.target.checked ? 1 : 0))} />
                      </td>
                      <td className="px-2 py-2 text-mute">
                        {un[m.id] ? (
                          <span className="text-bad">{un[m.id]}</span>
                        ) : cur ? (
                          [cur.miss.length ? "不能來：" + cur.miss.join("、") : "", cur.unk.length ? "沒回：" + cur.unk.join("、") : ""].filter(Boolean).join("；") || "都可以"
                        ) : (
                          ""
                        )}
                      </td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** 開會通知的選項（③ 通知與直接開會共用） */
export function NoticeOpts({ R, o, setO, per, setPer, cm, children }: { R: Round; o: Omit<PrintOpt, "host" | "per">; setO(v: Omit<PrintOpt, "host" | "per">): void; per: Per; setPer(v: Per): void; cm?: ReactNode; children?: React.ReactNode }) {
  const io = useIep();
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      {cm}
      <Select aria-label="印什麼" value={o.nm} onChange={(e) => setO({ ...o, nm: e.target.value as PrintOpt["nm"] })}>
        <option value="cut">小通知單</option>
        <option value="sum">安排總表</option>
        <option value="each">每人一張彙整</option>
      </Select>
      {o.nm === "cut" && (
        <Select aria-label="一張幾份" value={String(per)} onChange={(e) => setPer(+e.target.value as Per)}>
          <option value="3">一張 3 份</option>
          <option value="4">一張 4 份</option>
          <option value="6">一張 6 份</option>
        </Select>
      )}
      {o.nm !== "sum" && (
        <>
          <Select aria-label="學生怎麼印" value={o.priv} onChange={(e) => setO({ ...o, priv: e.target.value as PrintOpt["priv"] })}>
            {PRIV_OPTS.map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </Select>
          <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
            <input type="checkbox" className="size-4" checked={o.all} onChange={(e) => setO({ ...o, all: e.target.checked })} />
            家長、專業人員也印
          </label>
        </>
      )}
      {o.nm !== "sum" && (
        <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
          <input type="checkbox" className="size-4" checked={!!o.cmToo} onChange={(e) => setO({ ...o, cmToo: e.target.checked })} />
          個管自己也印
        </label>
      )}
      <label className="inline-flex items-center gap-1.5 text-sm text-mute">
        回條交回
        <DateField label="回條交回" disabled={io.ro} empty value={String(R.cdue || "")} onSave={(v) => io.edit(R.id, (_, r) => void (r.cdue = v))} />
      </label>
      {children}
    </div>
  );
}

/* ── 頁面：上面是進度和「看哪位個管」，下面分成五個步驟的分頁（2026-12 板橋：功能越來越多，要更好找、更視覺化） ── */
type Tab = "list" | "pub" | "ans" | "plan" | "note";
const TABKEY = "rc-iep-tab:"; // 每份調查各記各的
export function RoundPage({ D, R, jump }: { D: RcData; R: Round; jump?: string }) {
  const io = useIep();
  const x = useIepSource();
  const [tab, setTabS] = useState<Tab>(() => {
    if (jump === "iepPlan") return "plan";
    if (!R.slots.length) return "list";
    try {
      const v = localStorage.getItem(TABKEY + R.id) as Tab | null;
      if (v && ["list", "pub", "ans", "plan", "note"].includes(v)) return v;
    } catch {
      /* 沒有就用預設 */
    }
    return (R.pub || []).length ? "ans" : "pub";
  });
  const setTab = (t: Tab) => {
    setTabS(t);
    try {
      localStorage.setItem(TABKEY + R.id, t);
    } catch {
      /* 存不進去就算了 */
    }
  };
  const [pr, setPr] = useState<Pr>("");
  const [per, setPer] = usePer();
  const [priv, setPriv] = useState<Priv>("full");
  const [only, setOnly] = useState(false);
  const [cmF, setCmF] = useState("");
  const [no, setNo] = useState<Omit<PrintOpt, "host" | "per">>({ nm: "cut", priv: "full", all: false });
  const printNow = useRef(false);
  const outRef = useRef<HTMLDivElement>(null);
  const ed = (fn: (D: RcData, R: Round) => void | false | Promise<void | false>) => io.edit(R.id, fn);
  const list = IEP.webPeople(D, R);
  // 舊版 host()：管理者開的、沒有承辦時寫「特教組」
  const host = IEP.hostLabel(D, R) || (io.tid ? "" : "特教組");
  const ids = useMemo(() => cmMeetIds(D, R, cmF), [D, R, cmF]);
  const meets = ids ? R.meets.filter((m) => ids.has(m.id)) : R.meets;
  const fixed = meets.filter((m) => m.at);
  const pg = IEP.progress(D, R);
  const people = pg.people.filter((o) => inMeets(o, ids));
  const ready = pg.meets.filter((y) => (!ids || ids.has(y.m.id)) && y.ready).length;
  const pub = (R.pub || []).length;

  useEffect(() => {
    if (!jump) return;
    document.getElementById(jump)?.scrollIntoView({ block: "start" });
  }, [jump]);

  // 線上回覆：打開調查就自動抓一次（之後每分鐘最多一次；哪個分頁都一樣）
  const pulled = useRef(0);
  useEffect(() => {
    if (!x.online || !pub || io.ro || Date.now() - pulled.current < 60000) return;
    pulled.current = Date.now();
    let n = 0;
    void io
      .edit(R.id, async (d, r) => {
        n = await pull(x.scope, d, r);
        if (!n) return false;
      })
      .then((ok) => ok && n > 0 && toast("收到 " + n + " 份新的回覆"))
      .catch(() => {});
  });

  // 預覽區：畫好 QR 再印（舊版 pr：開預覽就直接叫出列印）
  const html = useMemo(() => {
    if (!pr) return "";
    const st = new Map(IEP.progress(D, R).people.map((o) => [o.k, o.done]));
    const ids = cmMeetIds(D, R, cmF);
    const ppl = list.filter((o) => (!only || !st.get(o.k)) && inMeets(o, ids));
    const paper = paperSet(D, R);
    if (pr === "blank") return blankSlipsHtml(D, { per, host, kind: R.kind });
    if (pr === "mtt") return matchTtHtml(D, R, matchTtPages(D, R, io.busyOf(D, R), cmF), { host });
    if (pr === "mts") return matchStuHtml(D, R, io.busyOf(D, R), { host, cmK: cmF });
    if (pr === "match") return matchHtml(D, R, matchRows(D, R, io.busyOf(D, R)).filter((r) => !ids || ids.has(r.id)), { host });
    if (pr === "qr") return qrSlipsHtml(D, R, ppl.filter((o) => !paper.has(o.k)), (pk) => urlOf(R, pk), { per, priv, host });
    if (pr === "parent") return parentSlipsHtml(D, R, ppl.filter((o) => !paper.has(o.k)), (pk) => urlOf(R, pk), { priv, host });
    if (pr === "paper") {
      // 有人選了紙本：只印那些人（家長沒發連結的也算）；沒人選：照舊每個人都印
      const all = IEP.consolidate(D, R, { all: true }).filter((o) => (!only || !st.get(o.k)) && inMeets(o, ids));
      const who = paper.size ? all.filter((o) => paper.has(o.k)) : ppl;
      return who.map((o) => paperHtml(D, R, o, { priv, host })).join("");
    }
    return noticesHtml(D, R, { ...no, per, host, cmK: cmF });
  }, [pr, D, R, list, only, cmF, per, priv, host, no, io]);
  const cms = cmOptions(D, R);
  useEffect(() => {
    const el = outRef.current;
    if (!pr || !el) return;
    void drawQr(el).then(() => {
      if (!printNow.current) return;
      printNow.current = false;
      el.scrollIntoView?.({ block: "start" });
      if (el.querySelector(".pg")) setTimeout(() => window.print(), 50);
    });
  }, [pr, html]);
  const openPr = (w: Pr) => {
    printNow.current = !!w;
    setPr(w);
  };

  const done = people.filter((o) => o.done).length;
  const nx = nextStep(D, R, { online: x.online && !io.ro, ids });
  const TABS: [Tab, string, string][] = [
    ["list", "名單與時段", meets.length + " 位"],
    ["pub", "發布", pub ? "已發布" : "還沒發布"],
    ["ans", "回覆與媒合", done + "/" + people.length],
    ["plan", "排定", fixed.length + "/" + meets.length],
    ["note", "通知", fixed.length ? "可以印" : ""],
  ];
  const bar = (n: number, d: number, cls: string) => (
    <span className="relative inline-block h-1.5 w-24 overflow-hidden rounded-full bg-sunk align-middle">
      <span className={cx("absolute inset-y-0 left-0 rounded-full", cls)} style={{ width: (d ? Math.round((100 * n) / d) : 0) + "%" }} />
    </span>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card className="no-print">
        <h3 className="mb-1.5 flex flex-wrap items-baseline gap-2 text-[17px] font-bold">
          {R.name || "調查"}
          <small className="text-sm font-normal text-mute">{[R.kind, R.d1 ? md(R.d1) + "～" + md(R.d2 || "") : "", R.due ? md(R.due) + " 前回覆" : ""].filter(Boolean).join("・")}</small>
        </h3>
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <span title="老師、家長填好的人數（線上填的、紙本登錄好的都算）">
            已填 <b>{done}</b>/{people.length} 人 {bar(done, people.length, "bg-ok")}
          </span>
          <span title="這位學生的必要出席者都填好了，可以排時間">
            填齊的學生 <b>{ready}</b>/{meets.length} 位 {bar(ready, meets.length, "bg-warn")}
          </span>
          <span>
            排好時間 <b>{fixed.length}</b>/{meets.length} 位 {bar(fixed.length, meets.length, "bg-ink")}
          </span>
          {cms.length > 1 && (
            <label className="ml-auto inline-flex items-center gap-2">
              <span className="text-mute">看</span>
              <Select aria-label="看哪位個管的學生" value={cmF} onChange={(e) => setCmF(e.target.value)}>
                <option value="">全部個管（{R.meets.length} 位學生）</option>
                {cms.map((c) => (
                  <option key={c.k} value={c.k}>
                    {c.name} 個管的（{c.n} 位）
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
        <div className={cx("iepnext", nx.tone)}>
          {nx.tone === "done" ? <CircleCheck size={20} aria-hidden /> : nx.tone === "wait" ? <Hourglass size={20} aria-hidden /> : <ArrowRight size={20} aria-hidden />}
          <p>{nx.text}</p>
          {(tab !== nx.tab || (nx.alt && tab !== nx.alt.tab)) && (
            <span className="flex flex-wrap gap-2">
              {tab !== nx.tab && (
                <Button size="sm" tone="primary" onClick={() => setTab(nx.tab)}>
                  {nx.btn}
                </Button>
              )}
              {nx.alt && tab !== nx.alt.tab && (
                <Button size="sm" onClick={() => setTab(nx.alt!.tab)}>
                  {nx.alt.btn}
                </Button>
              )}
            </span>
          )}
        </div>
        <div role="tablist" aria-label="步驟" className="ieptabs">
          {TABS.map(([k, n, sub], i) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              <span>{"①②③④⑤"[i]}</span>
              {n}
              {sub && <small>{sub}</small>}
              {nx.tab === k && tab !== k && <i className="nextdot" title="下一步在這裡" />}
            </button>
          ))}
        </div>
        {cmF && <p className="mt-2 text-sm text-mute">下面的名單、回覆、排定和印出來的東西都只有這位個管的學生。</p>}
      </Card>
      {tab === "list" && <Adjust D={D} R={R} ed={(fn) => void ed(fn)} meets={meets} />}
      {tab === "pub" && <Publish D={D} R={R} ro={io.ro} onEdit={ed} per={per} setPer={setPer} priv={priv} setPriv={setPriv} only={only} setOnly={setOnly} ids={ids} onPrint={(w) => openPr(w)} />}
      {tab === "ans" && <Answers D={D} R={R} ed={ed} meets={meets} ids={ids} />}
      {tab === "plan" && <Plan D={D} R={R} ed={ed} meets={meets} onPrint={(w) => openPr(w)} />}
      {tab === "note" && (
        <Card className="no-print" title={<H>通知</H>}>
          <Lead>印開會通知單給每位出席的人（老師、家長）。</Lead>
          {!fixed.length ? (
            <p className="text-sm text-mute">排好時間才能印通知</p>
          ) : (
            <NoticeOpts R={R} o={no} setO={setNo} per={per} setPer={setPer}>
              <Button onClick={() => openPr("notice")}>
                <Printer size={16} />
                預覽並印出
              </Button>
            </NoticeOpts>
          )}
          <div className="mt-3">
            <Button size="sm" onClick={() => openPr("blank")} title="姓名、學生、日期、地點留空，手寫用">
              <Printer size={15} />
              印空白通知單
            </Button>
          </div>
        </Card>
      )}
      {pr && (
        <>
          <div className="ieppv no-print flex flex-wrap items-center gap-2">
            <b>預覽：{{ qr: "QR 小單", paper: "紙本時段表", notice: "開會通知", parent: "家長通知單", match: "共同空堂表", blank: "空白通知單", mtt: "媒合表（依個管・課表）", mts: "媒合表（依學生・誰不行）" }[pr]}</b>
            <span className="grow" />
            <Button tone="primary" onClick={() => drawQr(outRef.current).then(() => window.print())}>
              <Printer size={16} />
              印出
            </Button>
            <Button onClick={() => openPr("")}>
              <X size={16} />
              關閉預覽
            </Button>
          </div>
          <div id="outArea" ref={outRef} className={cx(!html && "no-print")} dangerouslySetInnerHTML={{ __html: html || '<p class="note">沒有要印的</p>' }} />
        </>
      )}
    </div>
  );
}
