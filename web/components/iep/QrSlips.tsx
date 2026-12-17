"use client";
/* IEP 調查的 QR：畫 QR（和舊版相同的 qrcodejs 1.0.0，cdnjs，SRI 檢查）。
   QR 小單的 HTML 在 lib/nx/iepPrint.ts（qrSlipsHtml，和舊版 slipQR 一模一樣：全寬、一張 A4 裁 3／4／6 份），
   樣式是 repo 根目錄的 iep.css。 */
import { useEffect, useRef } from "react";

const QR_SRC = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
const QR_SRI = "sha384-3zSEDfvllQohrq0PHL1fOXJuC/jSOO34H46t6UQfobFOmxE5BpjjaIJY5F2/bMnU";

type QRCtor = new (el: HTMLElement, o: { text: string; width: number; height: number; correctLevel: number }) => unknown;
declare global {
  interface Window {
    QRCode?: QRCtor & { CorrectLevel: { M: number } };
  }
}
let loading: Promise<void> | null = null;
function loadQr(): Promise<void> {
  if (window.QRCode) return Promise.resolve();
  if (!loading)
    loading = new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = QR_SRC;
      s.integrity = QR_SRI;
      s.crossOrigin = "anonymous";
      s.referrerPolicy = "no-referrer";
      s.onload = () => ok();
      s.onerror = () => {
        loading = null;
        no(new Error("QR Code 載入失敗"));
      };
      document.head.appendChild(s);
    });
  return loading;
}

/** QR 畫不出來時，預覽區上面要顯示的話（2026-12 板橋：以前照樣叫出列印，印了一疊沒有 QR 的單子） */
export const QR_FAIL = "QR Code 沒有畫出來，先不要印：請重新整理或換個網路再試";

/** 把容器裡所有 .iepqr[data-t] 畫成 QR（畫完才 resolve，列印前要等）。學生卡用 {sel:'.qr[data-t]', size:96}（和舊版一樣）。
   回傳 true＝都畫好了（或沒有要畫的）；false＝畫不出來（網路、cdnjs 載入失敗），不要叫出列印 */
export function drawQr(root: HTMLElement | null, opt: { sel?: string; size?: number } = {}): Promise<boolean> {
  const size = opt.size || 256;
  const els = [...(root?.querySelectorAll<HTMLElement>(opt.sel || ".iepqr[data-t]") || [])];
  if (!els.length) return Promise.resolve(true);
  return loadQr()
    .then(() => {
      els.forEach((el) => {
        el.innerHTML = "";
        new window.QRCode!(el, { text: el.dataset.t || "", width: size, height: size, correctLevel: window.QRCode!.CorrectLevel.M });
      });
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
