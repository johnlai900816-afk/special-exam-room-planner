/* 查考場連結：段考最後一天＋7 天過了就到期，不再寫（規則不收過期的 exp） */
import { describe, expect, it } from "vitest";
import { viewsOver } from "../lib/nx/examView";

const X = (date: string) => ({ D: { title: "", sessions: [{ date, dow: "" }] } }) as unknown as Parameters<typeof viewsOver>[0];
const md = (t: number) => { const d = new Date(t); return d.getMonth() + 1 + "/" + d.getDate(); };

describe("查考場連結到期", () => {
  it("考完 10 天：到期；10 天後才考：還沒", () => {
    expect(viewsOver(X(md(Date.now() - 10 * 864e5)))).toBe(true);
    expect(viewsOver(X(md(Date.now() + 10 * 864e5)))).toBe(false);
  });
});
