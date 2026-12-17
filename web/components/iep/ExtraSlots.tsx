"use client";
/* 調查的自訂時段（例：第 8 節 16:00-16:50、放學後）：節次表沒有的時間也能問（2026-12-17 板橋：全部都要能彈性調整） */
import { X } from "lucide-react";
import { useState } from "react";
import { Button, Input } from "@/components/ui";
import { toast } from "@/components/Toast";
import { normTime } from "@/lib/nx/iepTime";



const isTime = (p: string) => /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(p);

/** 已加的自訂時段（午休那個由外面的勾選框管）＋新增欄位 */
export function ExtraSlots({ ps, skip, ro, onChange }: { ps: string[]; skip: string; ro?: boolean; onChange(next: string[]): void }) {
  const [t, setT] = useState("");
  const extra = ps.filter((p) => isTime(p) && p !== skip);
  const add = () => {
    const v = normTime(t);
    if (!v) {
      toast("時間寫成 16:00-16:50");
      return;
    }
    if (ps.includes(v)) {
      toast("已經有這個時段");
      return;
    }
    onChange([...ps, v]);
    setT("");
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      {extra.map((p) => (
        <span key={p} className="inline-flex items-center gap-1 rounded-full border border-line bg-sunk px-2 py-1">
          {p.replace("-", "–")}
          {!ro && (
            <button type="button" aria-label={"拿掉 " + p} className="text-mute hover:text-bad" onClick={() => onChange(ps.filter((x) => x !== p))}>
              <X size={14} />
            </button>
          )}
        </span>
      ))}
      {!ro && (
        <>
          <Input
            className="w-36"
            aria-label="自訂時段"
            placeholder="16:00-16:50"
            value={t}
            onChange={(e) => setT(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          <Button size="sm" onClick={add}>
            ＋ 加時段（第 8 節、放學後…）
          </Button>
        </>
      )}
    </div>
  );
}
