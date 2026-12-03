"use client";
/* 設定 › 規則（§9h）：排課規則、考場規則，每一條編號；可調整的直接改（預覽影響後套用、有異動紀錄可以復原）、
   用文字改（接上 Gemini 時）、系統固定的提出修改；老師的建議與修改請求在這裡處理。見 components/rules/RulesView.tsx。 */
import { AdminShell, useAdmin } from "@/components/AdminShell";
import { SettingsTabs } from "@/components/admin/SettingsTabs";
import { useApply } from "@/components/admin/useApply";
import { useReqStore, useRuleTab } from "@/components/rules/hooks";
import { RulesView } from "@/components/rules/RulesView";

function Rules() {
  const A = useAdmin();
  const { run } = useApply();
  const [tab, setTab] = useRuleTab();
  const reqs = useReqStore(A.repo);
  const u = A.x.user;
  return (
    <div>
      <h1 className="mb-4 text-[1.75rem] font-bold tracking-[-0.02em]">設定</h1>
      <SettingsTabs />
      <RulesView
        mode="staff"
        D={A.D}
        R={A.R}
        who={{ uid: u?.uid || A.repo.scope.uid, name: u?.name || (A.x.demo ? "範例管理者" : "管理者") }}
        canSched={!A.ro("term") && !A.ro("staff")}
        canExam={!A.ro("exam") && !A.ro("examPrivate") && !A.ro("staff")}
        run={run}
        reqs={reqs}
        tab={tab}
        setTab={setTab}
      />
    </div>
  );
}

export default function RulesPage() {
  return (
    <AdminShell title="規則">
      <Rules />
    </AdminShell>
  );
}
