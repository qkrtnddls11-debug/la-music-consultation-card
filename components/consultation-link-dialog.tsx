"use client";

import { useEffect, useState } from "react";
import { encodeBranchParam } from "@/lib/branch-resolve";

type CopyState = "idle" | "link" | "message" | "error";

export const DEFAULT_LINK_MESSAGE_TEXT = `원활한 상담 진행을 위해 아래 링크에서 상담 예약 정보를 작성해 주시면 감사하겠습니다^^

{{링크}}

작성해 주시면 확인 후 빠르게 일정 잡아드릴게요!
최대한 맞춰드리려고 하지만, 선생님 스케줄에 따라 조정이 필요할 수도 있는 점 양해 부탁드립니다. 감사합니다!`;

// 안내문에 {{링크}} 자리가 없으면 맨 끝에 링크를 붙인다
// 지점 이름을 주면 안내문 맨 위에 「[라 실용음악학원 ○○점 상담 예약]」 한 줄을 붙인다 — 보내는 사람도 받는 고객도 어느 지점인지 보이게
// (2026-12-26 사고: 하남미사점 고객에게 관악점 주소가 나가 체험수업이 관악점에 잡혔다). 안내문에 이미 그 지점 이름이 있으면 붙이지 않는다.
export function buildConsultationMessage(link: string, template = DEFAULT_LINK_MESSAGE_TEXT, branchText = "") {
  const body = (template || DEFAULT_LINK_MESSAGE_TEXT).trim();
  const text = body.includes("{{링크}}") ? body.replaceAll("{{링크}}", link) : `${body}\n\n${link}`;
  const branch = branchText.trim();
  return branch && !body.includes(branch) ? `[라 실용음악학원 ${branch} 상담 예약]\n${text}` : text;
}

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("clipboard copy failed");
  }
}

export function ConsultationLinkDialog({ onClose, branchName, branchText = "" }: { onClose: () => void; branchName?: string; branchText?: string }) {
  // 화면에 크게 보여 줄 지점 이름 (없으면 저장된 이름)
  const shownBranch = (branchText || branchName || "").trim();
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [message, setMessage] = useState(DEFAULT_LINK_MESSAGE_TEXT);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  // 괄호 같은 기호도 % 글자로 바꾼다 — 「관악(서울대입구역)점」 링크가 카톡·문자에서 괄호에서 끊기지 않게
  const branchQuery = branchName ? `&branch=${encodeBranchParam(branchName)}` : "";
  const link = typeof window === "undefined"
    ? `/reserve?src=link${branchQuery}`
    : `${window.location.origin}/reserve?src=link${branchQuery}`;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/admin/branch-settings?branch=${encodeURIComponent(branchName || "")}`, { cache: "no-store" });
        if (!response.ok || cancelled) return;
        const data = await response.json() as { linkMessage?: string };
        if (!cancelled && data.linkMessage) setMessage(data.linkMessage);
      } catch { /* 저장된 안내문이 없으면 기본 안내문 사용 */ }
    })();
    return () => { cancelled = true; };
  }, [branchName]);

  async function saveMessage(nextMessage: string) {
    setSaving(true); setSaveNote("");
    try {
      const response = await fetch("/api/admin/branch-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branch: branchName || "", linkMessage: nextMessage })
      });
      const data = await response.json() as { error?: string; linkMessage?: string };
      if (!response.ok) throw new Error(data.error || "저장하지 못했습니다.");
      if (data.linkMessage) setMessage(data.linkMessage);
      setEditing(false);
      setSaveNote("저장되었습니다");
    } catch (error) {
      setSaveNote(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally { setSaving(false); }
  }

  async function copy(kind: "link" | "message") {
    setCopyState("idle");
    try {
      await writeClipboard(kind === "link" ? link : buildConsultationMessage(link, message, shownBranch));
      setCopyState(kind);
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consultation-link-title"
      onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}
    >
      {/* 창이 화면보다 길어도 제목(닫기)과 복사 버튼은 항상 보이게: 위·아래는 고정, 가운데만 스크롤 */}
      <section className="flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-[22px] bg-white shadow-2xl">
        <header className="flex shrink-0 items-start justify-between gap-4 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
          <div>
            <h2 id="consultation-link-title" className="text-xl font-extrabold">상담 링크 보내기</h2>
            <p className="mt-1 text-sm leading-relaxed text-[#7d756a]">카톡이나 문자에 붙여넣을 내용을 선택해 주세요.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="상담 링크 팝업 닫기" className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#eee9e0] text-xl font-bold">×</button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-1 sm:px-6">
        {shownBranch ? (
          <div className="mt-1 rounded-[14px] border-2 border-[#e8a23d] bg-[#fdf6e9] p-3.5 text-center">
            <p className="text-xs font-bold text-[#7d756a]">이 링크로 예약하면 아래 지점으로 들어갑니다</p>
            <p className="mt-1 text-2xl font-black text-[#2b2723]">{shownBranch}</p>
            <p className="mt-1 text-xs font-semibold text-[#9a5b00]">다른 지점 고객에게 보내면 그 고객의 예약이 이 지점에 잡힙니다. 지점을 꼭 확인해 주세요.</p>
          </div>
        ) : null}
        <div className="mt-4 rounded-[14px] bg-[#f7f4ee] p-3.5 text-sm text-[#5f584e]">
          <p className="font-bold">보내지는 상담 주소</p>
          <p className="mt-1 break-all leading-relaxed">{link}</p>
        </div>

        <div className="mt-4 rounded-[14px] border-[1.5px] border-[#ded8cf] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-[#5f584e]">안내 메시지</p>
            {editing ? null : (
              <button type="button" onClick={() => setEditing(true)} className="min-h-10 rounded-xl bg-[#eee9e0] px-3 text-xs font-extrabold text-[#4a453d]">수정</button>
            )}
          </div>
          {editing ? (
            <>
              <textarea
                aria-label="상담 링크 안내 메시지"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                className="mt-2 min-h-[190px] w-full resize-none rounded-xl border-[1.5px] border-[#d8d2c8] bg-[#faf9f6] p-3 text-sm leading-6 focus:border-[#e8a23d] focus:bg-white focus:outline-none"
                maxLength={2000}
              />
              <p className="mt-1.5 text-xs text-[#9a9389]">{"{{링크}}"} 자리에 상담 주소가 들어갑니다. (없으면 맨 끝에 붙어요)</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" disabled={saving} onClick={() => { setMessage(DEFAULT_LINK_MESSAGE_TEXT); void saveMessage(""); }} className="min-h-12 rounded-xl bg-[#eee9e0] px-3 text-sm font-extrabold text-[#4a453d] disabled:opacity-60">기본 안내문으로</button>
                <button type="button" disabled={saving} onClick={() => void saveMessage(message)} className="min-h-12 rounded-xl bg-[#2b2723] px-3 text-sm font-extrabold text-white disabled:opacity-60">{saving ? "저장 중…" : "저장"}</button>
              </div>
            </>
          ) : (
            <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-[#5f584e]">{buildConsultationMessage(link, message, shownBranch)}</p>
          )}
          {saveNote ? <p className="mt-2 text-xs font-bold text-emerald-700">{saveNote}</p> : null}
        </div>

        </div>

        <div className="shrink-0 border-t border-[#eee9e0] px-5 pb-4 pt-3 sm:px-6">
        <div className="grid gap-2.5">
          <button type="button" onClick={() => void copy("link")} className="min-h-14 rounded-[14px] bg-[#eee9e0] px-4 text-base font-extrabold text-[#3f3a33] active:scale-[0.99]">{shownBranch ? `${shownBranch} 링크만 복사` : "링크만 복사"}</button>
          <button type="button" onClick={() => void copy("message")} className="min-h-14 rounded-[14px] bg-[#e8a23d] px-4 text-base font-extrabold text-[#2b2723] shadow-[0_4px_14px_rgba(232,162,61,0.28)] active:scale-[0.99]">{shownBranch ? `${shownBranch} 안내문 + 링크 복사` : "안내문 + 링크 복사"}</button>
        </div>

        <div className="mt-2 min-h-6 text-center text-sm font-bold" role="status" aria-live="polite">
          {copyState === "link" || copyState === "message" ? <span className="text-emerald-700">✓ {shownBranch ? `${shownBranch} 링크를 복사했습니다` : "복사되었습니다"}</span> : null}
          {copyState === "error" ? <span className="text-red-700">복사하지 못했습니다. 다시 눌러 주세요.</span> : null}
        </div>
        </div>
      </section>
    </div>
  );
}
