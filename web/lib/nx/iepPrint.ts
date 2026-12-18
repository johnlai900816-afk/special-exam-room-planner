/* IEP 的紙本：開會通知（小通知單、安排總表、每人一張彙整）與紙本時段表。
   和舊版 iep.js 畫面段落的 cut／slipC／notices／paper 產生一模一樣的 HTML（test/iep-print.test.ts 會拿舊版的輸出比對），
   樣式用 repo 根目錄的 iep.css（app/layout.tsx 匯入同一份），所以印出來和舊版一樣。
   QR 小單（slipQR：全寬、一張 A4 裁 3／4／6 份）也在這裡，components/iep/QrSlips.tsx 負責畫 QR。 */
import { cmMeetIds } from "./iepCm";
import { IEP, type PersonSheet, type Round, type SlipItem } from "../iep";
import type { RcData } from "../types";

/** 和舊版 app.js 的 esc 一樣 */
export const esc = (s: unknown): string =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const E = esc;

export type Per = 3 | 4 | 6;
/** 舊版 perGet：只認 3、4、6，其他一律 4 */
export const perOf = (v: unknown): Per => ([3, 4, 6].includes(+(v as number)) ? (+(v as number) as Per) : 4);

export interface PrintOpt {
  /** 一張 A4 裁 3、4 或 6 份 */
  per: Per;
  /** full＝班級座號＋姓名、cls＝只印班級座號、mask＝姓名遮字 */
  priv: "full" | "cls" | "mask";
  /** 家長、專業人員也印 */
  all: boolean;
  /** cut＝小通知單、sum＝安排總表、each＝每人一張彙整 */
  nm: "cut" | "sum" | "each";
  /** 承辦（舊版 host(R)：老師開的是老師姓名） */
  host: string;
  /** 只印這位個管的學生（老師代號；空＝全部） */
  cmK?: string;
  /** 個管自己也印一張（2026-12 板橋：預設不用） */
  cmToo?: boolean;
}

/** 一張 A4 裁成 n 份 */
export function cut<T>(items: T[], per: Per, fn: (x: T) => string): string {
  const n = perOf(per);
  let h = "";
  for (let i = 0; i < items.length; i += n) h += '<div class="pg iepcut n' + n + '">' + items.slice(i, i + n).map(fn).join("") + "</div>";
  return h;
}

/** 會議設定的「聯絡電話」（例：02-1234-5678 轉 123）；沒填＝"" */
export const phoneOf = (D: RcData): string => String(((D as unknown as { iep?: { cfg?: { phone?: string } } }).iep?.cfg?.phone || "")).trim();

/** 時段在通知上的寫法：第幾節＋時間；自訂時間（午休）寫「午休 12:30–13:00」（2026-12 板橋：只印時間看不出是午休） */
export const slotText = (t: { custom: boolean; name: string; time: string; st: string }): string =>
  t.custom ? (t.st >= "11:30" && t.st < "13:30" ? "午休 " : "") + t.time : t.name + (t.time ? "　" + t.time : "");

/** 開會通知小單（一場會議、一位出席者一張）。2026-12 板橋：拿掉回條；版面參考學習中心的通知單（標題置中、日期時間放大、署名靠右、最下面寫有問題找誰） */
export function slipC(D: RcData, x: SlipItem): string {
  const t = x.time;
  // 會議設定的「聯絡電話」（每張都印）
  const ph = phoneOf(D);
  return (
    '<div class="slip ntc"><div class="nt"><b>' + E(x.kind) + "通知單</b>" + (D.title ? "<span>" + E(D.title) + "</span>" : "") + "</div>" +
    '<div class="to">親愛的 <u>' + E(x.to) + "</u>，您好：</div>" +
    "<p>學生 <b>" + E(x.stu) + "</b> 的" + E(x.kind) + "訂於</p>" +
    '<p class="big"><b>' + E(IEP.fmtDate(t.date)) + "　" + E(slotText(t)) + "</b></p>" +
    "<p>地點：<b>" + (x.room ? E(x.room) : '<span class="ln"></span>') + "</b>，敬請" + (x.req ? "準時出席" : "撥冗參加") + "，謝謝！</p>" +
    // 2026-12 板橋：「回條交回」的日期以前沒印出來；現在沒有回條，改成不能來要在哪天前說
    (x.due ? "<p>如不能出席，請於 <b>" + E(IEP.fmtDate(x.due)) + "</b> 前告知個管老師。</p>" : "") +
    '<p class="sg">' + E(x.host || "特教組") + " 敬上</p>" +
    (x.cm || ph ? '<p class="ct">' + (x.cm ? "如有問題請洽個管 " + E(x.cm) + (/(老師|主任|組長)$/.test(x.cm) ? "" : " 老師") : "聯絡電話") + (ph ? "　" + E(ph) : "") + "</p>" : "") +
    '<span class="cut">✂</span></div>'
  );
}

/** 開會通知（#outArea 裡的內容） */
export function noticesHtml(D: RcData, R: Round, o: PrintOpt): string {
  const ttl = E(D.title || "");
  const ids = cmMeetIds(D, R, o.cmK || "");
  if (o.nm === "cut") return cut(IEP.slipItems(D, R, { all: o.all, privacy: o.priv, only: ids ? [...ids] : undefined, noCm: !o.cmToo }), o.per, (x) => slipC(D, x));
  if (o.nm === "sum") {
    const ms = R.meets.filter((m) => m.at && (!ids || ids.has(m.id))).sort((a, b) => IEP.cmpKey(D, a.at, b.at));
    return (
      '<div class="pg iepA4"><h2>' + ttl + "　" + E(R.kind || "IEP 會議") + "安排表</h2><table><tr><th>日期</th><th>時間</th><th>地點</th><th>學生</th><th>個管</th><th>出席人員</th></tr>" +
      ms
        .map((m) => {
          const f = IEP.slotInfo(D, m.at!);
          const s = IEP.stuOf(D, m.s);
          return (
            "<tr><td>" + E(IEP.fmtDate(f.date)) + "</td><td>" + E((f.custom ? "" : f.name + " ") + f.time) + "</td><td>" + E(m.room || "") + "</td><td>" + E(IEP.stuLabel(s)) + "</td><td>" +
            E(s && s.caseMgr ? IEP.pName(D, R, "t:" + s.caseMgr) : "") + "</td>" +
            '<td class="l">' + m.p.map((x) => E(IEP.pName(D, R, x[0])) + (x[2] ? "" : "（邀）")).join("、") + "</td></tr>"
          );
        })
        .join("") +
      "</table></div>"
    );
  }
  return IEP.notices(D, R, { all: o.all })
    .map((p: PersonSheet) => ({
      ...p,
      meets: p.meets.filter((x) => (!ids || ids.has(x.m.id)) && (o.cmToo || !x.s || !x.s.caseMgr || IEP.tKey(D, x.s.caseMgr) !== p.k)),
    }))
    .filter((p: PersonSheet) => p.meets.length > 0)
    .map(
      (p: PersonSheet) =>
        '<div class="pg iepA4"><h2>' + ttl + "　" + E(R.kind || "IEP 會議") + "開會通知</h2><p>" + E(IEP.salute(p.name, p.meets.map((x) => x.role).join("、"), p.teacher)) + " 您好：</p><p>下列會議時間已經排定，敬請準時出席。</p>" +
        "<table><tr><th>日期</th><th>時間</th><th>地點</th><th>學生</th><th>個管老師</th><th>您的身分</th></tr>" +
        p.meets
          .map((x) => {
            const f = IEP.slotInfo(D, x.m.at!);
            return (
              "<tr><td>" + E(IEP.fmtDate(f.date)) + "</td><td>" + E((f.custom ? "" : f.name + " ") + f.time) + "</td><td>" + E(x.m.room || "") + "</td><td>" + E(IEP.stuShow(x.s, o.priv)) + "</td><td>" + E(x.cm) +
              "</td><td>" + E(x.role) + (x.req ? "" : "（邀請）") + "</td></tr>"
            );
          })
          .join("") +
        "</table>" + '<p class="sg">' + E(o.host || "特教組") + " 敬啟</p></div>",
    )
    .join("");
}

/** 紙本時段表（A4，一人一張）：沒有用線上連結時印給老師勾。不寫任何人哪一節有課（承辦有課的節次建立時就拿掉了）。
   2026-12 板橋：只打 ╳、空白＝可以（和「依人」登錄時的「其餘都可」同一個規則） */
export function paperHtml(D: RcData, R: Round, p: PersonSheet, o: Pick<PrintOpt, "priv" | "host">): string {
  const G = IEP.grid(D, p.keys);
  const ttl = E(D.title || "");
  return (
    '<div class="pg iepA4"><h2>' + ttl + "　" + E(R.kind || "IEP 會議") + "時間調查表</h2><p>" + E(IEP.salute(p.name, p.meets.map((x) => x.role).join("、"), p.teacher)) + " 您好：</p>" +
    "<p>下列學生的會議需要您參與。請在<b>不能參加</b>的時段打「╳」；<b>沒打 ╳ 的格子都當作可以</b>（您有課的節次系統會自動當作不行，不用打）。" + (R.due ? "請於 " + E(IEP.fmtDate(R.due)) + " 前" : "填好後") + "交回" + E(o.host || "個管老師") + "。</p>" +
    "<table><tr><th>班級座號</th><th>學生</th><th>個管老師</th><th>您的身分</th><th>出席</th></tr>" +
    p.meets
      .map(
        (x) =>
          "<tr><td>" + E(IEP.stuShow(x.s, "cls")) + "</td><td>" + E(o.priv === "full" ? (x.s ? x.s.name : "") : IEP.stuShow(x.s, o.priv).split(" ")[1] || "") + "</td><td>" + E(x.cm) + "</td><td>" + E(x.role) + "</td><td>" +
          (x.req ? "必要" : "邀請") + "</td></tr>",
      )
      .join("") +
    "</table>" +
    "<table><tr><th>日期</th>" + G.cols.map((c) => "<th>" + E(c.name) + '<span class="bz">' + E(c.time) + "</span></th>").join("") + "</tr>" +
    G.dates
      .map((d) => "<tr><th>" + E(d.label) + "</th>" + G.cols.map((c) => (G.cell(d.date, c.p) ? "<td></td>" : '<td class="x"></td>')).join("") + "</tr>")
      .join("") +
    "</table>" +
    '<p>備註：<span class="ln" style="min-width:30em"></span></p><p class="sg">填表人：<span class="ln"></span></p></div>'
  );
}

/** QR 小單、家長通知單上教怎麼掃（2026-12 板橋：很多人不知道相機就能掃） */
const SCAN = "打開手機相機（或 LINE 的「掃描 QR 碼」）對準左邊方塊";
/** 網址前面的說明：掃不到時自己輸入 */
const URL_HINT = "掃不到時，在瀏覽器輸入：";

/** 印出來的網址：去掉 https://，中文路徑解碼（比較短、看得懂） */
export function urlShow(u: string): string {
  let x = String(u || "").replace(/^https?:\/\//, "");
  try {
    x = decodeURI(x);
  } catch {
    /* 解不開就印原樣 */
  }
  return x;
}

/** QR 小單一份：左邊大 QR，右邊稱呼、期限，下面學生、範圍、承辦、網址（舊版 slipQR） */
export function qrSlipHtml(D: RcData, R: Round, o: PersonSheet, url: string, opt: Pick<PrintOpt, "per" | "priv" | "host">): string {
  const max = opt.per === 6 ? 3 : opt.per === 4 ? 4 : 6;
  const ms = o.meets.slice(0, max);
  return (
    '<div class="slip qs"><div class="iepqr" data-t="' + E(url) + '"></div><div class="qa"><div class="hd"><b>' + E(R.kind || "IEP 會議") + "時間調查</b><span>" + E(D.title || "") + "</span></div>" +
    '<div class="to">' + E(IEP.salute(o.name, o.meets.map((x) => x.role).join("、"), o.teacher)) + " 您好：</div>" +
    '<p>手機掃描 QR Code，點選您<b>有空</b>的節次後送出。</p><p class="hw">' + SCAN + '</p><p class="due">請於 <b>' + E(IEP.fmtDate(R.due)) + "</b> 前填寫</p></div>" +
    '<div class="qb"><p>學生：' + ms.map((x) => E(IEP.stuShow(x.s, opt.priv))).join("、") + (o.meets.length > max ? " 等 " + o.meets.length + " 位" : "") + "</p>" +
    "<p>範圍：" + E(IEP.fmtDate(R.d1 || "")) + "～" + E(IEP.fmtDate(R.d2 || "")) + "</p>" + (opt.host ? "<p>承辦：" + E(opt.host) + "</p>" : "") +
    '<p class="url">' + URL_HINT + E(urlShow(url)) + '</p></div><span class="cut" aria-hidden="true">✂</span></div>'
  );
}

/** QR 小單（#outArea 的內容）：有連結的老師才印。2026-12 板橋：家長不印這張（家長有自己的「家長通知單」，同一個 QR；混在老師那疊裡會發錯） */
export function qrSlipsHtml(D: RcData, R: Round, people: PersonSheet[], urlOf: (pk: string) => string, opt: Pick<PrintOpt, "per" | "priv" | "host">): string {
  const pk = people.filter((o) => !isParent(o) && urlOf(o.k));
  return pk.length ? cut(pk, opt.per, (o) => qrSlipHtml(D, R, o, urlOf(o.k), opt)) : "";
}

/* ── 家長版（2026-12 板橋）：家長也用 QR 填時段，學校可以選「印通知單」或「傳 LINE 訊息」 ── */
/** 出席者是不是家長（身分有「家長」、不是老師） */
export function isParent(o: PersonSheet): boolean {
  return !o.teacher && o.meets.some((m) => /家長/.test(m.role));
}
/** 「請聯絡個管老師 王大明（02-…）」：家長通知單、家長 LINE 共用 */
function askCm(D: RcData, cm: string): string {
  const ph = phoneOf(D);
  return "請聯絡個管老師" + (cm ? " " + cm : "") + (ph ? "（" + ph + "）" : "");
}

/** 家長通知單一份（一張 A4 裁 2 份）：稱呼、為什麼要開會、掃 QR 勾時段、期限、不方便用手機找個管老師 */
export function parentSlipHtml(D: RcData, R: Round, o: PersonSheet, url: string, opt: Pick<PrintOpt, "priv" | "host">): string {
  const kind = R.kind || "IEP 會議";
  const stu = [...new Set(o.meets.map((x) => IEP.stuShow(x.s, opt.priv)))].join("、");
  const cm = [...new Set(o.meets.map((x) => x.cm).filter(Boolean))].join("、");
  return (
    '<div class="slip qs par"><div class="iepqr" data-t="' + E(url) + '"></div><div class="qa"><div class="hd"><b>' + E(kind) + "時間調查（家長）</b><span>" + E(D.title || "") + "</span></div>" +
    '<div class="to">' + E(IEP.salute(o.name, o.meets.map((x) => x.role).join("、"), false)) + " 您好：</div>" +
    "<p>我們要為 <b>" + E(stu) + "</b> 召開 " + E(kind) + "，討論孩子這學期的學習與需要的協助，誠摯邀請您參加。</p>" +
    "<p>請用手機掃描左邊的 QR Code，點選您<b>方便</b>的時段後送出；學校會依大家的時間排定，再通知您。</p>" +
    '<p class="hw">' + SCAN + "</p>" +
    '<p class="due">請於 <b>' + E(IEP.fmtDate(R.due)) + "</b> 前填寫</p></div>" +
    '<div class="qb"><p>可選的日期：' + E(IEP.fmtDate(R.d1 || "")) + "～" + E(IEP.fmtDate(R.d2 || "")) + "</p>" +
    "<p>不方便用手機的話，" + E(askCm(D, cm)) + "。</p>" + (opt.host ? '<p class="sg">' + E(opt.host) + " 敬啟</p>" : "") +
    '<p class="url">' + URL_HINT + E(urlShow(url)) + '</p></div><span class="cut" aria-hidden="true">✂</span></div>'
  );
}

/** 家長通知單（一張 A4 兩份）：有連結的家長才印 */
export function parentSlipsHtml(D: RcData, R: Round, people: PersonSheet[], urlOf: (pk: string) => string, opt: Pick<PrintOpt, "priv" | "host">): string {
  const pk = people.filter((o) => isParent(o) && urlOf(o.k));
  let h = "";
  for (let i = 0; i < pk.length; i += 2) h += '<div class="pg iepcut n2">' + pk.slice(i, i + 2).map((o) => parentSlipHtml(D, R, o, urlOf(o.k), opt)).join("") + "</div>";
  return h;
}

/** LINE 訊息的選項：remind＝提醒還沒填的人（第一行加「【提醒】」，2026-12 板橋） */
export type LineOpt = Pick<PrintOpt, "priv" | "host"> & { remind?: boolean };

/** 填過、之後又加了時段：請他再點同一個連結補填新的（家長、老師的 LINE 訊息共用）；不用補填＝"" */
function refillText(D: RcData, R: Round, o: PersonSheet, url: string, opt: LineOpt, stu: string, cm: string, kind: string): string {
  const more = IEP.webMore(R, o);
  if (!more) return "";
  return [
    (opt.remind ? "【提醒】" : "") + IEP.salute(o.name, o.meets.map((x) => x.role).join("、"), !!o.teacher) + "您好：",
    "謝謝您之前填了 " + stu + " 的" + kind + "時間調查。後來新增了 " + more + " 個時段，",
    "請再點一次下面同一個連結，點選新的時段（格子上有「新」字），" + (R.due ? "並於 " + IEP.fmtDate(R.due) + " 前" : "儘快") + "送出：",
    url,
    (isParent(o) ? "有問題" + askCm(D, cm) : "有問題請找個管老師" + (cm ? " " + cm : "")) + "。謝謝您！" + (opt.host ? "（" + opt.host + "）" : ""),
  ].join("\n");
}

/** 給家長的 LINE 訊息（純文字，網址單獨一行，LINE 會變成可以點的連結）。2026-12 板橋：附會議設定的聯絡電話；remind＝提醒還沒填的 */
export function parentLineText(D: RcData, R: Round, o: PersonSheet, url: string, opt: LineOpt): string {
  const kind = R.kind || "IEP 會議";
  const stu = [...new Set(o.meets.map((x) => IEP.stuShow(x.s, opt.priv)))].join("、");
  const cm = [...new Set(o.meets.map((x) => x.cm).filter(Boolean))].join("、");
  const re = refillText(D, R, o, url, opt, stu, cm, kind);
  if (re) return re;
  return [
    (opt.remind ? "【提醒】" : "") + IEP.salute(o.name, o.meets.map((x) => x.role).join("、"), false) + "您好：",
    opt.remind
      ? "還沒收到您填的 " + kind + "時間調查（" + stu + "），麻煩您抽空填一下。"
      : "我們要為 " + stu + " 召開 " + kind + "，討論孩子這學期的學習與需要的協助，誠摯邀請您參加。",
    "請點下面的連結，勾選您方便的時段（" + IEP.fmtDate(R.d1 || "") + "～" + IEP.fmtDate(R.d2 || "") + "），" + (R.due ? "並於 " + IEP.fmtDate(R.due) + " 前" : "儘快") + "送出：",
    url,
    "有問題" + askCm(D, cm) + "。謝謝！" + (opt.host ? "（" + opt.host + "）" : ""),
  ].join("\n");
}

/** 老師版 LINE 訊息（2026-12 板橋：導師直接點連結填，不用掃 QR）；remind＝提醒還沒填的 */
export function teacherLineText(D: RcData, R: Round, o: PersonSheet, url: string, opt: LineOpt): string {
  const kind = R.kind || "IEP 會議";
  const stu = [...new Set(o.meets.map((x) => IEP.stuShow(x.s, opt.priv)))].join("、");
  const cm = [...new Set(o.meets.map((x) => x.cm).filter(Boolean))].join("、");
  const re = refillText(D, R, o, url, opt, stu, cm, kind);
  if (re) return re;
  return [
    (opt.remind ? "【提醒】" : "") + IEP.salute(o.name, o.meets.map((x) => x.role).join("、"), !!o.teacher) + "您好：",
    opt.remind ? "還沒收到您填的 " + kind + "時間調查（" + stu + "），麻煩您抽空填一下。" : "資源班要為 " + stu + " 召開 " + kind + "，想請您撥空參加。",
    "請點下面的連結，勾選您有空的節次（" + IEP.fmtDate(R.d1 || "") + "～" + IEP.fmtDate(R.d2 || "") + "），" + (R.due ? "並於 " + IEP.fmtDate(R.due) + " 前" : "儘快") + "送出：",
    url,
    "有問題請找個管老師" + (cm ? " " + cm : "") + "。謝謝您！" + (opt.host ? "（" + opt.host + "）" : ""),
  ].join("\n");
}

/** 一個人的 LINE 訊息：家長用家長版、其他用老師版 */
export function lineText(D: RcData, R: Round, o: PersonSheet, url: string, opt: LineOpt): string {
  return isParent(o) ? parentLineText(D, R, o, url, opt) : teacherLineText(D, R, o, url, opt);
}

/** LINE 開會通知（2026-12 板橋：用 LINE 找家長填時間的學校，排好之後也要能用 LINE 通知）：一場會議、一位出席者一則，內容和小通知單一樣 */
export function meetLineText(D: RcData, x: SlipItem): string {
  const ph = phoneOf(D);
  const cm = x.cm ? "如有問題請洽個管 " + x.cm + (/(老師|主任|組長)$/.test(x.cm) ? "" : " 老師") + (ph ? "（" + ph + "）" : "") : ph ? "聯絡電話：" + ph : "";
  return [
    x.to + "您好：",
    "學生 " + x.stu + " 的" + x.kind + "訂於",
    IEP.fmtDate(x.time.date) + "　" + slotText(x.time),
    "地點：" + (x.room || "（另行通知）"),
    "敬請" + (x.req ? "準時出席" : "撥冗參加") + "，謝謝！",
    x.due ? "如不能出席，請於 " + IEP.fmtDate(x.due) + " 前告知個管老師。" : "",
    cm,
    (x.host || "特教組") + " 敬上",
  ]
    .filter(Boolean)
    .join("\n");
}

/** 開會通知印不到的（2026-12 板橋：通知只印排好時間的，沒排的、沒地點的要讓承辦看到）。ids＝只看這幾場（null＝全部） */
export function printGaps(D: RcData, R: Round, ids: Set<string> | null): { noTime: { id: string; stu: string }[]; noRoom: { id: string; stu: string }[] } {
  const ms = R.meets.filter((m) => !ids || ids.has(m.id));
  const lab = (m: Round["meets"][number]) => ({ id: m.id, stu: IEP.stuLabel(IEP.stuOf(D, m.s)) });
  return { noTime: ms.filter((m) => !m.at).map(lab), noRoom: ms.filter((m) => m.at && !(m.room || R.place)).map(lab) };
}

/** 有沒有家長出席（2026-12 板橋：有家長就預設「也印給家長、專業人員」，不然家長收不到開會通知） */
export function hasParents(R: Round): boolean {
  return !!R.par || R.meets.some((m) => m.p.some((y) => y[1].split("、").includes("家長")));
}

/** 空白開會通知單（2026-12 板橋：老師要手寫用）：和開會通知小單同一個版面，姓名、學生、日期、時間、地點留空；一張 A4 印滿 3／4／6 份 */
export function blankSlipsHtml(D: RcData, o: { per: Per; host: string; kind?: string }): string {
  const ph = phoneOf(D);
  const kind = o.kind || "IEP 會議";
  const L = (w: string) => '<span class="ln" style="min-width:' + w + '"></span>';
  const one =
    '<div class="slip ntc blank"><div class="nt"><b>' + E(kind) + "通知單</b>" + (D.title ? "<span>" + E(D.title) + "</span>" : "") + "</div>" +
    '<div class="to">親愛的 ' + L("9em") + "，您好：</div>" +
    "<p>學生 " + L("8em") + " 的" + E(kind) + "訂於</p>" +
    '<p class="big">' + L("2.5em") + " 月 " + L("2.5em") + " 日（" + L("1.5em") + "）　" + L("5em") + "</p>" +
    "<p>地點：" + L("8em") + "，敬請準時出席，謝謝！</p>" +
    '<p class="sg">' + E(o.host || "特教組") + " 敬上</p>" +
    '<p class="ct">如有問題請洽個管 ' + L("5em") + " 老師" + (ph ? "　" + E(ph) : "") + "</p>" +
    '<span class="cut">✂</span></div>';
  return cut(Array.from({ length: perOf(o.per) }, (_, i) => i), o.per, () => one);
}

/* ── 學生版開會通知單（2026-12 板橋）：給學生本人，和老師版同一套版面（標楷體、標題置中、日期時間放大），
   口氣改成對學生說話；下半部「會議前想一想」三條線，讓學生先寫幾句帶去會議。一場會議一張，一張 A4 裁 2 份 ── */
export interface StuSlip {
  name: string;
  kind: string;
  time: ReturnType<typeof IEP.slotInfo>;
  room: string;
  cm: string;
  host: string;
}

/** 排好時間的會議，一場一張（cmK：只印這位個管的學生） */
export function studentSlipItems(D: RcData, R: Round, o: { host: string; cmK?: string }): StuSlip[] {
  const ids = cmMeetIds(D, R, o.cmK || "");
  return R.meets
    .filter((m) => m.at && (!ids || ids.has(m.id)))
    .sort((a, b) => IEP.cmpKey(D, a.at, b.at))
    .map((m) => {
      const s = IEP.stuOf(D, m.s);
      return {
        name: (s && s.name) || IEP.stuLabel(s),
        kind: R.kind || "IEP 會議",
        time: IEP.slotInfo(D, m.at!),
        room: m.room || R.place || "",
        cm: s && s.caseMgr ? IEP.pName(D, R, IEP.tKey(D, s.caseMgr)) : "",
        host: o.host,
      };
    });
}

/** 學生版通知單一份 */
export function studentSlipHtml(D: RcData, x: StuSlip): string {
  const cm = x.cm ? x.cm + (/(老師|主任|組長)$/.test(x.cm) ? "" : " 老師") : "個管老師";
  const think = ["我做得不錯的事", "我覺得比較難的事", "我希望老師怎麼幫我"];
  return (
    '<div class="slip ntc stu"><div class="nt"><b>' + E(x.kind) + "通知單</b>" + (D.title ? "<span>" + E(D.title) + "</span>" : "") + "</div>" +
    '<div class="to">親愛的 <u>' + E(x.name) + "</u> 同學，你好：</div>" +
    "<p>老師們要和你、你的家人一起討論這學期的學習，還有你需要的幫忙。你的" + E(x.kind) + "訂在</p>" +
    '<p class="big"><b>' + E(IEP.fmtDate(x.time.date)) + "　" + E(slotText(x.time)) + "</b></p>" +
    "<p>地點：<b>" + (x.room ? E(x.room) : '<span class="ln"></span>') + "</b>。時間到了請直接到會議地點，謝謝！</p>" +
    '<div class="think"><p class="th"><b>會議前想一想</b>（寫幾句帶來，想到什麼都可以在會議上說）</p>' +
    think.map((t, i) => '<p class="tl">' + (i + 1) + ". " + t + '：<span class="ln"></span></p>').join("") +
    "</div>" +
    '<p class="sg">' + E(x.host || "特教組") + " 敬上</p>" +
    '<p class="ct">有問題請找個管 ' + E(cm) + "</p>" +
    '<span class="cut">✂</span></div>'
  );
}

/** 學生版通知單（#outArea 的內容）：一張 A4 兩份 */
export function studentSlipsHtml(D: RcData, R: Round, o: { host: string; cmK?: string }): string {
  const xs = studentSlipItems(D, R, o);
  let h = "";
  for (let i = 0; i < xs.length; i += 2) h += '<div class="pg iepcut n2">' + xs.slice(i, i + 2).map((x) => studentSlipHtml(D, x)).join("") + "</div>";
  return h;
}
