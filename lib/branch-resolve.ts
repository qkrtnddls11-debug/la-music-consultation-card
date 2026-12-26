// 예약 링크의 지점 이름을 CRM 지점 목록과 맞춰 보는 규칙 (서버·브라우저 어디서나 쓰는 순수 함수).
//
// 예약이 어느 지점으로 들어가는지는 링크 주소의 branch 값 하나로 정해진다. 그 값이 CRM 에 저장된 지점 이름과
// 글자 하나라도 다르면 CRM 은 그 예약을 어느 지점에도 보여 주지 않는다 (조용히 사라진다).
// 그래서 (1) 링크를 만들 때는 메신저가 주소를 중간에 끊지 못하게 기호를 전부 % 글자로 바꾸고,
// (2) 예약 화면과 저장 통로는 주소의 지점 이름이 CRM 목록에 있는지 확인해서, 없으면 저장하지 않고 고객에게 알린다.
// 비슷한 이름으로 짐작해서 다른 지점에 넣는 일은 하지 않는다 (2026-12-26 사고: 다른 지점으로 들어간 예약 → 고객 헛걸음).

// 무료 레벨 테스트 접수함 — 지점이 아니라 대표가 분류하는 곳 (CRM app/api/leveltest/route.ts 의 LEAD_HOLD_BRANCH 와 같은 글자)
export const LEVEL_TEST_HOLD_BRANCH = "레벨테스트접수";

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

export type BranchResolution =
  | { state: "ok"; name: string }         // CRM 목록에 있는 지점. name 은 CRM 에 저장된 글자 그대로
  | { state: "unchecked"; name: string }  // CRM 목록을 못 받아 확인하지 못함 (적힌 이름 그대로 쓴다)
  | { state: "unknown"; asked: string };  // CRM 목록에 없는 이름 → 저장하지 않는다

// asked: 주소에 적힌 지점 이름(없으면 빈 값), known: CRM 지점 이름 목록(못 받았으면 null), fallback: 지점이 안 적힌 옛 링크가 들어갈 지점
export function resolveBranchName(asked: string | undefined | null, known: string[] | null, fallback: string): BranchResolution {
  const wanted = squash(asked || "");
  if (!wanted) return { state: "ok", name: fallback };
  if (wanted === LEVEL_TEST_HOLD_BRANCH) return { state: "ok", name: LEVEL_TEST_HOLD_BRANCH };
  if (!known || known.length === 0) return { state: "unchecked", name: (asked || "").trim() };
  // 띄어쓰기 칸 수만 다른 것은 같은 지점으로 본다 ("5호점 안양" = "5호점  안양"). 그 밖에는 글자가 전부 같아야 한다.
  const found = known.find((name) => squash(name) === wanted);
  return found ? { state: "ok", name: found.trim() } : { state: "unknown", asked: wanted };
}

// 링크 주소에 넣을 지점 이름. encodeURIComponent 가 그대로 두는 기호 ! ' ( ) * 도 % 글자로 바꾼다.
// 「관악(서울대입구역)점」처럼 괄호가 든 이름은 카톡·문자가 링크를 괄호에서 끊어 버릴 수 있다.
export function encodeBranchParam(branch: string) {
  return encodeURIComponent(branch).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}
