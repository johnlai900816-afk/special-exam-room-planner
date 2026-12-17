/* 貼上導師名單（從教務處的 Excel 複製「班級、導師」兩欄，或一行一筆「701 王小明」）→ { 班級: 導師姓名 }。
   班級可以寫 701、7-1、七年一班、7年1班；姓名去掉「老師／導師」等稱謂。對不出班級的行列出來給使用者看。 */
const CN: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const cnNum = (s: string): number => {
  if (/^\d+$/.test(s)) return +s;
  if (s === "十") return 10;
  const m = s.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return CN[s] || 0;
};
const cls = (g: number, c: number) => (g >= 7 && g <= 9 && c >= 1 && c <= 99 ? String(g) + String(c).padStart(2, "0") : "");

export interface HeadParse {
  heads: Record<string, string>;
  bad: string[];
}

const title = (w: string) => w.replace(/(老師|導師|教師)$/, "").trim();
const word = (w: string) => !!w && !/^(班級|導師|姓名|班|級任|級任導師)$/.test(w) && /[一-鿿]/.test(w);
/** 去掉班級後剩下的字取姓名：Tab、逗號等分欄，第一個有中文的欄位。
    2026-12 板橋：名冊常用全形空白對齊兩個字的姓名（「王　明」），欄位裡被空白切開、有單一個字的片段接回去
    （合起來 2–4 個中文字才接；「王明 李四」這種兩個完整姓名的不接，取第一個）。 */
function pickName(rest: string): string {
  for (const f of rest.split(/[\t,，、:：;；|()（）]/)) {
    const ws = f
      .split(/\s+/)
      .map(title)
      .filter(word);
    if (!ws.length) continue;
    const all = title(ws.join(""));
    if (ws.length > 1 && ws.some((w) => w.length === 1) && /^[一-鿿]{2,4}$/.test(all)) return all;
    return ws[0];
  }
  return "";
}

export function parseHeads(text: string): HeadParse {
  const heads: Record<string, string> = {},
    bad: string[] = [];
  String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line) => {
      let k = "",
        rest = line;
      const m1 = line.match(/([七八九789])\s*年\s*([一二三四五六七八九十\d]{1,3})\s*班/);
      const m2 = line.match(/(?<![\d])([789])\s*[-－_]\s*(\d{1,2})(?![\d])/);
      const m3 = line.match(/(?<![\d])([789]\d{2})(?![\d])/);
      if (m1) {
        k = cls(cnNum(m1[1]), cnNum(m1[2]));
        rest = line.replace(m1[0], " ");
      } else if (m2) {
        k = cls(+m2[1], +m2[2]);
        rest = line.replace(m2[0], " ");
      } else if (m3) {
        k = m3[1];
        rest = line.replace(m3[0], " ");
      }
      const name = pickName(rest);
      if (!k || !name) {
        if (!/^(班級|導師)/.test(line)) bad.push(line);
        return;
      }
      heads[k] = name;
    });
  return { heads, bad };
}

/** 和目前的導師比：新增、換人、一樣 */
export function diffHeads(cur: Record<string, string>, next: Record<string, string>) {
  const add: string[] = [],
    change: string[] = [];
  for (const k in next) {
    if (!cur[k]) add.push(k);
    else if (cur[k] !== next[k]) change.push(k);
  }
  return { add, change, same: Object.keys(next).length - add.length - change.length };
}
