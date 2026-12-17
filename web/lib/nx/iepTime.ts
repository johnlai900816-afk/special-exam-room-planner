/* 自訂時間的寫法（2026-12-17 板橋：15：10-16：00 存不進去） */
/** 使用者打的時間 → 15:10-16:00；全形、空白、各種橫線都接受。看不懂回傳 "" */
export function normTime(s: string): string {
  const v = String(s || "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[~～－—–至到]/g, "-");
  const m = v.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return "";
  const a = m[1].padStart(2, "0") + ":" + m[2],
    b = m[3].padStart(2, "0") + ":" + m[4];
  if (+m[1] > 23 || +m[3] > 23 || +m[2] > 59 || +m[4] > 59 || a >= b) return "";
  return a + "-" + b;
}
