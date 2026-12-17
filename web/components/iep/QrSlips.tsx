"use client";
/* IEP 調查的 QR：畫 QR（qrcode 套件，打包在 app 裡，不用連外網）。
   QR 小單的 HTML 在 lib/nx/iepPrint.ts（qrSlipsHtml，和舊版 slipQR 一模一樣：全寬、一張 A4 裁 3／4／6 份），
   樣式是 repo 根目錄的 iep.css。 */
import { useEffect, useRef } from "react";

// 2026-12 板橋：QR 改用打包進 app 的 qrcode（npm），不再從 cdnjs 載入：學校網路擋外站或不穩時也畫得出來。
// 畫成 <img>（和舊版 qrcodejs 一樣），iep.css 的 .iepqr img 樣式照用；容錯 M、不留白邊（和舊版一樣）
let lib: Promise<typeof import("qrcode")> | null = null;
const loadQr = () => (lib ||= import("qrcode").catch((e) => ((lib = null), Promise.reject(e))));

/** QR 畫不出來時，預覽區上面要顯示的話（2026-12 板橋：以前照樣叫出列印，印了一疊沒有 QR 的單子） */
export const QR_FAIL = "QR Code 沒有畫出來，先不要印：請重新整理或換個網路再試";

/** 把容器裡所有 .iepqr[data-t] 畫成 QR（畫完才 resolve，列印前要等）。學生卡用 {sel:'.qr[data-t]', size:96}（和舊版一樣）。
   回傳 true＝都畫好了（或沒有要畫的）；false＝畫不出來（例如連結太長），不要叫出列印 */
export function drawQr(root: HTMLElement | null, opt: { sel?: string; size?: number } = {}): Promise<boolean> {
  const size = opt.size || 256;
  const els = [...(root?.querySelectorAll<HTMLElement>(opt.sel || ".iepqr[data-t]") || [])];
  if (!els.length) return Promise.resolve(true);
  return loadQr()
    .then(async (Q) => {
      const toUrl = ((Q as unknown as { default?: typeof Q }).default || Q).toDataURL;
      for (const el of els) {
        const url = await toUrl(el.dataset.t || "", { width: size, margin: 0, errorCorrectionLevel: "M" });
        const img = document.createElement("img");
        img.src = url;
        img.alt = "QR Code";
        img.width = size;
        img.height = size;
        el.replaceChildren(img);
      }
      return true;
    })
    .catch(() => {
      els.forEach((el) => (el.textContent = "QR Code 載入失敗，請檢查網路"));
      return false;
    });
}

/** dep 變了就重畫容器裡的 QR（畫不出來時格子裡會寫「QR Code 載入失敗」） */
export function useDrawQr(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void drawQr(ref.current);
  }, [dep]);
  return ref;
}
