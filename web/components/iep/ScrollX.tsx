"use client";
/* 左右滑動的表格外框（2026-12 板橋：手機上看不出右邊還有節次，表格看起來像是完整的）。
   放不下時：上面多一行「← 左右滑動看其他節次 →」，還有東西的那一邊淡出。樣式在 iep.css（.iepsx）。 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

export function ScrollX({ children, hint = "左右滑動看其他節次", className }: { children: ReactNode; hint?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [st, setSt] = useState({ l: false, r: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const f = () => {
      const l = el.scrollLeft > 2;
      const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setSt((s) => (s.l === l && s.r === r ? s : { l, r }));
    };
    el.addEventListener("scroll", f, { passive: true });
    // 外框變寬窄、裡面的表格變大小（多一節、多一位）都會通知；一開始也會通知一次
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(f);
    ro?.observe(el);
    if (inner.current) ro?.observe(inner.current);
    return () => {
      el.removeEventListener("scroll", f);
      ro?.disconnect();
    };
  }, []);
  return (
    <div className={cx("iepsx", className)}>
      {(st.l || st.r) && (
        <p className="iepsx-h" aria-hidden>
          ← {hint} →
        </p>
      )}
      <div className={cx("iepsx-b", st.l && "l", st.r && "r")}>
        <div ref={ref} className="iepsx-in">
          <div ref={inner} className="iepsx-c">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
