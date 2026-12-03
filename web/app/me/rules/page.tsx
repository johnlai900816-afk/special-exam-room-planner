"use client";
/* 老師：規則（§9h）。看排課、考場的每一條規則；寫建議、對系統固定的規則提出修改（存成請求給管理者），不能直接改。 */
import { TeacherShell } from "@/components/TeacherShell";
import { useReqStore, useRuleTab } from "@/components/rules/hooks";
import { RulesView } from "@/components/rules/RulesView";
import { useNx } from "@/lib/nx/session";

function Rules() {
  const x = useNx();
  const [tab, setTab] = useRuleTab();
  // 管理者以老師身分預覽：唯讀，不送出
  const reqs = useReqStore(x.repo, !x.previewTid);
  return (
    <div>
      <h1 className="mb-4 text-[1.75rem] font-bold tracking-[-0.02em]">規則</h1>
      <RulesView
        mode={x.previewTid ? "viewer" : "teacher"}
        D={x.D!}
        R={x.data!.records}
        who={{ uid: x.user?.uid || x.repo!.scope.uid, name: x.user?.name || x.me?.name || "老師" }}
        reqs={reqs}
        tab={tab}
        setTab={setTab}
      />
    </div>
  );
}

export default function MeRulesPage() {
  return (
    <TeacherShell title="規則">
      <Rules />
    </TeacherShell>
  );
}
