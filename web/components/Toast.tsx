"use client";
/* 一句話的提示（toast）：toast('已存檔')。畫面上同時只有一則，4 秒後消失 */
import { useEffect, useState } from "react";

const EV = "nx-toast";
export function toast(msg: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EV, { detail: msg }));
}

/** 網路斷線、逾時、伺服器忙（Firestore／Functions 的錯誤代碼，可能帶 functions/ 前綴） */
const NET = /^(functions\/)?(unavailable|deadline-exceeded|cancelled|aborted|resource-exhausted|internal|unknown)$/;
/** 看起來是中文（自己寫的錯誤訊息、Function 回傳的說明）才直接給使用者看 */
const zh = (s: string) => /[一-鿿]/.test(s);

/** 寫入失敗時的一句話（rev 衝突、權限、網路）。不給使用者看英文的原始訊息（2026-12 板橋） */
export function failText(e: unknown): string {
  const x = e as { code?: string; message?: string };
  const code = String(x?.code || "");
  const msg = String(x?.message || "");
  if (code === "rev-conflict") return "內容剛被別人更新，已重新讀取，請再改一次";
  if (code === "permission-denied" || /permission/i.test(code)) return msg && zh(msg) ? msg : "沒有權限";
  if (msg && zh(msg)) return "沒有存到：" + msg;
  if (NET.test(code) || /network|offline|failed to fetch|timeout|timed out|unavailable|deadline/i.test(msg) || (typeof navigator !== "undefined" && navigator.onLine === false))
    return "網路不穩，沒有送出，請再按一次";
  return "沒有存到，請再按一次；一直不行請截圖給管理者" + (code ? "（" + code + "）" : "");
}

export function Toaster() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      setMsg(String((e as CustomEvent).detail || ""));
      clearTimeout(t);
      t = setTimeout(() => setMsg(""), 4000);
    };
    window.addEventListener(EV, on);
    return () => {
      window.removeEventListener(EV, on);
      clearTimeout(t);
    };
  }, []);
  if (!msg) return null;
  return (
    <div role="status" className="no-print fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6">
      <div className="max-w-md rounded-full bg-ink px-5 py-2.5 text-sm text-on-ink shadow-lg">{msg}</div>
    </div>
  );
}
