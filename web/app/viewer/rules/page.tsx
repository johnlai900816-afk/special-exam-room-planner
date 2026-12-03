"use client";
/* 檢視：規則（§9h），只看。考場規則只看得到考程與教室（段考的設定只有管理者讀得到）。 */
import { useRuleTab } from "@/components/rules/hooks";
import { RulesView } from "@/components/rules/RulesView";
import { useViewer, ViewerShell } from "@/components/ViewerShell";
import { useNx } from "@/lib/nx/session";

function Rules() {
  const x = useNx();
  const V = useViewer();
  const [tab, setTab] = useRuleTab();
  return (
    <div>
      <h1 className="mb-4 text-[1.75rem] font-bold tracking-[-0.02em]">規則</h1>
      <RulesView mode="viewer" D={V.D} R={V.data.records} who={{ uid: x.user?.uid || "", name: x.user?.name || "" }} reqs={null} tab={tab} setTab={setTab} />
    </div>
  );
}

export default function ViewerRulesPage() {
  return (
    <ViewerShell title="規則">
      <Rules />
    </ViewerShell>
  );
}
