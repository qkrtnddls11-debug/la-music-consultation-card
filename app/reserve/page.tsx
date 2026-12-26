import type { Metadata } from "next";
import { ReservationWizard } from "@/components/reservation-wizard";
import { loadBranchCustomerName, loadBranchSubjects, resolveReserveBranch } from "@/lib/branch-config";
import type { ReservationSource } from "@/lib/types";

type ReservePageParams = Promise<{ src?: string | string[]; branch?: string | string[] }>;

function branchFromParam(branch: string | string[] | undefined) {
  return typeof branch === "string" && branch.trim() ? branch.trim().slice(0, 60) : undefined;
}

// 링크만 따로 전달돼도 어느 지점 링크인지 보이게, 카톡·문자의 링크 미리보기 제목에 지점 이름을 넣는다.
// (주소 안의 지점 이름은 한글이 깨진 글자로 보여서, 링크만 봐서는 어느 지점인지 아무도 알 수 없었다 — 2026-12-26 사고)
export async function generateMetadata({ searchParams }: { searchParams: ReservePageParams }): Promise<Metadata> {
  const { branch } = await searchParams;
  const asked = branchFromParam(branch);
  const resolution = await resolveReserveBranch(asked);
  if (!asked || resolution.state === "unknown") return { title: "라실용음악학원 상담 예약 · 링크 확인 필요" };
  const branchLabel = await loadBranchCustomerName(asked ? resolution.name : undefined);
  const title = `라실용음악학원 ${branchLabel} 상담 예약`;
  const description = `${branchLabel} 상담 예약 페이지입니다. 다른 지점에 문의하셨다면 링크를 보내 준 곳에 다시 확인해 주세요.`;
  return { title, description, openGraph: { title, description, siteName: "라실용음악학원" } };
}

export default async function ReservationPage({ searchParams }: { searchParams: ReservePageParams }) {
  const { src, branch } = await searchParams;
  const source: ReservationSource = src === "tablet" || src === "crm" ? src : "link";
  const asked = branchFromParam(branch);
  // 주소의 지점 이름이 CRM 지점 목록에 없으면 작성 화면을 열지 않는다 — 그대로 저장하면 어느 지점에도 뜨지 않는 예약이 된다
  // (링크가 메신저에서 중간에 잘렸거나 손으로 고친 주소). 비슷한 이름의 지점으로 짐작해 넣지도 않는다.
  const resolution = await resolveReserveBranch(asked);
  // 지점이 아예 안 적힌 주소도 열지 않는다 (원장 지시 2026-12-26). 예전에는 수원 망포점으로 받았는데,
  // 다른 지점 링크가 지점 부분째 잘리면 그 예약이 망포점으로 들어갈 수 있었다. 링크는 반드시 지점이 적혀 있어야 한다.
  if (!asked || resolution.state === "unknown") return <ReserveLinkProblem />;
  // CRM 에 저장된 글자 그대로 넘긴다 (띄어쓰기 칸 수까지)
  const branchName = resolution.name;
  // 예약이 어느 지점으로 들어가는지 화면에 보여 준다 (주소에 지점이 없으면 기본 지점으로 저장되므로 그 이름을 보여 준다)
  const [subjectOptions, branchLabel] = await Promise.all([loadBranchSubjects(branchName), loadBranchCustomerName(branchName)]);
  return <ReservationWizard source={source} branchName={branchName} branchLabel={branchLabel} subjectOptions={subjectOptions} />;
}

function ReserveLinkProblem() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f4f2ee] p-4">
      <section className="w-full max-w-[620px] break-keep rounded-[22px] bg-white px-6 py-12 text-center shadow-sm">
        <h1 className="text-2xl font-black text-[#2b2723]">이 예약 링크는 사용할 수 없습니다</h1>
        <p className="mt-4 leading-relaxed text-[#5f584e]">링크의 지점 정보가 올바르지 않습니다. 링크가 중간에 잘렸을 수 있습니다.</p>
        <p className="mt-4 rounded-[14px] border-[1.5px] border-[#e8a23d] bg-[#fdf6e9] px-4 py-4 font-bold leading-relaxed text-[#2b2723]">번거로우시겠지만 링크를 보내 준 학원에 다시 요청해 주세요. 예약은 아직 접수되지 않았습니다.</p>
      </section>
    </main>
  );
}
