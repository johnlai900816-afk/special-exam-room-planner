"use client";
/* 有新版就換新版（2026-12-17 板橋：早上開著的分頁一整天都跑舊程式，修好的東西老師那邊還是壞的）
   - 回到這個分頁、每 5 分鐘：讀 /version.json 和自己的版本比
   - 不一樣：沒有在存檔、沒有在打字 → 直接重新整理；否則上面出現一條「按這裡更新」 */
import { useEffect, useState } from "react";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

function busyNow(): boolean {
  if (((window as unknown as { __rcSaving?: number }).__rcSaving || 0) > 0) return true;
  const a = document.activeElement as HTMLElement | null;
  if (!a) return false;
  // 正在打字（選單、勾選框不算：重新整理不會丟東西，那些都是一選就存）
  return a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["checkbox", "radio", "button", "submit"].includes((a as HTMLInputElement).type)) || a.isContentEditable;
}

export function UpdateWatcher() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (MINE === "dev") return;
    let gone = false;
    const check = async () => {
      if (gone || document.visibilityState !== "visible") return;
      try {
        const r = await fetch(BASE + "/version.json?t=" + Date.now(), { cache: "no-store" });
        if (!r.ok) return;
        const { id } = (await r.json()) as { id?: string };
        if (!id || id === MINE) return;
        // 同一個新版已經自動重新整理過一次還是舊的（快取還沒更新）：不要一直重整，改出提示條
        const k = "rc-upd-" + id;
        const tried = +(sessionStorage.getItem(k) || 0);
        if (!busyNow() && Date.now() - tried > 10 * 60 * 1000) {
          sessionStorage.setItem(k, String(Date.now()));
          location.reload();
        } else setStale(true);
      } catch {
        /* 沒網路就下次再看 */
      }
    };
    const onVis = () => void check();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    const t = window.setInterval(onVis, 5 * 60 * 1000);
    void check();
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      window.clearInterval(t);
    };
  }, []);
  if (!stale) return null;
  return (
    <button
      type="button"
      className="fixed inset-x-0 top-0 z-[100] bg-acc px-4 py-3 text-center text-[15px] font-bold text-white shadow-lg print:hidden"
      onClick={() => location.reload()}
    >
      系統有新版本：按這裡更新（已經存好的資料不會不見）
    </button>
  );
}
