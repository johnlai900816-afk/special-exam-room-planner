"use client";
/* 一場會議的地點選單：④ 排定的表格和 ③ 依學生的卡片共用（2026-12-17 板橋：在「依學生」排好時間後找不到地方選地點） */
import { Select } from "@/components/ui";
import type { Meet, Round } from "@/lib/iep";
import type { RcData } from "@/lib/types";

const NEW_ROOM = "\u0000new";

export function RoomPick({ R, m, ro, ed, className }: { R: Round; m: Meet; ro: boolean; ed(fn: (D: RcData, R: Round) => void | false): Promise<boolean>; className?: string }) {
  const rooms = [...(R.rooms || [])];
  if (m.room && !rooms.includes(m.room)) rooms.push(m.room);
  const save = (name: string, addToList: boolean) =>
    void ed((_, r) => {
      const mm = r.meets.find((y) => y.id === m.id);
      if (!mm) return false;
      if (addToList && name && !r.rooms.includes(name)) r.rooms.push(name);
      if (mm.room === name) return false;
      mm.room = name;
      if (mm.at) mm.pin = 1;
    });
  return (
    <Select
      aria-label="地點"
      className={className}
      disabled={ro}
      value={m.room || ""}
      onChange={(e) => {
        // 值當下記下來：存檔是排隊的，輪到時選單已經畫回舊的值
        const v = e.target.value;
        if (v !== NEW_ROOM) return save(v, false);
        // 清單裡沒有的地點：直接打，順便加進地點清單
        const n = (window.prompt("地點名稱（例：會議室、輔導室）") || "").trim();
        if (n) save(n, true);
      }}
    >
      <option value="">（未定）</option>
      {rooms.map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
      <option value={NEW_ROOM}>＋ 其他地點（自己打）…</option>
    </Select>
  );
}
