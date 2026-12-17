"use client";
/* 一次調查的「發布」（舊版 iep.js qrSec）：印 QR 小單（一張 3／4／6 份）、LINE 訊息、每個人的狀態、
   發布／更新線上表單／結束調查、重新產生（這台電腦沒有鑰匙時）。
   新版另外有「填空堂」：出席的老師登入就看得到，不用連結（R.inv）。
   2026-12 板橋：每個連結只屬於本人，LINE 一人一則、不做「全部貼到群組」；手機上一人一張卡片，QR 用置中的大圖。 */
import { Copy, QrCode, RefreshCw, Send, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { failText, toast } from "@/components/Toast";
import { Badge, Button, Card, Note, Select } from "@/components/ui";
import { IEP, type PersonSheet, type Round } from "@/lib/iep";
import { closeOnline, once, publish, pull, regen, syncKeys, urlOf } from "@/lib/nx/iepOnline";
import { paperSet, togglePaper } from "@/lib/nx/iepPaper";
import { inMeets } from "@/lib/nx/iepCm";
import { formStale } from "@/lib/nx/iepNext";
import { isParent, lineText, meetLineText, parentLineText, teacherLineText, type Per } from "@/lib/nx/iepPrint";
import type { RcData } from "@/lib/types";
import { useDrawQr } from "./QrSlips";
import { useIepSource } from "./useIep";

export type Priv = "full" | "cls" | "mask";
export const PRIV_OPTS: [Priv, string][] = [
  ["full", "班級座號＋姓名"],
  ["cls", "只印班級座號"],
  ["mask", "姓名遮字"],
];

/** LINE 訊息裡學生怎麼寫：跟調查的「學生顯示」（線上頁也是這樣）；不印全名（2026-12 板橋：訊息容易被轉傳） */
export const linePrivOf = (R: Round): Priv => (R.priv === "mask" ? "mask" : "cls");
/** 承辦自己（老師開的調查）：不用傳連結給自己，下一步提示會請他自己填 */
export const hostKeyOf = (D: RcData, R: Round): string => {
  const h = IEP.hostId(D, R);
  return h ? "t:" + h : "";
};
/** 每個連結只能給本人（貼到群組，別人點了可以替他填；家長的只能送出一次） */
export const ONE_BY_ONE = "每一則都有這個人自己的連結，請一則一則傳給本人，不要貼到群組：別人點了可以替他填，家長的連結還只能送出一次。";

const copyText = (t: string, msg: string) => navigator.clipboard?.writeText(t).then(() => toast(msg), () => toast("沒辦法自動複製，請手動複製"));

export function Publish({ D, R, ro, onEdit, per, setPer, priv, setPriv, only, setOnly, cmSel, ids = null, onPrint }: {
  D: RcData;
  R: Round;
  ro: boolean;
  onEdit(fn: (D: RcData, R: Round) => void | false | Promise<void | false>): Promise<boolean>;
  per: Per;
  setPer(v: Per): void;
  priv: Priv;
  setPriv(v: Priv): void;
  only: boolean;
  setOnly(v: boolean): void;
  /** 只印哪位個管的學生（RoundPage 的選單；只有一位個管時是 null） */
  cmSel?: ReactNode;
  /** 只看某位個管的學生（RoundPage 上面的「看」）；null＝全部 */
  ids?: Set<string> | null;
  onPrint(w: "qr" | "paper" | "parent"): void;
}) {
  const x = useIepSource();
  const [qr, setQr] = useState("");
  const [busyBtn, setBusyBtn] = useState(false);
  const ok = x.online && !ro;
  const list = IEP.webPeople(D, R);
  const shown = list.filter((o) => inMeets(o, ids));
  const pg = IEP.progress(D, R);
  const st = new Map(pg.people.map((o) => [o.k, o.done]));
  // 填過、之後又加了時段還沒補填的格子數
  const more = new Map(pg.people.map((o) => [o.k, o.more || 0]));
  const pub = (R.pub || []).length;
  // 發布之後改了時段、名單或期限：大家手機上看到的還是舊的（舊的調查單沒有簽章＝不知道，不提醒）
  const stale = formStale(D, R);
  const miss = [!R.due && "回覆期限", !R.slots.length && "時段", !R.meets.length && "學生"].filter(Boolean) as string[];
  const over = IEP.pubLimits(D, R);
  const noKey = pub ? list.filter((o) => R.tokH?.[o.k] && !urlOf(R, o.k)) : [];
  // 還沒填過的才需要換新連結（只是要補填新時段的，舊連結照樣能用）
  const noKeyTodo = noKey.filter((o) => !st.get(o.k) && !more.get(o.k));
  const teachers = list.filter((o) => o.k.startsWith("t:"));
  const inv = Object.values(x.data.records.iepInvite).filter((v) => v.roundId === R.id);
  const paper = paperSet(D, R);
  const hostK = hostKeyOf(D, R);
  const linePriv = linePrivOf(R);
  const host = IEP.hostLabel(D, R) || "";
  // 「印老師的 QR 小單」會印幾位（和 RoundPage 的預覽同一個條件：有連結、不是家長、沒選紙本、勾「只印還沒填的」時跳過填好的）
  const qrN = shown.filter((o) => !isParent(o) && !paper.has(o.k) && (!only || !st.get(o.k)) && urlOf(R, o.k)).length;
  const qrO = qr ? shown.find((o) => o.k === qr) : undefined;
  const qrUrl = qrO && pub ? urlOf(R, qrO.k) : "";
  const qrRef = useDrawQr(qrUrl);
  useEffect(() => {
    if (!qr) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setQr("");
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [qr]);

  const run = async (f: () => Promise<void>) => {
    setBusyBtn(true);
    try {
      await f();
    } catch (e) {
      toast(failText(e));
    } finally {
      setBusyBtn(false);
    }
  };
  const doPublish = () =>
    run(async () => {
      if (IEP.expMs(R) < Date.now()) return toast("回覆期限已經過了，發布不了。請到「① 名單與時段」把回覆期限改到今天以後。");
      let n = 0;
      const step = once((d, r) => publish(x.scope, d, r));
      if (
        await onEdit(async (d, r) => {
          n = await step(d, r);
        })
      )
        toast("已發布 " + n + " 份");
    });
  // 全部連結：只給承辦自己留存（2026-12 板橋：貼到群組，別人點了可以替他填）
  const copyLinks = () => {
    const L = shown.map((o) => [IEP.salute(o.name, o.meets.map((y) => y.role).join("、"), o.teacher), urlOf(R, o.k)]).filter((y) => y[1]);
    if (!L.length) return toast("這台電腦沒有連結");
    if (!confirm("複製 " + L.length + " 個人的連結，給您自己留存用。\n\n" + ONE_BY_ONE + "\n\n要傳給大家，請用下面的「LINE 訊息」一則一則傳。")) return;
    copyText((R.kind || "IEP 會議") + "時間調查的連結（承辦留存，請勿轉傳）：\n" + L.map((y) => y[0] + "：" + y[1]).join("\n"), "已複製 " + L.length + " 個連結");
  };
  const privSel = (
    <Select aria-label="學生怎麼印" value={priv} onChange={(e) => setPriv(e.target.value as Priv)}>
      {PRIV_OPTS.map(([v, n]) => (
        <option key={v} value={v}>
          {n}
        </option>
      ))}
    </Select>
  );

  /* ── 每個人的一列（電腦是表格、手機是卡片，內容一樣） ── */
  const status = (o: PersonSheet) => (
    <>
      {st.get(o.k) ? <Badge tone="ok">已填</Badge> : more.get(o.k) ? <Badge tone="warn">要補填 {more.get(o.k)} 個新時段</Badge> : <span className="text-mute">還沒填</span>}
      {(st.get(o.k) || more.get(o.k)) && !ro && (
        <button type="button" className="ml-1 text-sm text-mute underline" aria-label={"清掉 " + o.name + " 填的"} onClick={() => clearOne(o)}>
          清掉
        </button>
      )}
    </>
  );
  const clearOne = (o: PersonSheet) => {
    // 家長（不是名冊上的老師）的連結只能送出一次：要重填就得換新連結
    const oneTime = !o.teacher && pub > 0 && !!R.tokH?.[o.k] && ok;
    if (oneTime) {
      if (!confirm("清掉 " + o.name + " 填的時間？\n\n會變回「還沒填」，排時間不會用到。\n家長的連結只能送出一次，所以會順便換一個新連結（舊的連結和已經印好的 QR 會失效），要把新的連結或 QR 再給他一次。")) return;
      const step = once((d, r) => regen(x.scope, d, r, [o.k]));
      void run(async () => {
        const done = await onEdit(async (d, r) => {
          await pull(x.scope, d, r); // 先讀回他最新的，清掉才不會之後又冒出來
          await step(d, r);
          IEP.clearWeb(r, o.k);
        });
        if (done) toast("清掉了，也換好新連結，記得把新的連結或 QR 給他");
      });
      return;
    }
    if (confirm("清掉 " + o.name + " 填的時間？\n\n會變回「還沒填」，排時間不會用到。\n他用原本的連結打開，還會看到之前勾的格子；請他改好再按一次「送出」。"))
      void onEdit(async (d, r) => {
        if ((r.pub || []).length) await pull(x.scope, d, r); // 先讀回他最新的，清掉才不會之後又冒出來
        IEP.clearWeb(r, o.k);
      }).catch((e) => toast(failText(e)));
  };
  // 方式：線上（連結、QR、LINE）或紙本（2026-12 板橋：以前寫「QR」，老師用 LINE 連結也算線上）
  const modeBtn = (o: PersonSheet) => (
    <button
      type="button"
      disabled={ro}
      aria-pressed={paper.has(o.k)}
      aria-label={o.name + " 要紙本"}
      className={"min-h-9 rounded-full border px-3 text-[13px] " + (paper.has(o.k) ? "border-ink bg-ink text-on-ink" : "border-line2 bg-card text-ink2")}
      onClick={() => void onEdit((_, r) => togglePaper(r, o.k))}
    >
      {paper.has(o.k) ? "紙本" : "線上"}
    </button>
  );
  const regenBtn = (o: PersonSheet) =>
    pub > 0 && R.tokH?.[o.k] && ok ? (
      <Button
        size="sm"
        tone="ghost"
        disabled={busyBtn}
        onClick={() =>
          confirm("幫 " + o.name + " 換一個新連結？\n\n他手上的舊連結（含已經印好的 QR）會失效，換好之後要把新的連結或 QR 再給他一次。") &&
          run(async () => {
            // 已經填過的（例：測試亂填）：問要不要一起清掉，清掉才會變回「還沒填」、排時間也不會用到舊的
            const clr = !!(st.get(o.k) || more.get(o.k)) && confirm(o.name + " 之前填過了。要一起清掉之前填的嗎？\n（清掉：變回「還沒填」，排時間不會用到舊的；不清：重填後新的會蓋過舊的）");
            const step = once((d, r) => regen(x.scope, d, r, [o.k]));
            if (
              await onEdit(async (d, r) => {
                await step(d, r);
                if (clr) IEP.clearWeb(r, o.k);
              })
            )
              toast("換好了，記得把新的連結或 QR 給 " + o.name);
          })
        }
      >
        重新產生
      </Button>
    ) : null;
  const actions = (o: PersonSheet, url: string) =>
    url ? (
      <>
        <Button size="sm" tone="ghost" aria-label={"複製 " + o.name + " 的連結"} onClick={() => copyText(url, "已複製 " + o.name + " 的連結")}>
          <Copy size={15} />
          複製連結
        </Button>
        <Button size="sm" tone="ghost" aria-label={"顯示 " + o.name + " 的 QR"} aria-expanded={qr === o.k} onClick={() => setQr(o.k)}>
          <QrCode size={15} />
          顯示 QR
        </Button>
        {!st.get(o.k) && o.k !== hostK && (
          <Button size="sm" tone="ghost" title="複製一則提醒（有他自己的連結），再用 LINE 傳給他" onClick={() => copyText(lineText(D, R, o, url, { priv: linePriv, host, remind: true }), "已複製給 " + o.name + " 的提醒")}>
            提醒
          </Button>
        )}
      </>
    ) : null;

  return (
    <Card className="no-print" title={<>發布 {pub > 0 && <small className="text-sm font-normal text-mute">已發布 {pub} 份{R.pubAt ? "・" + new Date(R.pubAt).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}</small>}</>}>
      <div className="flex flex-col gap-3">
        {ok && (
          <p className="text-[15px] leading-relaxed text-ink2">
            {!pub ? (
              <>按「發布連結」，系統會幫每位老師、家長各做一個自己的連結和 QR；之後再用 LINE 傳給他們，或印出來發。</>
            ) : (
              <>
                連結做好了。<b>老師</b>：按下面「LINE 訊息」用 LINE 傳，點開就能填；<b>家長</b>：印家長通知單或傳 LINE；<b>不用手機的人</b>：在表格「方式」點成「紙本」，印紙本時段表。
              </>
            )}
          </p>
        )}
        {/* 2026-12 板橋：紙本只打 ╳（沒打的都當作可以），和「其餘都可」同一個規則 */}
        {ok && paper.size > 0 && <Note>紙本上只打「╳」，沒打 ╳ 的格子都當作可以。收回後到「③ 回覆與媒合」→「依人」：把他打 ╳ 的格子點兩下變成 ╳，最後按「其餘都可」。</Note>}
        {!ok && (
          <>
            <p className="text-sm text-mute">{x.demo ? "範例資料不能發布線上連結。" : ro ? "過渡期不能發布線上連結。" : "線上連結要先登入。"}可以印紙本時段表給每個人填。</p>
            <div className="flex flex-wrap items-center gap-2">
              {privSel}
              <Button tone="primary" disabled={!R.slots.length} onClick={() => onPrint("paper")}>
                印紙本時段表
              </Button>
            </div>
          </>
        )}
        {miss.length > 0 && <Note tone="warn">還沒填：{miss.join("、")}</Note>}
        {ok && stale && miss.length === 0 && (
          <Note tone="warn">
            <b>您改過時段、名單或期限，大家手機上看到的還是舊的。</b>請按下面的「更新線上表單」。連結和 QR 都不會變，不用重發。更新好之後，已經填好的人打開連結會看到新加的時段標著「新」，再用 LINE 請他們補填（更新之前先不要傳）。
          </Note>
        )}
        {over.length > 0 && <Note tone="warn">{over.map((o) => IEP.pubLimitText(o)).join("；")}</Note>}
        {noKey.length > 0 && (
          <Note tone={noKeyTodo.length ? "warn" : "default"}>
            <b>這台電腦看不到 {noKey.length} 位的連結：</b>
            {noKey
              .slice(0, 8)
              .map((o) => o.name + (st.get(o.k) ? "（已填）" : ""))
              .join("、")}
            {noKey.length > 8 ? " 等 " + noKey.length + " 位" : ""}
            <br />
            {!noKeyTodo.length ? (
              <>他們都已經填好了，不用處理。</>
            ) : x.admin ? (
              <>
                連結是在另一台電腦產生的，還沒存到雲端；<b>對方手上的連結還是可以用</b>。
                <br />
                怎麼辦：請到當初產生連結的那台電腦，打開這一頁一次，連結會自動存到雲端；回到這台按「再抓一次」就有了。
              </>
            ) : (
              <>
                連結只存在當初發布的那台電腦；<b>對方手上的連結還是可以用</b>。要印 QR 或傳連結，請用那台電腦。
              </>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {x.admin && ok && (
                <Button
                  size="sm"
                  disabled={busyBtn}
                  onClick={() =>
                    run(async () => {
                      const n = await syncKeys(x.scope, [R]);
                      toast(n ? "拿到 " + n + " 位的連結" : "雲端還沒有，請到產生連結的那台電腦打開這一頁");
                    })
                  }
                >
                  <RefreshCw size={15} />
                  再抓一次
                </Button>
              )}
              {noKeyTodo.length > 0 && ok && (
                <Button
                  size="sm"
                  disabled={busyBtn}
                  onClick={() =>
                    confirm(
                      "找不到那台電腦，幫還沒填的 " + noKeyTodo.length + " 位換新連結？\n\n" + noKeyTodo.map((o) => o.name).join("、") + "\n\n他們手上的舊連結會失效，換好之後要把新的連結或 QR 再給他們一次。",
                    ) &&
                    run(async () => {
                      const step = once((d, r) => regen(x.scope, d, r, noKeyTodo.map((o) => o.k)));
                      if (await onEdit(async (d, r) => void (await step(d, r)))) toast("換好了，記得把新的連結或 QR 給他們");
                    })
                  }
                >
                  找不到那台電腦：幫還沒填的 {noKeyTodo.length} 位換新連結
                </Button>
              )}
            </div>
          </Note>
        )}
        {ok && (
          <div className="flex flex-wrap items-center gap-2">
            {pub ? (
              <>
                {cmSel}
                {/* 2026-12 板橋：家長有自己的「家長通知單」，這裡只印老師的 */}
                <Button tone="primary" disabled={!qrN} onClick={() => onPrint("qr")}>
                  印老師的 QR 小單（{qrN} 位）
                </Button>
                {paper.size > 0 && <Button onClick={() => onPrint("paper")}>印紙本（{paper.size} 位）</Button>}
                <Select aria-label="一張幾份" value={String(per)} onChange={(e) => setPer(+e.target.value as Per)}>
                  <option value="3">一張 3 份</option>
                  <option value="4">一張 4 份</option>
                  <option value="6">一張 6 份</option>
                </Select>
                <Button tone={stale ? "primary" : undefined} disabled={busyBtn || miss.length > 0 || over.length > 0} onClick={doPublish} title="改了學生、日期或節次之後按這裡，大家打開連結看到的才會是新的；連結和 QR 不會變">
                  更新線上表單
                </Button>
                <small className="basis-full text-sm text-mute">「更新線上表單」：改了學生、日期、節次或期限之後按，大家打開連結看到的才會是新的；連結和 QR 不會變。</small>
                <Button
                  tone="danger"
                  disabled={busyBtn}
                  onClick={() =>
                    confirm("結束線上調查？\n\n會先把還沒讀進來的回覆讀進來，然後所有連結和 QR 立刻失效，不能再填。\n已經填好的時間都會留著。") &&
                    run(async () => {
                      // 先讀回最後一批（結束時線上的回覆會刪掉，沒讀進來的就不見了）
                      let got = -1;
                      const ok1 = await onEdit(async (d, r) => {
                        got = await pull(x.scope, d, r);
                        if (!got) return false;
                      });
                      if (got < 0 || (got > 0 && !ok1)) return toast("還沒結束：最後的回覆沒有存成功，請再按一次「結束調查」");
                      const step = once((_, r) => closeOnline(x.scope, r));
                      if (await onEdit(async (d, r) => void (await step(d, r)))) toast((got ? "讀進 " + got + " 份新的回覆，" : "") + "調查已結束，舊連結都失效了");
                    })
                  }
                >
                  結束調查
                </Button>
              </>
            ) : (
              <Button tone="primary" disabled={busyBtn || miss.length > 0 || over.length > 0} onClick={doPublish}>
                發布連結
              </Button>
            )}
          </div>
        )}
        {ok && pub > 0 && (
          <details>
            <summary className="cursor-pointer text-sm text-blue">列印選項</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {privSel}
              <label className="inline-flex min-h-10 items-center gap-1.5 text-sm">
                <input type="checkbox" className="size-4" checked={only} onChange={(e) => setOnly(e.target.checked)} />
                只印還沒填的
              </label>
              <Button size="sm" onClick={() => onPrint("paper")}>
                印紙本時段表
              </Button>
              <Button size="sm" onClick={copyLinks} title="給承辦自己留存；不要貼到群組">
                <Copy size={15} />
                複製全部連結（自己留存）
              </Button>
            </div>
          </details>
        )}
        {ok && pub > 0 && <TeacherLinePanel D={D} R={R} done={st} ids={ids} />}
        {ok && pub > 0 && (
          <ParentPanel
            D={D}
            R={R}
            done={st}
            ids={ids}
            busy={busyBtn}
            onPrint={() => onPrint("parent")}
            onAdd={() =>
              run(async () => {
                let added = 0,
                  n = 0;
                // 先加家長（存好），再發布：分兩次存，存檔被搶先重做時不會加兩次、也不會連兩次
                const ok1 = await onEdit((d, r) => {
                  added = 0;
                  const req = IEP.ensure(d).cfg.req["家長"] ? 1 : 0;
                  r.meets.forEach((m) => {
                    if (m.p.some((y) => y[1].split("、").includes("家長"))) return;
                    const st = IEP.stuOf(d, m.s);
                    if (!st) return;
                    IEP.addOther(d, r, m, st.name + "家長", "家長", req);
                    added++;
                  });
                  r.par = 1;
                });
                if (!ok1) return;
                const step = once((d, r) => publish(x.scope, d, r));
                if (
                  await onEdit(async (d, r) => {
                    n = await step(d, r);
                  })
                )
                  toast((added ? "已加 " + added + " 位家長、" : "") + "發布 " + n + " 份連結");
              })
            }
          />
        )}

        {/* 填空堂：存檔時會自動更新（useIep），送過之後不用再按（2026-12 板橋） */}
        <div className="flex flex-wrap items-center gap-2">
          {!R.inv && (
            <Button
              size="sm"
              disabled={ro || busyBtn || miss.length > 0 || !teachers.length}
              onClick={() =>
                run(async () => {
                  const done = await onEdit((_, r) => {
                    r.inv = 1;
                  });
                  if (done) toast("已送到 " + teachers.length + " 位老師的填空堂");
                })
              }
            >
              <Send size={15} />
              送到老師的填空堂
            </Button>
          )}
          <span className="text-sm text-mute">
            {R.inv ? "填空堂：出席的老師登入系統就看得到，存檔會自動更新（已送 " + inv.length + " 位・填了 " + inv.filter((v) => v.ansAt).length + " 位）" : "出席的老師登入新版，在「填空堂」就能回覆"}
          </span>
        </div>

        {/* 電腦：表格 */}
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-sunk text-left text-[13px] text-mute">
                <th className="px-2 py-2 font-normal">姓名</th>
                <th className="px-2 py-2 font-normal">學生</th>
                <th className="px-2 py-2 font-normal">狀態</th>
                <th className="px-2 py-2 font-normal">方式</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => {
                const url = pub ? urlOf(R, o.k) : "";
                return (
                  <tr key={o.k} className="border-b border-line">
                    <td className="px-2 py-2">
                      {o.name}
                      <small className="ml-1 text-mute">{[...new Set(o.meets.map((m) => m.role.split("、")[0]))].join("、")}</small>
                    </td>
                    <td className="px-2 py-2 text-mute">{o.meets.map((m) => IEP.stuShow(m.s, "cls")).join("、")}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{status(o)}</td>
                    <td className="px-2 py-2">{modeBtn(o)}</td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap gap-1">
                        {actions(o, url)}
                        {regenBtn(o)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* 手機：一人一張卡片（2026-12 板橋：表格要左右滑，滑過去就看不到是誰） */}
        <ul className="flex flex-col gap-2 sm:hidden">
          {shown.map((o) => {
            const url = pub ? urlOf(R, o.k) : "";
            const rg = regenBtn(o);
            return (
              <li key={o.k} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <b className="text-[15px]">{o.name}</b>
                  <small className="text-mute">{[...new Set(o.meets.map((m) => m.role.split("、")[0]))].join("、")}</small>
                </div>
                <p className="text-sm text-mute">學生：{o.meets.map((m) => IEP.stuShow(m.s, "cls")).join("、")}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  {status(o)}
                  <span className="grow" />
                  {modeBtn(o)}
                </div>
                {(url || rg) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    {actions(o, url)}
                    {rg && (
                      <details className="text-sm">
                        <summary className="cursor-pointer px-2 py-1 text-mute">更多</summary>
                        {rg}
                      </details>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {/* 一個人的 QR：置中大圖，讓對方用手機掃（2026-12 板橋：以前在表格裡，手機上會跑到畫面外） */}
      {qrO && qrUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={qrO.name + " 的 QR"} onClick={() => setQr("")}>
          <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl bg-card p-5" onClick={(e) => e.stopPropagation()}>
            <b className="text-2xl">{qrO.name}</b>
            <p className="text-center text-sm text-mute">請對方打開手機相機（或 LINE 的「掃描 QR 碼」）對準下面的方塊</p>
            <div ref={qrRef} className="flex w-full justify-center">
              <div className="iepqr big" style={{ width: "min(70vw, 280px)", height: "auto" }} data-t={qrUrl} />
            </div>
            <Button onClick={() => setQr("")}>
              <X size={16} />
              關閉
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** LINE 訊息一則：名字、狀態、複製、用 LINE 傳送、內容（老師、家長、提醒、開會通知共用） */
export function LineCard({ name, badge, text }: { name: ReactNode; badge?: ReactNode; text: string }) {
  return (
    <div className="rounded-lg bg-sunk p-3">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <b className="text-sm">{name}</b>
        {badge}
        <Button size="sm" onClick={() => copyText(text, "已複製")}>
          <Copy size={15} />
          複製
        </Button>
        <a className="inline-flex min-h-9 items-center rounded-full bg-[#06c755] px-3 text-sm font-medium text-white" href={"https://line.me/R/share?text=" + encodeURIComponent(text)} target="_blank" rel="noopener noreferrer">
          用 LINE 傳送
        </a>
      </div>
      <pre className="text-sm whitespace-pre-wrap">{text}</pre>
    </div>
  );
}

/** 老師（導師、任課…）的 LINE 訊息：點連結直接填，不用掃 QR（2026-12 板橋）。預設只列還沒填的；承辦自己不列 */
function TeacherLinePanel({ D, R, done, ids }: { D: RcData; R: Round; done: Map<string, string | undefined>; ids: Set<string> | null }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const host = IEP.hostLabel(D, R) || "";
  const priv = linePrivOf(R);
  const hostK = hostKeyOf(D, R);
  const ppl = IEP.webPeople(D, R).filter((o) => !isParent(o) && inMeets(o, ids) && o.k !== hostK);
  const withUrl = ppl.map((o) => [o, urlOf(R, o.k)] as const).filter((y) => y[1]);
  const shown = withUrl.filter(([o]) => all || !done.get(o.k));
  // 這台電腦沒有老師的連結（在別台電腦發布的）：老師還是可以登入系統在「填空堂」填，不用連結（2026-12 板橋）
  if (!withUrl.length)
    return ppl.length && R.inv ? (
      <div className="rounded-xl border border-line p-3 text-[15px]">
        <b>老師</b>：這台電腦看不到老師的連結，但老師不用連結也能填：請他們登入系統 →「我的 IEP」→「填空堂」填寫。
      </div>
    ) : null;
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[15px]">老師</b>
        {R.inv ? <span className="text-sm text-mute">（老師登入系統，在「我的 IEP」→「填空堂」也看得到這份調查）</span> : null}
        <span className="text-sm text-mute">用 LINE 傳連結，點開就能填，不用掃 QR</span>
        <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          LINE 訊息
        </Button>
      </div>
      {open && (
        <div className="mt-3 flex flex-col gap-3">
          <Note>{ONE_BY_ONE}</Note>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              已經填的也列出來
            </label>
            <span className="text-sm text-mute">{shown.length} 位</span>
            {shown.length > 1 && (
              <Button
                size="sm"
                onClick={() =>
                  confirm("把 " + shown.length + " 則一起複製？\n\n" + ONE_BY_ONE) && copyText(shown.map(([o, u]) => teacherLineText(D, R, o, u, { priv, host })).join("\n\n"), "已複製 " + shown.length + " 則")
                }
              >
                <Copy size={15} />
                全部複製
              </Button>
            )}
          </div>
          {!shown.length && <p className="text-sm text-mute">老師都填好了</p>}
          {shown.map(([o, u]) => (
            <LineCard
              key={o.k}
              name={o.name}
              badge={done.get(o.k) ? <Badge tone="ok">已填</Badge> : IEP.webMore(R, o) > 0 ? <Badge tone="warn">要補填新時段</Badge> : null}
              text={teacherLineText(D, R, o, u, { priv, host })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 家長：學校自己選「印通知單」或「傳 LINE 訊息」（2026-12 板橋）。只列這位個管的學生、預設只列還沒填的；家長一人一則，不做全部複製 */
function ParentPanel({ D, R, done, ids, busy, onPrint, onAdd }: { D: RcData; R: Round; done: Map<string, string | undefined>; ids: Set<string> | null; busy: boolean; onPrint(): void; onAdd(): void }) {
  const hasP = (m: Round["meets"][number]) => m.p.some((y) => y[1].split("、").includes("家長"));
  const noParent = !R.meets.some(hasP);
  // 發布後才加進來的學生（2026-12 板橋：新增學生名單後家長沒有連結）
  const lack = noParent ? 0 : R.meets.filter((m) => !hasP(m) && IEP.stuOf(D, m.s)).length;
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const host = IEP.hostLabel(D, R) || "";
  const priv = linePrivOf(R);
  const parents = IEP.webPeople(D, R).filter((o) => isParent(o) && inMeets(o, ids));
  const withUrl = parents.map((o) => [o, urlOf(R, o.k)] as const).filter((y) => y[1]);
  const todo = withUrl.filter(([o]) => !done.get(o.k));
  const shown = all ? withUrl : todo;
  // 家長的連結在別台電腦產生（這台沒有鑰匙）：再按「產生」也不會變出來，上面的說明會講怎麼辦
  const elsewhere = R.par && !withUrl.length && parents.some((o) => R.tokH?.[o.k]);
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[15px]">家長</b>
        {elsewhere ? (
          <span className="text-sm text-mute">家長的連結是在別台電腦產生的，這台電腦看不到（請看上面的說明）。</span>
        ) : noParent || !R.par || !withUrl.length ? (
          <Button size="sm" disabled={busy} onClick={onAdd}>
            {noParent ? "每位學生加家長並產生連結" : "產生家長的連結"}
          </Button>
        ) : (
          <>
            <span className="text-sm text-mute">
              {withUrl.length} 位・還沒填 {todo.length} 位
            </span>
            <Button size="sm" disabled={!todo.length} onClick={onPrint}>
              印家長通知單（還沒填的 {todo.length} 位）
            </Button>
            <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
              LINE 訊息
            </Button>
            {lack > 0 && (
              <Button size="sm" tone="primary" disabled={busy} onClick={onAdd}>
                補上 {lack} 位學生的家長並產生連結
              </Button>
            )}
          </>
        )}
      </div>
      {open && withUrl.length > 0 && (
        <div className="mt-3 flex flex-col gap-3">
          <Note>{ONE_BY_ONE}</Note>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            已經填的也列出來
          </label>
          {!shown.length && <p className="text-sm text-mute">家長都填好了</p>}
          {shown.map(([o, u]) => (
            <LineCard
              key={o.k}
              name={o.name}
              badge={done.get(o.k) ? <Badge tone="ok">已填</Badge> : IEP.webMore(R, o) > 0 ? <Badge tone="warn">要補填新時段</Badge> : null}
              text={parentLineText(D, R, o, u, { priv, host })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 提醒還沒填的人（③ 回覆與媒合的「提醒還沒填的」用）：一人一則，每則有他自己的連結和「用 LINE 傳送」（2026-12 板橋：以前一次複製一大段，容易貼到群組）。承辦自己不列 */
export function RemindPanel({ D, R, ids }: { D: RcData; R: Round; ids: Set<string> | null }) {
  const host = IEP.hostLabel(D, R) || "";
  const priv = linePrivOf(R);
  const wait = remindList(D, R, ids);
  const withUrl = wait.map((o) => [o, urlOf(R, o.k)] as const).filter((y) => y[1]);
  const noUrl = wait.length - withUrl.length;
  return (
    <div className="flex flex-col gap-3">
      <Note>{ONE_BY_ONE}</Note>
      {!wait.length && <p className="text-sm text-mute">大家都填好了</p>}
      {noUrl > 0 && <p className="text-sm text-mute">有 {noUrl} 位的連結這台電腦看不到，請到「② 發布」看怎麼處理。</p>}
      {withUrl.map(([o, u]) => (
        <LineCard key={o.k} name={o.name} badge={o.more ? <Badge tone="warn">要補填新時段</Badge> : null} text={lineText(D, R, o, u, { priv, host, remind: true })} />
      ))}
    </div>
  );
}
/** 要提醒的人：還沒填（或要補填）、有發連結的（老師；勾了家長也發連結時含家長），不含承辦自己 */
export function remindList(D: RcData, R: Round, ids: Set<string> | null) {
  const hostK = hostKeyOf(D, R);
  return IEP.progress(D, R).people.filter((o) => inMeets(o, ids) && !o.done && (o.teacher || R.par) && o.k !== hostK);
}

/** LINE 開會通知（⑤ 通知用，2026-12 板橋：用 LINE 找家長填時間的學校，排好後也用 LINE 通知）：一場會議、一位出席者一則；個管自己不列 */
export function NoticeLinePanel({ D, R, ids }: { D: RcData; R: Round; ids: Set<string> | null }) {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<"par" | "all">("par");
  const items = IEP.slipItems(D, R, { all: true, privacy: linePrivOf(R), only: ids ? [...ids] : undefined, noCm: true });
  const nPar = items.filter((x) => !IEP.isTeacher(x.k)).length;
  const shown = who === "all" || !nPar ? items : items.filter((x) => !IEP.isTeacher(x.k));
  if (!items.length) return null;
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[15px]">LINE 開會通知</b>
        <span className="text-sm text-mute">日期、時間、地點一人一則，用 LINE 傳</span>
        <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "收起來" : "打開"}
        </Button>
      </div>
      {open && (
        <div className="mt-3 flex flex-col gap-3">
          {nPar > 0 && (
            <Select aria-label="列出誰" value={who} onChange={(e) => setWho(e.target.value as "par" | "all")}>
              <option value="par">只列家長、專業人員（{nPar} 則）</option>
              <option value="all">老師也列（{items.length} 則）</option>
            </Select>
          )}
          {shown.map((x) => (
            <LineCard key={x.m.id + x.k} name={x.name + "・" + x.stu} badge={x.room ? null : <Badge tone="warn">還沒選地點</Badge>} text={meetLineText(D, x)} />
          ))}
        </div>
      )}
    </div>
  );
}
