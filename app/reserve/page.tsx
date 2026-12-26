import type { Metadata } from "next";
import { ReservationWizard } from "@/components/reservation-wizard";
import { loadBranchCustomerName, loadBranchSubjects } from "@/lib/branch-config";
import type { ReservationSource } from "@/lib/types";

export const metadata: Metadata = { title: "상담 예약 · 라 실용음악학원" };

export default async function ReservationPage({ searchParams }: { searchParams: Promise<{ src?: string | string[]; branch?: string | string[] }> }) {
  const { src, branch } = await searchParams;
  const source: ReservationSource = src === "tablet" || src === "crm" ? src : "link";
  const branchName = typeof branch === "string" && branch.trim() ? branch.trim().slice(0, 60) : undefined;
  // 예약이 어느 지점으로 들어가는지 화면에 보여 준다 (주소에 지점이 없으면 기본 지점으로 저장되므로 그 이름을 보여 준다)
  const [subjectOptions, branchLabel] = await Promise.all([loadBranchSubjects(branchName), loadBranchCustomerName(branchName)]);
  return <ReservationWizard source={source} branchName={branchName} branchLabel={branchLabel} subjectOptions={subjectOptions} />;
}
