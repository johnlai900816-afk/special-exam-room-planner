"use client";
/* 會議設定（舊版 iep.js settings()，只有管理者）：必要出席的身分、邀請資源班科目的原班任課老師、每場都邀請的人（行政）、導師、
   排時段時「盡量不要抽出來開會」與「適合開會」的科目（D.settings.iepAvoidSubj／iepPreferSubj，舊版沒有畫面，用預設）。
   存在：D.iep.cfg → staff/iep；導師 D.classHead → classes/{班}.head；科目 → 學期設定。寫入一律 planOnD → applyOps（每份帶 rev）。
   改了只影響之後帶入的出席名單（已經建立的調查不會自動改，要在那份調查按「照名冊重新帶入」）。 */
import { X } from "lucide-react";
import { useState } from "react";
import { useAdmin } from "@/components/AdminShell";
import { useApply } from "@/components/admin/useApply";
import { toast } from "@/components/Toast";
import { Button, Card, Input, Note, Select, SectionTitle, Textarea } from "@/components/ui";
import { IEP, type Round } from "@/lib/iep";
import { diffHeads, parseHeads } from "@/lib/nx/iepHead";
import { nowOf, parseGrid, srcOf, type IepSrc } from "@/lib/nx/iepNow";
import { iepLeft } from "@/lib/nx/term";
import { useIep } from "./useIep";
import type { RcData } from "@/lib/types";

/** 名冊上找得到這位老師（IEP.tKey 是 t: 開頭）；找不到的導師不會收到填空堂邀請、也不會標他的課 */
const onRoster = (D: RcData, name: string) => IEP.tKey(D, name).startsWith("t:");
const ymd = (d: Date) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const mdOf = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? +s.slice(5, 7) + "/" + +s.slice(8, 10) : "");

const list = (v: string) => [...new Set(v.split(/[、,，;；\s]+/).map((x) => x.trim()).filter(Boolean))];

export function IepSettings() {
  const { D, ro } = useAdmin();
  const { edit } = useApply();
  const [t, setT] = useState("");
  const [n, setN] = useState("");
  const [r, setR] = useState("");
  const lock = ro("staff");
  // 顯示用：不要改到畫面上那份 D（ensure 會補預設值）
  const view = JSON.parse(JSON.stringify(D)) as RcData;
  const c = IEP.ensure(view).cfg;
  const head = (view.classHead || {}) as Record<string, string>;
  const cls = [...new Set(D.students.map((s) => String(s.cls)))].sort();
  const S = (D.settings || {}) as { iepAvoidSubj?: string[]; iepPreferSubj?: string[] };
  const teachers = [...D.teachers].sort((a, b) => (a.role === "資源班" ? 0 : 1) - (b.role === "資源班" ? 0 : 1));
  const cfg = (fn: (c: ReturnType<typeof IEP.ensure>["cfg"], d: RcData) => unknown, done = "已存檔") => edit((d) => fn(IEP.ensure(d).cfg, d), done);
  // 2026-12 板橋：改出席名單的設定不會改到已經建立的調查，存檔時講清楚（toast 4 秒就消失，改的那張卡片再留一行黃字）
  const left = iepLeft(D).n;
  const later = "之後新建的調查會用新設定" + (left ? "；進行中的 " + left + " 份調查可以按下面的按鈕一次套用" : "");
  const io = useIep();
  const [applying, setApplying] = useState(false);
  // 2026-12-17：改完設定，一個按鈕套用到所有進行中的調查（不用一份一份進去按「全部照名冊重新帶入」）
  const applyAll = async () => {
    const today = ymd(new Date());
    const rs = (((D as { iep?: { rounds?: Round[] } }).iep?.rounds || []) as Round[]).filter((r) =>
      (r.meets || []).some((m) => !m.at || String(m.at).slice(0, 10) >= today),
    );
    if (!rs.length || !confirm("把新設定套用到進行中的 " + rs.length + " 份調查？\n\n會照名冊重新帶入出席名單；手動加的家長、專業人員和改過的必要／邀請會保留。")) return;
    setApplying(true);
    let ok = 0;
    for (const r of rs) if (await io.edit(r.id, (d, rr) => void rr.meets.forEach((m) => IEP.rederive(d, rr, m)), { quiet: true })) ok++;
    setApplying(false);
    toast("已套用到 " + ok + " 份調查" + (ok < rs.length ? "（" + (rs.length - ok) + " 份沒有變或沒存到）" : "") + "；已經發連結的，到該調查「② 發布」按「更新線上表單」");
    setHint("");
  };
  const [hint, setHint] = useState("");
  const mark = (where: string) => (ok: boolean) => {
    if (ok && left) setHint(where);
    return ok;
  };
  const cfgP = (where: string, fn: Parameters<typeof cfg>[0], done = later) => cfg(fn, done).then(mark(where));
  const hintNote = (at: string) =>
    hint === at ? (
      <div className="mt-3">
        <Note tone="warn">
          設定已存。進行中的調查還是舊的出席名單：
          <Button size="sm" tone="primary" className="ml-2" disabled={applying || io.ro} onClick={() => void applyAll()}>
            {applying ? "套用中…" : "套用到進行中的 " + left + " 份調查"}
          </Button>
        </Note>
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      <Card title="必要出席的身分">
        <div className="flex flex-wrap gap-x-4">
          {IEP.ROLES.map((role) => (
            <label key={role} className="inline-flex min-h-10 items-center gap-1.5 text-[15px]">
              <input type="checkbox" className="size-5" disabled={lock} checked={!!c.req[role]} onChange={(e) => {
                  const on = e.target.checked ? 1 : 0;
                  void cfgP("req", (x) => void (x.req[role] = on));
                }} />
              {role}
            </label>
          ))}
        </div>
        <label className="mt-2 flex min-h-10 items-center gap-1.5 text-[15px]">
          <input type="checkbox" className="size-5" disabled={lock} checked={!!c.subj} onChange={(e) => {
              const on = e.target.checked ? 1 : 0;
              void cfgP("req", (x) => void (x.subj = on));
            }} />
          邀請資源班科目的原班任課老師
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-x-4">
          <span className="text-sm text-mute">不邀請</span>
          {["資源班", "導師", "任課"].map((role) => (
            <label key={role} className="inline-flex min-h-10 items-center gap-1.5 text-[15px]">
              <input
                type="checkbox"
                className="size-5"
                disabled={lock}
                checked={(c.skip || []).includes(role)}
                onChange={(e) => {
                  // 值先記下來：存檔排隊，輪到時勾選框已經畫回舊的（2026-12-17）
                  const on = e.target.checked;
                  void cfgP(
                    "req",
                    (x) => {
                      const s = new Set(x.skip || []);
                      if (on) s.add(role);
                      else s.delete(role);
                      if (s.size) x.skip = [...s];
                      else delete x.skip;
                    },
                    on ? "之後帶入的出席名單不會有" + role + (left ? "；進行中的 " + left + " 份調查可以按下面的按鈕一次套用" : "") : later,
                  );
                }}
              />
              {role}
            </label>
          ))}
        </div>
        {hintNote("req")}
      </Card>

      <Card title="開會通知單">
        <label className="flex flex-wrap items-center gap-2 text-[15px]">
          <span className="text-sm text-mute">聯絡電話</span>
          <Input
            className="min-w-0 flex-1"
            aria-label="開會通知單的聯絡電話"
            disabled={lock}
            placeholder="例：02-1234-5678 轉 123"
            defaultValue={c.phone || ""}
            key={"ph" + (c.phone || "")}
            onBlur={(e) => {
              const v = e.target.value.trim().slice(0, 80);
              if (v === (c.phone || "")) return;
              void cfg((x) => {
                if (v) x.phone = v;
                else delete x.phone;
              });
            }}
          />
        </label>
      </Card>

      <Card title="每場都邀請">
        {c.admin.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <thead className="bg-sunk text-left text-[13px] text-mute">
                <tr>
                  <th className="px-2 py-2 font-normal">姓名</th>
                  <th className="px-2 py-2 font-normal">職稱</th>
                  <th className="px-2 py-2 font-normal">必要</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {c.admin.map((a, i) => (
                  <tr key={a[0]} className="border-b border-line">
                    <td className="px-2 py-1.5">{IEP.pName(D, null, a[0])}</td>
                    <td className="px-2 py-1.5">
                      <Input
                        className="w-32"
                        aria-label="職稱"
                        disabled={lock}
                        defaultValue={a[1] || ""}
                        key={a[0] + a[1]}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v !== (a[1] || "")) void cfgP("admin", (x) => void (x.admin[i] && (x.admin[i][1] = v)));
                        }}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input type="checkbox" className="size-5" aria-label="必要" disabled={lock} checked={!!a[2]} onChange={(e) => {
                          const on = e.target.checked ? 1 : 0;
                          void cfgP("admin", (x) => void (x.admin[i] && (x.admin[i][2] = on)));
                        }} />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button type="button" aria-label="移除" disabled={lock} className="inline-flex size-10 items-center justify-center rounded-full text-mute hover:bg-hover" onClick={() => cfgP("admin", (x) => void x.admin.splice(i, 1), "已移除。" + later)}>
                        <X size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-mute">還沒有（例：輔導主任、特教組長）</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Select aria-label="老師" value={t} disabled={lock} onChange={(e) => setT(e.target.value)}>
            <option value="">選老師…</option>
            {teachers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
          <Input className="w-32" placeholder="或打姓名" aria-label="姓名" value={n} disabled={lock} onChange={(e) => setN(e.target.value)} />
          <Input className="w-28" placeholder="職稱" aria-label="職稱" value={r} disabled={lock} onChange={(e) => setR(e.target.value)} />
          <Button
            disabled={lock}
            onClick={() => {
              const k = t ? "t:" + t : n.trim() ? IEP.tKey(D, n.trim()) : "";
              if (!k) return toast("請選老師或打姓名");
              if (c.admin.some((a) => a[0] === k)) return toast("已經在名單裡");
              void cfgP("admin", (x) => void x.admin.push([k, r.trim() || "行政", 0]), "已加入。" + later).then((ok) => ok && (setT(""), setN(""), setR("")));
            }}
          >
            加入
          </Button>
        </div>
        {hintNote("admin")}
      </Card>

      <Card title="排時段的科目提示">
        <p className="mb-2 text-sm text-mute">原班課表上的這些科目，挑時段時標出來（「勾選建議時段」只挑適合的）。用頓號隔開；空白＝用預設。</p>
        <div className="grid max-w-[720px] grid-cols-1 items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr]">
          <span className="text-[13px] text-mute">盡量不要抽出來</span>
          <Input
            aria-label="盡量不要抽出來開會的科目"
            disabled={ro("term")}
            placeholder={IEP.AVOID_DEF.join("、")}
            defaultValue={(S.iepAvoidSubj || []).join("、")}
            key={"a" + (S.iepAvoidSubj || []).join()}
            onBlur={(e) => {
              const v = list(e.target.value);
              if (v.join() === (S.iepAvoidSubj || []).join()) return;
              void edit((d) => (v.length ? (d.settings.iepAvoidSubj = v) : delete d.settings.iepAvoidSubj));
            }}
          />
          <span className="text-[13px] text-mute">適合開會</span>
          <Input
            aria-label="適合開會的科目"
            disabled={ro("term")}
            placeholder={IEP.PREFER_DEF.join("、")}
            defaultValue={(S.iepPreferSubj || []).join("、")}
            key={"p" + (S.iepPreferSubj || []).join()}
            onBlur={(e) => {
              const v = list(e.target.value);
              if (v.join() === (S.iepPreferSubj || []).join()) return;
              void edit((d) => (v.length ? (d.settings.iepPreferSubj = v) : delete d.settings.iepPreferSubj));
            }}
          />
        </div>
      </Card>

      <NowTimetable D={D} lock={ro("term")} edit={edit} />

      <div>
        <SectionTitle no={1}>導師</SectionTitle>
        <Card>
          <datalist id="iuTN">
            {D.teachers.map((x) => (
              <option key={x.id} value={x.name} />
            ))}
          </datalist>
          <HeadPaste
            D={D}
            cur={head}
            lock={ro("classes")}
            onApply={(h) =>
              edit((d) => {
                const hh = (d.classHead = (d.classHead || {}) as Record<string, string>);
                Object.assign(hh, h);
              }, "已匯入 " + Object.keys(h).length + " 班導師。" + later).then(mark("head"))
            }
          />
          {!cls.length ? (
            <p className="text-sm text-mute">名冊還沒有學生</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-4 gap-y-2">
              {cls.map((k) => (
                <div key={k}>
                  <label className="flex items-center gap-2">
                    <b className="min-w-[3em]">{k}</b>
                    <Input
                      className="min-w-0 flex-1"
                      list="iuTN"
                      aria-label={k + " 導師"}
                      disabled={ro("classes")}
                      defaultValue={head[k] || ""}
                      key={k + (head[k] || "")}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v === (head[k] || "")) return;
                        void edit((d) => {
                          const h = (d.classHead = (d.classHead || {}) as Record<string, string>);
                          if (v) h[k] = v;
                          else delete h[k];
                        }, later).then(mark("head"));
                      }}
                    />
                  </label>
                  {head[k] && !onRoster(D, head[k]) && <p className="ml-[3.5em] text-[13px] text-bad">名冊裡找不到這位老師（請從清單選名冊上的姓名）</p>}
                </div>
              ))}
            </div>
          )}
          {hintNote("head")}
        </Card>
      </div>
    </div>
  );
}

/** 貼上導師名單：從 Excel 複製「班級、導師」兩欄貼上，先看新增幾班、換人幾班，再匯入 */
function HeadPaste({ D, cur, lock, onApply }: { D: RcData; cur: Record<string, string>; lock: boolean; onApply(h: Record<string, string>): unknown }) {
  const [txt, setTxt] = useState("");
  const P = txt.trim() ? parseHeads(txt) : null;
  const d = P ? diffHeads(cur, P.heads) : null;
  const n = P ? Object.keys(P.heads).length : 0;
  return (
    <details className="mb-3">
      <summary className="flex min-h-10 cursor-pointer items-center text-[15px] text-blue">貼上導師名單</summary>
      <Textarea
        className="mt-2 w-full"
        rows={5}
        aria-label="導師名單"
        placeholder={"701\t王小明\n702\t陳小華"}
        value={txt}
        disabled={lock}
        onChange={(e) => setTxt(e.target.value)}
      />
      {P && n > 0 && (
        // 2026-12 板橋：逐班列出讀到的姓名，匯入前看得出「王　明」有沒有被切成「王」
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {Object.keys(P.heads)
            .sort()
            .map((k) => (
              <li key={k} className={onRoster(D, P.heads[k]) ? "" : "text-bad"}>
                {k} {P.heads[k]}
                {onRoster(D, P.heads[k]) ? "" : "（名冊裡找不到）"}
              </li>
            ))}
        </ul>
      )}
      {P && d && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <span>
            {n} 班：新增 {d.add.length}、換人 {d.change.length}、一樣 {d.same}
          </span>
          {d.change.length > 0 && <span className="text-warn">換人：{d.change.map((k) => k + " " + cur[k] + "→" + P.heads[k]).join("、")}</span>}
          {P.bad.length > 0 && <span className="text-bad">看不懂：{P.bad.slice(0, 5).join("／")}{P.bad.length > 5 ? "…" : ""}</span>}
          <Button
            size="sm"
            disabled={lock || !(d.add.length + d.change.length)}
            onClick={async () => {
              await onApply(P.heads);
              setTxt("");
            }}
          >
            匯入
          </Button>
        </div>
      )}
    </details>
  );
}

/** 目前課表（排時段用）：排課系統裡是下學期時，這學期實際的資源班課表在這裡登錄，IEP 調查就會避開這些節次 */
function NowTimetable({ D, lock, edit }: { D: RcData; lock: boolean; edit: (fn: (d: RcData) => unknown, done?: string) => unknown }) {
  const src = srcOf(D);
  const now = nowOf(D);
  const at = String((D.settings as { iepNowAt?: string } | undefined)?.iepNowAt || "");
  const P = D.periods || [];
  const ts = D.teachers.filter((t) => t.role === "資源班");
  const [open, setOpen] = useState("");
  const [txt, setTxt] = useState("");
  const setSrc = (v: IepSrc) =>
    edit((d) => {
      const st = d.settings as Record<string, unknown>;
      if (v) st.iepSrc = v;
      else delete st.iepSrc;
    }, "已存檔");
  const setCells = (tid: string, cells: Record<string, string>, msg: string) =>
    edit((d) => {
      const st = d.settings as Record<string, unknown>;
      const all = { ...((st.iepNow as Record<string, Record<string, string>>) || {}) };
      if (Object.keys(cells).length) all[tid] = cells;
      else delete all[tid];
      if (Object.keys(all).length) st.iepNow = all;
      else delete st.iepNow;
      // 2026-12 板橋：記下登錄的日期，畫面上提醒「正在用哪天登錄的課表」
      if (Object.keys(all).length) st.iepNowAt = ymd(new Date());
      else delete st.iepNowAt;
    }, msg);
  const parsed = open && txt.trim() ? parseGrid(txt, P) : null;
  return (
    <Card title="目前課表（排時段用）">
      <div className="flex flex-wrap gap-x-4">
        {(
          [
            ["", "用排課系統的正式課表"],
            ["now", "用目前課表"],
            ["both", "兩個都算"],
          ] as [IepSrc, string][]
        ).map(([v, n]) => (
          <label key={v || "sys"} className="inline-flex min-h-10 items-center gap-1.5 text-[15px]">
            <input type="radio" name="iepSrc" className="size-5" disabled={lock} checked={src === v} onChange={() => setSrc(v)} />
            {n}
          </label>
        ))}
      </div>
      {src === "" && <p className="mt-1 text-sm text-mute">排課系統裡排的是下學期時，改成「用目前課表」</p>}
      {src !== "" && (
        <div className="mt-2">
          <Note tone="warn">
            {!Object.keys(now).length
              ? "選了「" + (src === "now" ? "用目前課表" : "兩個都算") + "」，但還沒有登錄任何老師的目前課表：資源班老師在這裡的課不會被扣掉。"
              : "正在用" + (at ? " " + mdOf(at) + " 登錄的" : "之前登錄的") + "目前課表" + (src === "both" ? "（加上排課系統的課表）" : "，不是排課系統的課表") + "。開學換了課表，要重新登錄，或改回「用排課系統的正式課表」。"}
          </Note>
        </div>
      )}
      <div className="mt-3 flex flex-col gap-2">
        {ts.map((t) => {
          const c = now[t.id] || {};
          const n = Object.keys(c).length;
          const isOpen = open === t.id;
          return (
            <div key={t.id} className="rounded-xl border border-line">
              <button type="button" className="flex min-h-11 w-full items-center gap-2 px-3 text-left" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? "" : t.id); setTxt(""); }}>
                <b>{t.name}</b>
                <span className={n ? "text-sm text-ink2" : "text-sm text-warn"}>{n ? n + " 節有課" : "還沒登錄"}</span>
              </button>
              {isOpen && (
                <div className="border-t border-line p-3">
                  <div className="overflow-x-auto">
                    <table className="text-sm">
                      <thead>
                        <tr className="text-[13px] text-mute">
                          <th />
                          {["一", "二", "三", "四", "五"].map((w) => (
                            <th key={w} className="px-1 py-1 font-normal">{w}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {P.map((p) => (
                          <tr key={p.id}>
                            <th className="pr-2 text-left text-[13px] font-normal whitespace-nowrap text-mute">{p.name}</th>
                            {[0, 1, 2, 3, 4].map((d) => {
                              const k = d + "-" + p.id;
                              const v = c[k];
                              return (
                                <td key={k} className="p-0.5">
                                  <button
                                    type="button"
                                    disabled={lock}
                                    aria-pressed={v != null}
                                    aria-label={"星期" + "一二三四五"[d] + p.name}
                                    title={v || ""}
                                    className={"h-10 w-[4.5rem] overflow-hidden rounded-lg border px-1 text-[12px] leading-tight " + (v != null ? "border-ink bg-ink text-on-ink" : "border-line2 bg-card text-mute")}
                                    onClick={() => {
                                      const nc = { ...c };
                                      if (v != null) delete nc[k];
                                      else nc[k] = "";
                                      void setCells(t.id, nc, "已存檔");
                                    }}
                                  >
                                    {v != null ? v || "有課" : ""}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <details className="mt-2">
                    <summary className="flex min-h-10 cursor-pointer items-center text-[15px] text-blue">從 Excel 貼上這位老師的課表</summary>
                    <Textarea className="mt-1 w-full" rows={6} aria-label={t.name + " 的課表"} value={txt} disabled={lock} onChange={(e) => setTxt(e.target.value)} placeholder={"\t一\t二\t三\t四\t五\n第1節\t7A國文\t\t8B數學\t\t"} />
                    {parsed && (
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                        <span>{Object.keys(parsed.cells).length} 節有課</span>
                        {parsed.bad.length > 0 && <span className="text-bad">對不到節次：{parsed.bad.slice(0, 3).join("／")}</span>}
                        <Button size="sm" disabled={lock || !Object.keys(parsed.cells).length} onClick={async () => { await setCells(t.id, parsed.cells, "已登錄 " + t.name + " " + Object.keys(parsed.cells).length + " 節"); setTxt(""); }}>
                          取代成這份
                        </Button>
                      </div>
                    )}
                  </details>
                  {n > 0 && (
                    <Button size="sm" tone="ghost" className="mt-2" disabled={lock} onClick={() => confirm("清掉 " + t.name + " 的目前課表？") && setCells(t.id, {}, "已清掉")}>
                      清掉
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
