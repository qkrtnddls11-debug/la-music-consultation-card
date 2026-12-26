import type { Metadata } from "next";
import { ReservationWizard } from "@/components/reservation-wizard";
import { loadBranchCustomerName, loadBranchSubjects } from "@/lib/branch-config";
import type { ReservationSource } from "@/lib/types";

type ReservePageParams = Promise<{ src?: string | string[]; branch?: string | string[] }>;

function branchFromParam(branch: string | string[] | undefined) {
  return typeof branch === "string" && branch.trim() ? branch.trim().slice(0, 60) : undefined;
}

// 링크만 따로 전달돼도 어느 지점 링크인지 보이게, 카톡·문자의 링크 미리보기 제목에 지점 이름을 넣는다.
// (주소 안의 지점 이름은 한글이 깨진 글자로 보여서, 링크만 봐서는 어느 지점인지 아무도 알 수 없었다 — 2026-12-26 사고)
export async function generateMetadata({ searchParams }: { searchParams: ReservePageParams }): Promise<Metadata> {
  const { branch } = await searchParams;
  const branchLabel = await loadBranchCustomerName(branchFromParam(branch));
  const title = `라실용음악학원 ${branchLabel} 상담 예약`;
  const description = `${branchLabel} 상담 예약 페이지입니다. 다른 지점에 문의하셨다면 링크를 보내 준 곳에 다시 확인해 주세요.`;
  return { title, description, openGraph: { title, description, siteName: "라실용음악학원" } };
}

export default async function ReservationPage({ searchParams }: { searchParams: ReservePageParams }) {
  const { src, branch } = await searchParams;
  const source: ReservationSource = src === "tablet" || src === "crm" ? src : "link";
  const branchName = branchFromParam(branch);
  // 예약이 어느 지점으로 들어가는지 화면에 보여 준다 (주소에 지점이 없으면 기본 지점으로 저장되므로 그 이름을 보여 준다)
  const [subjectOptions, branchLabel] = await Promise.all([loadBranchSubjects(branchName), loadBranchCustomerName(branchName)]);
  return <ReservationWizard source={source} branchName={branchName} branchLabel={branchLabel} subjectOptions={subjectOptions} />;
}
