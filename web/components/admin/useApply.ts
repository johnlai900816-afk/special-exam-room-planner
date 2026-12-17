"use client";
/* 管理者頁面寫回去的共用動作：把 planOnD 算出來的變更（ops）一批寫進 Repo，成功或失敗都一句話提示。 */
import { useLayoutEffect, useRef, useState } from "react";
import { failText, toast } from "@/components/Toast";
import { applyOps, planOnD, type DiffOps } from "@/lib/nx/apply";
import { RevConflictError } from "@/lib/repo/types";
import type { RcData } from "@/lib/types";
import { useAdmin } from "../AdminShell";

export function useApply() {
  const { repo, revs, R } = useAdmin();
  const [busy, setBusy] = useState(false);
  // edit() 排隊、每次用最新的資料重算：連續快速改好幾格（例：50 班導師一路按 Tab）不會互相蓋掉或撞版本（2026-12-17）
  const cur = useRef({ R, revs });
  useLayoutEffect(() => {
    cur.current = { R, revs };
  });
  const q = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  async function run(ops: DiffOps, done: string, opt?: { quiet?: boolean }): Promise<boolean> {
    if (!ops.set.length && !ops.del.length) {
      if (!opt?.quiet) toast("沒有變更");
      return false;
    }
    setBusy(true);
    try {
      await applyOps(repo, ops, revs);
      if (done) toast(done);
      return true;
    } catch (e) {
      toast(failText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** 在舊格式 D 的副本上改（fn 回傳 false＝不用改），算出變更再寫回 */
  function edit(fn: (D: RcData) => unknown, done = "已存檔"): Promise<boolean> {
    // 前面沒有在存的：照舊當下就算（fn 裡讀到的畫面值是點下去那一刻的）；有在排隊的才等輪到再算
    const now = waiting.current === 0 ? { R, revs, p: planOnD(R, fn) } : null;
    waiting.current++;
    const go = async (): Promise<boolean> => {
      for (let i = 0; ; i++) {
        const { R: R0, revs: v0 } = i === 0 && now ? now : cur.current;
        const p = i === 0 && now ? now.p : planOnD(R0, fn);
        if (p.result === false || (!p.ops.set.length && !p.ops.del.length)) return false;
        setBusy(true);
        try {
          await applyOps(repo, p.ops, v0);
          if (done) toast(done);
          return true;
        } catch (e) {
          // 剛存的那一筆還沒回到畫面：等一下用新的版本再算一次
          if (e instanceof RevConflictError && i < 5) {
            await new Promise((r) => setTimeout(r, 300 + i * 300));
            continue;
          }
          toast(failText(e));
          return false;
        } finally {
          setBusy(false);
        }
      }
    };
    const p = q.current.then(go, go).finally(() => void waiting.current--);
    q.current = p.catch(() => {});
    return p;
  }
  return { busy, run, edit };
}
