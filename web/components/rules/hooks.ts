"use client";
/* 規則頁三個入口（管理者、老師、檢視）共用：分頁放在網址 ?tab=exam；請求與建議的存放處（Firestore 或範例資料的記憶體） */
import { usePathname, useRouter } from "next/navigation";
import { useMemo } from "react";
import { firebase } from "@/lib/firebase";
import { useQuery } from "@/lib/nx/hooks";
import { firestoreReqStore, memoryReqStore, type ReqStore } from "@/lib/nx/ruleReq";
import type { Tab } from "@/lib/nx/rules";
import type { Repo } from "@/lib/repo";

export function useRuleTab(): [Tab, (t: Tab) => void] {
  const q = useQuery();
  const router = useRouter();
  const path = usePathname();
  const tab: Tab = q.get("tab") === "exam" ? "exam" : "sched";
  return [tab, (t) => router.replace(path + (t === "exam" ? "?tab=exam" : ""))];
}

export function useReqStore(repo: Repo | null | undefined, on = true): ReqStore | null {
  return useMemo(() => {
    if (!repo || !on) return null;
    const fb = repo.kind === "firestore" ? firebase() : null;
    return fb ? firestoreReqStore(fb.db, repo.scope) : memoryReqStore(repo.scope);
  }, [repo, on]);
}
