import { describe, expect, it } from "vitest";
import { diffHeads, parseHeads } from "../lib/nx/iepHead";

describe("貼上導師名單", () => {
  it("Excel 兩欄、空白分隔、各種班級寫法、去掉稱謂、表頭略過", () => {
    const P = parseHeads(
      ["班級\t導師", "701\t王小明", "702 陳小華老師", "7-3\t林大同", "八年二班\t張美玲導師", "9年10班 李四", "九年十一班　趙五"].join("\n"),
    );
    expect(P.heads).toEqual({ "701": "王小明", "702": "陳小華", "703": "林大同", "802": "張美玲", "910": "李四", "911": "趙五" });
    expect(P.bad).toEqual([]);
  });
  it("對不出班級或沒有姓名的行列出來", () => {
    const P = parseHeads("701\n不知道\n801\t黃老師");
    expect(P.heads).toEqual({ "801": "黃" });
    expect(P.bad).toEqual(["701", "不知道"]);
  });
  it("和目前比：新增、換人、一樣", () => {
    expect(diffHeads({ "701": "王小明", "702": "舊" }, { "701": "王小明", "702": "陳小華", "703": "林" })).toEqual({ add: ["703"], change: ["702"], same: 1 });
  });
});
