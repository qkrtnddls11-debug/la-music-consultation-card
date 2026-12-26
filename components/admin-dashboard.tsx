"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BirthDateFields } from "@/components/birth-date-fields";
import { ConsentDetailModal } from "@/components/consent-detail-modal";
import { CrmAssistPanel } from "@/components/crm-assist-panel";
import { ConsultationLinkDialog } from "@/components/consultation-link-dialog";
import { RegistrationConsentFlow } from "@/components/registration-consent-flow";
import { RulesDocumentDialog } from "@/components/rules-document-dialog";
import { SignatureLinkDialog } from "@/components/signature-link-dialog";
import { VocalDiagnosisEditor } from "@/components/vocal-diagnosis-editor";
import type {
  ConsentRecord,
  ConsentRequestRecord,
  ConsultationRecord,
  ConsultationStatus,
  CrmScheduleOptions,
  LessonExperience,
  SchedulePreference,
  ReservationRecord,
  VocalDiagnosisRecord,
} from "@/lib/types";
import { DEFAULT_BRANCH, SUBJECT_OPTIONS } from "@/lib/types";

type AuthState = "checking" | "signed-out" | "signed-in";
type CardFilter = "전체" | "일반" | "입시";
type AdminView = "consultations" | "reservations" | "inprogress" | "diagnoses";
type DeleteTarget = "consultation" | "reservation" | "diagnosis";
type DiagnosisEditorState = {
  diagnosis: VocalDiagnosisRecord | null;
  consultation: ConsultationRecord | null;
};

function digits(value: string) {
  return value.replace(/\D/g, "");
}

function formatCreatedAt(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function safeLesson(value: unknown): LessonExperience {
  if (!value || typeof value !== "object") return { hasExperience: null, subjects: "", period: "" };
  const lesson = value as Partial<LessonExperience>;
  return {
    hasExperience: typeof lesson.hasExperience === "boolean" ? lesson.hasExperience : null,
    subjects: typeof lesson.subjects === "string" ? lesson.subjects : "",
    period: typeof lesson.period === "string" ? lesson.period : "",
  };
}

function safeSchedule(value: unknown): SchedulePreference[] {
  return Array.isArray(value) ? value as SchedulePreference[] : [];
}

function rangeLabel(low: string, high: string) {
  return low || high ? `${low || "?"} ~ ${high || "?"}` : "미입력";
}

function seoulDay(value: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

function seoulMonth(value: Date) {
  return seoulDay(value).slice(0, 7);
}

function monthOfIso(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : seoulMonth(date);
}

function shiftMonthKey(key: string, delta: number) {
  const [year, month] = key.split("-").map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthKeyLabel(key: string) {
  const [year, month] = key.split("-");
  return `${year}년 ${Number(month)}월`;
}

function formatTrialDateTime(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

function datetimeLocalValue(value: string | null) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(value));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function reservationScheduleLabel(item: ReservationRecord["schedule_preferences"][number]) {
  const days = item.days?.length ? item.days.join(", ") : item.day || "요일 미입력";
  const time = item.timeSlot || item.timeText || "시간 미입력";
  return `${days} · ${time}`;
}

function toTwelveHour(hour: string) {
  if (!hour) return { period: "", hour: "" };
  const normalizedHour = Number(hour) % 24;
  return {
    period: normalizedHour < 12 ? "오전" : "오후",
    hour: String(normalizedHour % 12 || 12).padStart(2, "0"),
  };
}

function toTwentyFourHour(period: string, hour: string) {
  if (!period || !hour) return "";
  const normalizedHour = Number(hour) % 12 + (period === "오후" ? 12 : 0);
  return String(normalizedHour).padStart(2, "0");
}

type EditableSlot = { subject: string; atLocal: string; teacher: string; room: string };

function subjectBaseName(entry: string) { return entry.replace(/\(.*\)$/, "").trim(); }
function subjectMatchTokens(entry: string) {
  const detail = /\((.*)\)/.exec(entry)?.[1] || "";
  return [subjectBaseName(entry), ...detail.split(",").map((token) => token.trim())].filter(Boolean);
}
function teacherTeachesSubject(subjectEntry: string, teacherSubjectText: string) {
  if (!teacherSubjectText) return false;
  const teacherTokens = teacherSubjectText.split(/[,·/\s]+/).map((token) => token.trim()).filter(Boolean);
  return subjectMatchTokens(subjectEntry).some((token) => teacherTokens.some((teacherToken) => teacherToken.includes(token) || token.includes(teacherToken)));
}
function timeRangesOverlap(startA: string, endA: string, startB: string, endB: string) { return startA < endB && startB < endA; }
function addMinutesToClock(time: string, minutes: number) {
  const [hourPart, minutePart] = time.split(":").map(Number);
  const total = hourPart * 60 + minutePart + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
// "메인 랩 · 서브 미디, 기타" 형태로 표시 — 첫 과목이 메인이라는 규칙을 화면에 그대로 드러낸다.
function subjectsLabel(subjects: string[]) {
  if (subjects.length === 0) return "";
  if (subjects.length === 1) return subjects[0];
  return `메인 ${subjects[0]} · 서브 ${subjects.slice(1).join(", ")}`;
}

function slotsFromRecord(record: ReservationRecord): EditableSlot[] {
  // 체험수업 배정은 메인 과목(첫 번째) 하나만 — 서브 과목은 상담 참고용이라 배정 칸을 만들지 않는다.
  const subjects = record.subjects.length > 0 ? [record.subjects[0]] : ["체험"];
  return subjects.map((entry, index) => {
    const saved = (record.trial_slots || []).find((slot) => slot.subject === entry);
    if (saved) return { subject: entry, atLocal: datetimeLocalValue(saved.at), teacher: saved.teacher || "", room: saved.room || "" };
    if (index === 0 && (record.confirmed_at || record.trial_teacher || record.trial_room)) {
      return { subject: entry, atLocal: datetimeLocalValue(record.confirmed_at), teacher: record.trial_teacher || "", room: record.trial_room || "" };
    }
    return { subject: entry, atLocal: "", teacher: "", room: "" };
  });
}

function TrialSlotEditor({ slot, options, disabled, idPrefix, ownName, onChange }: { slot: EditableSlot; options: CrmScheduleOptions | null; disabled: boolean; idPrefix: string; ownName: string; onChange: (next: EditableSlot) => void }) {
  const [initialDatePart = "", initialTimePart = ""] = slot.atLocal.split("T");
  const [initialYear = "", initialMonth = "", initialDay = ""] = initialDatePart.split("-");
  const [initialHour24 = "", initialMinute = ""] = initialTimePart.split(":");
  const initialTwelve = toTwelveHour(initialHour24);
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [day, setDay] = useState(initialDay);
  const [period, setPeriod] = useState(initialTwelve.period);
  const [hour, setHour] = useState(initialTwelve.hour);
  const [minute, setMinute] = useState(initialMinute);
  const selectClass = "min-h-12 min-w-0 rounded-xl border-[1.5px] border-[#d8d2c8] bg-white px-2 text-sm font-bold focus:border-[#e8a23d] focus:outline-none disabled:bg-[#eee9e0]";

  function emitDateTime(nextYear: string, nextMonth: string, nextDay: string, nextPeriod: string, nextHour: string, nextMinute: string) {
    const nextHour24 = toTwentyFourHour(nextPeriod, nextHour);
    const complete = /^\d{4}$/.test(nextYear) && nextMonth && nextDay && nextHour24 && nextMinute;
    onChange({ ...slot, atLocal: complete ? `${nextYear}-${nextMonth}-${nextDay}T${nextHour24}:${nextMinute}` : "" });
  }

  const hour24 = toTwentyFourHour(period, hour);
  const datePart = /^\d{4}$/.test(year) && month && day ? `${year}-${month}-${day}` : "";
  const startTime = hour24 && minute ? `${hour24}:${minute}` : "";
  // 체험수업은 30분 단위 — 강사가 체험 직후 정각/30분에 다음 수업에 들어갈 수 있다
  const endTime = startTime ? addMinutesToClock(startTime, 30) : "";
  // 본인(이 예약 학생)의 체험수업은 사용중으로 치지 않는다 — 자기 배정 때문에 강사·연습실이 잠기는 혼동 방지
  const dayBusySlots = datePart ? (options?.busySlots || []).filter((busySlot) => busySlot.date === datePart && busySlot.student !== ownName) : [];
  const overlapping = startTime ? dayBusySlots.filter((busySlot) => timeRangesOverlap(startTime, endTime, busySlot.start, busySlot.end)) : [];
  const busyLabel = (busySlot: { start: string; student: string; kind?: string }) => `${busySlot.start} ${busySlot.student} ${busySlot.kind === "체험" ? "체험수업" : "수업"}`;

  const subjectTeachers = options?.teacherSubjects && Object.keys(options.teacherSubjects).length > 0
    ? (options.teachers || []).filter((name) => teacherTeachesSubject(slot.subject, options.teacherSubjects?.[name] || ""))
    : (options?.teachers || []);
  const teacherList = Array.from(new Set([...(subjectTeachers.length > 0 ? subjectTeachers : options?.teachers || []), ...(slot.teacher ? [slot.teacher] : [])]));
  const roomList = Array.from(new Set([...(options?.rooms || []), ...(slot.room ? [slot.room] : [])]));

  return <div className="rounded-xl border border-[#e4ded4] bg-[#faf9f6] p-2.5">
    <p className="text-sm font-black text-[#4a453d]">{slot.subject} 체험수업</p>
    <div className="mt-1.5"><BirthDateFields value={{ year, month, day }} onChange={(next) => { setYear(next.year); setMonth(next.month); setDay(next.day); emitDateTime(next.year, next.month, next.day, period, hour, minute); }} inputClassName={selectClass} autoComplete={false} disabled={disabled} idPrefix={idPrefix} labelPrefix={`${slot.subject} 체험`} /></div>
    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
      <select aria-label={`${slot.subject} 오전 또는 오후`} value={period} onChange={(event) => { setPeriod(event.target.value); emitDateTime(year, month, day, event.target.value, hour, minute); }} disabled={disabled} className={selectClass}><option value="">오전/오후</option><option value="오전">오전</option><option value="오후">오후</option></select>
      <select aria-label={`${slot.subject} 시`} value={hour} onChange={(event) => { setHour(event.target.value); emitDateTime(year, month, day, period, event.target.value, minute); }} disabled={disabled} className={selectClass}><option value="">시</option>{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map((item) => <option key={item} value={item}>{Number(item)}시</option>)}</select>
      <select aria-label={`${slot.subject} 분`} value={minute} onChange={(event) => { setMinute(event.target.value); emitDateTime(year, month, day, period, hour, event.target.value); }} disabled={disabled} className={selectClass}><option value="">분</option>{["00", "30"].map((item) => <option key={item} value={item}>{item}분</option>)}</select>
    </div>
    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
      <select aria-label={`${slot.subject} 체험 강사`} value={slot.teacher} onChange={(event) => onChange({ ...slot, teacher: event.target.value })} disabled={disabled} className={selectClass}>
        <option value="">강사 선택</option>
        {teacherList.map((name) => {
          const teacherBusy = overlapping.find((busySlot) => busySlot.teacher === name);
          return <option key={name} value={name} disabled={Boolean(teacherBusy) && name !== slot.teacher}>{name}{teacherBusy ? ` (${busyLabel(teacherBusy)})` : ""}</option>;
        })}
      </select>
      <select aria-label={`${slot.subject} 체험 연습실`} value={slot.room} onChange={(event) => onChange({ ...slot, room: event.target.value })} disabled={disabled} className={selectClass}>
        <option value="">연습실 선택</option>
        {roomList.map((name) => {
          const occupant = overlapping.find((busySlot) => busySlot.room === name);
          return <option key={name} value={name} disabled={Boolean(occupant) && name !== slot.room}>{name}{occupant ? ` (${busyLabel(occupant)})` : ""}</option>;
        })}
      </select>
    </div>
  </div>;
}

type ReservationInfoFields = { name: string; phone: string; gender: string; birth_date: string; lesson_type: "입시" | "취미" | ""; subjects: string[]; schedule_note: string; learning_goal: string };

// 예약의 인적정보(이름·전화·과목 등)를 카드에서 바로 고친다.
// 링크로 접수된 예약은 부모가 직접 적어 오타가 잦은데, 지금까지는 지우고 다시 받는 수밖에 없었다.
function ReservationInfoEditor({ record, busy, onSave, onCancel }: { record: ReservationRecord; busy: boolean; onSave: (fields: ReservationInfoFields) => void; onCancel: () => void }) {
  const [fields, setFields] = useState<ReservationInfoFields>({
    name: record.name, phone: record.phone, gender: record.gender || "", birth_date: record.birth_date || "",
    lesson_type: record.lesson_type || "", subjects: [...record.subjects], schedule_note: record.schedule_note || "", learning_goal: record.learning_goal || ""
  });
  const subjectOptions = Array.from(new Set([...SUBJECT_OPTIONS, ...record.subjects]));
  const set = <K extends keyof ReservationInfoFields>(key: K, value: ReservationInfoFields[K]) => setFields((current) => ({ ...current, [key]: value }));
  const toggleSubject = (subject: string) => set("subjects", fields.subjects.includes(subject) ? fields.subjects.filter((item) => item !== subject) : [...fields.subjects, subject]);
  const inputClass = "min-h-12 w-full rounded-xl border border-[#e4ded4] bg-white px-3 text-sm text-[#4a453d] outline-none focus:border-[#e8a23d]";
  const phoneDigits = fields.phone.replace(/\D/g, "");
  const invalid = !fields.name.trim() ? "성함을 입력해 주세요." : (phoneDigits.length !== 10 && phoneDigits.length !== 11) ? "전화번호를 10~11자리로 입력해 주세요." : fields.subjects.length === 0 ? "희망 과목을 하나 이상 선택해 주세요." : "";
  return <div className="rounded-xl border-[1.5px] border-[#e8a23d]/70 bg-white p-3">
    <p className="text-sm font-black text-[#b76e08]">✏️ 예약 정보 수정</p>
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <label className="text-xs font-bold text-[#6b6459]">이름<input value={fields.name} onChange={(event) => set("name", event.target.value)} disabled={busy} className={`mt-1 ${inputClass}`} /></label>
      <label className="text-xs font-bold text-[#6b6459]">전화번호<input value={fields.phone} onChange={(event) => set("phone", event.target.value)} disabled={busy} inputMode="tel" className={`mt-1 ${inputClass}`} /></label>
      <label className="text-xs font-bold text-[#6b6459]">성별<select value={fields.gender} onChange={(event) => set("gender", event.target.value)} disabled={busy} className={`mt-1 ${inputClass}`}><option value="">선택 안 함</option><option value="남">남</option><option value="여">여</option></select></label>
      <label className="text-xs font-bold text-[#6b6459]">생년월일<input value={fields.birth_date} onChange={(event) => set("birth_date", event.target.value)} disabled={busy} placeholder="2010-03-15" className={`mt-1 ${inputClass}`} /></label>
      <label className="text-xs font-bold text-[#6b6459]">수업 유형<select value={fields.lesson_type} onChange={(event) => set("lesson_type", event.target.value as ReservationInfoFields["lesson_type"])} disabled={busy} className={`mt-1 ${inputClass}`}><option value="">선택 안 함</option><option value="취미">취미</option><option value="입시">입시</option></select></label>
    </div>
    <p className="mt-3 text-xs font-bold text-[#6b6459]">희망 과목</p>
    <div className="mt-1 flex flex-wrap gap-1.5">
      {subjectOptions.map((subject) => (
        <button key={subject} type="button" disabled={busy} onClick={() => toggleSubject(subject)} className={`min-h-10 rounded-lg px-3 text-sm font-bold ${fields.subjects.includes(subject) ? "bg-[#2b2723] text-white" : "border border-[#e4ded4] bg-[#faf9f6] text-[#6b6459]"}`}>{subject}</button>
      ))}
    </div>
    <label className="mt-3 block text-xs font-bold text-[#6b6459]">배우고 싶은 것<textarea value={fields.learning_goal} onChange={(event) => set("learning_goal", event.target.value)} disabled={busy} rows={2} className={`mt-1 ${inputClass} min-h-0 py-2`} /></label>
    <label className="mt-3 block text-xs font-bold text-[#6b6459]">참고 메모<textarea value={fields.schedule_note} onChange={(event) => set("schedule_note", event.target.value)} disabled={busy} rows={2} className={`mt-1 ${inputClass} min-h-0 py-2`} /></label>
    {invalid ? <p className="mt-2 text-xs font-bold text-red-700">{invalid}</p> : null}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" disabled={busy || Boolean(invalid)} onClick={() => onSave(fields)} className="min-h-12 rounded-xl bg-[#e8a23d] px-5 text-sm font-black text-[#2b2723] disabled:opacity-50">{busy ? "저장 중…" : "저장"}</button>
      <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 rounded-xl border border-[#e4ded4] bg-white px-4 text-sm font-bold text-[#6b6459]">취소</button>
    </div>
  </div>;
}

function ReservationConfirmEditor({ record, busy, options, onSave, onDirtyChange }: { record: ReservationRecord; busy: boolean; options: CrmScheduleOptions | null; onSave: (slots: EditableSlot[]) => void; onDirtyChange?: (dirty: boolean) => void }) {
  const initialSlots = slotsFromRecord(record);
  const [slots, setSlots] = useState<EditableSlot[]>(initialSlots);
  // 상담이 끝난 뒤(상담완료)에도 체험수업 날짜·강사·연습실은 바꿀 수 있어야 한다.
  // 토요일에 상담만 받고 체험은 다른 요일로 잡는 학생이 많은데, 예전에는 상담완료가 되면 잠겨서 못 고쳤다.
  const disabled = busy;
  const unchanged = JSON.stringify(slots) === JSON.stringify(initialSlots);
  const hasAnySchedule = slots.some((slot) => slot.atLocal);
  // 저장하지 않은 배정 변경이 있으면 부모(카드)에게 알려 상담 시작 버튼을 잠근다
  useEffect(() => { onDirtyChange?.(!unchanged); }, [unchanged, onDirtyChange]);
  return <div>
    <p className="text-sm font-extrabold text-[#6b6459]">체험수업 배정 {slots.length > 1 ? `(${slots.length}과목)` : ""}</p>
    <div className="mt-1.5 space-y-2">
      {slots.map((slot, index) => (
        <TrialSlotEditor
          key={slot.subject}
          slot={slot}
          options={options}
          disabled={disabled}
          idPrefix={`reservation-slot-${record.id}-${index}`}
          ownName={record.name}
          onChange={(next) => setSlots((current) => current.map((item, itemIndex) => (itemIndex === index ? next : item)))}
        />
      ))}
    </div>
    {options && options.teachers.length === 0 ? <p className="mt-1 text-xs font-semibold text-[#9a9389]">강사 목록은 CRM 상담관리 화면을 한 번 열면 채워져요</p> : null}
    <button type="button" disabled={disabled || unchanged || !hasAnySchedule} onClick={() => onSave(slots)} className="mt-2 min-h-12 w-full rounded-xl bg-[#e8a23d] px-4 text-sm font-black text-[#2b2723] disabled:bg-[#eee9e0] disabled:text-[#9a9389]">{busy ? "저장 중…" : "체험수업 배정 저장"}</button>
  </div>;
}

// 상담 파이프라인 단계: 예약(배정 전) → 상담중(체험·강사 확정) → 완료(체험수업 30분이 지났거나 상담 카드 작성됨)
type ReservationStage = "예약" | "상담중" | "완료";
const TRIAL_LESSON_MINUTES = 30;
function reservationStageOf(item: ReservationRecord, now: number): ReservationStage {
  if (item.status === "상담완료") return "완료";
  const slots = (item.trial_slots || []).filter((slot) => slot.at);
  const assignedTimes = slots.length > 0
    ? slots.filter((slot) => slot.teacher).map((slot) => slot.at as string)
    : item.confirmed_at && item.trial_teacher ? [item.confirmed_at] : [];
  if (assignedTimes.length === 0) return "예약";
  const lastEnd = Math.max(...assignedTimes.map((at) => new Date(at).getTime())) + TRIAL_LESSON_MINUTES * 60 * 1000;
  return now >= lastEnd ? "완료" : "상담중";
}

export function AdminDashboard({ initialView = "consultations", lockedBranch, lockedTeacher }: { initialView?: AdminView; lockedBranch?: string; lockedTeacher?: string }) {
  const teacherMode = Boolean(lockedTeacher);
  const [auth, setAuth] = useState<AuthState>("checking");
  const [crmOptions, setCrmOptions] = useState<CrmScheduleOptions | null>(null);
  const [unsavedTrialIds, setUnsavedTrialIds] = useState<string[]>([]);
  const [rulesDocOpen, setRulesDocOpen] = useState(false);
  const [branchFilter, setBranchFilter] = useState<string>(lockedBranch || DEFAULT_BRANCH);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [records, setRecords] = useState<ConsultationRecord[]>([]);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [diagnoses, setDiagnoses] = useState<VocalDiagnosisRecord[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [consentRequests, setConsentRequests] = useState<ConsentRequestRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [diagnosesLoading, setDiagnosesLoading] = useState(false);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [consentsLoading, setConsentsLoading] = useState(false);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [cardFilter, setCardFilter] = useState<CardFilter>("전체");
  const [registrationFilter, setRegistrationFilter] = useState<"전체" | "미등록" | "등록완료">("전체");
  const [monthKey, setMonthKey] = useState(() => seoulMonth(new Date()));
  const [showPastArchive, setShowPastArchive] = useState(false);
  const [view, setView] = useState<AdminView>(initialView);
  const [renderedAt] = useState(() => Date.now());
  const [selected, setSelected] = useState<ConsultationRecord | null>(null);
  const [updatingId, setUpdatingId] = useState("");
  const [deletingKey, setDeletingKey] = useState("");
  const [diagnosisBusyId, setDiagnosisBusyId] = useState("");
  const [diagnosisEditor, setDiagnosisEditor] = useState<DiagnosisEditorState | null>(null);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  // 지점이 주소로 고정되지 않은 화면(지점을 손으로 고르는 화면)에서는 상담 링크를 만들지 않는다.
  // (2026-12-26 사고: 하남미사점에서 보낸 링크가 관악점 링크였다 — 지점 선택 목록에서 옆 지점이 골라진 채 링크가 나갈 수 있었다)
  const [linkBlockedOpen, setLinkBlockedOpen] = useState(false);
  const [registrationRecord, setRegistrationRecord] = useState<ConsultationRecord | null>(null);
  // 서명 없이 등록할지 묻는 창 (상담 뒤 나중에 등록을 결정해 지금 서명을 받을 수 없는 경우)
  const [registrationChoice, setRegistrationChoice] = useState<ConsultationRecord | null>(null);
  const [consentViewer, setConsentViewer] = useState<{ consentId: string; consultation: ConsultationRecord } | null>(null);
  const [signatureRecord, setSignatureRecord] = useState<ConsultationRecord | null>(null);

  const loadConsultations = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/consultations", { cache: "no-store" });
      if (response.status === 401) {
        setAuth("signed-out");
        setRecords([]);
        return;
      }
      const result = (await response.json()) as ConsultationRecord[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) {
        throw new Error(!Array.isArray(result) && result.error ? result.error : "목록을 불러오지 못했습니다.");
      }
      setRecords(result);
      setAuth("signed-in");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDiagnoses = useCallback(async () => {
    setDiagnosesLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/vocal-diagnoses", { cache: "no-store" });
      if (response.status === 401) {
        setAuth("signed-out");
        setDiagnoses([]);
        return;
      }
      const result = (await response.json()) as VocalDiagnosisRecord[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) {
        throw new Error(!Array.isArray(result) && result.error ? result.error : "진단서 목록을 불러오지 못했습니다.");
      }
      setDiagnoses(result);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "진단서 목록을 불러오지 못했습니다.");
    } finally {
      setDiagnosesLoading(false);
    }
  }, []);

  const loadReservations = useCallback(async () => {
    setReservationsLoading(true);
    try {
      const response = await fetch("/api/admin/reservations", { cache: "no-store" });
      if (response.status === 401) { setAuth("signed-out"); setReservations([]); return; }
      const result = await response.json() as ReservationRecord[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) && result.error ? result.error : "예약 목록을 불러오지 못했습니다.");
      setReservations(result);
    } catch (error) { setLoadError(error instanceof Error ? error.message : "예약 목록을 불러오지 못했습니다."); }
    finally { setReservationsLoading(false); }
  }, []);

  const loadConsents = useCallback(async () => {
    setConsentsLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/consents", { cache: "no-store" });
      if (response.status === 401) {
        setAuth("signed-out");
        setConsents([]);
        return;
      }
      const result = (await response.json()) as ConsentRecord[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) {
        throw new Error(!Array.isArray(result) && result.error ? result.error : "동의서 목록을 불러오지 못했습니다.");
      }
      setConsents(result);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "동의서 목록을 불러오지 못했습니다.");
    } finally {
      setConsentsLoading(false);
    }
  }, []);

  const loadConsentRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      const response = await fetch("/api/admin/consent-requests", { cache: "no-store" });
      if (response.status === 401) { setAuth("signed-out"); setConsentRequests([]); return; }
      const result = await response.json() as ConsentRequestRecord[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) && result.error ? result.error : "서명 요청 상태를 불러오지 못했습니다.");
      setConsentRequests(result);
    } catch (error) { setLoadError(error instanceof Error ? error.message : "서명 요청 상태를 불러오지 못했습니다."); }
    finally { setRequestsLoading(false); }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function checkSession() {
      try {
        const response = await fetch("/api/admin/session", { cache: "no-store" });
        if (cancelled) return;
        if (response.ok) {
          setAuth("signed-in");
          await Promise.all([loadConsultations(), loadReservations(), loadDiagnoses(), loadConsents(), loadConsentRequests()]);
        } else {
          setAuth("signed-out");
        }
      } catch {
        if (!cancelled) setAuth("signed-out");
      }
    }
    void checkSession();
    return () => { cancelled = true; };
  }, [loadConsultations, loadConsentRequests, loadConsents, loadDiagnoses, loadReservations]);

  useEffect(() => {
    if (auth !== "signed-in") return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/admin/crm-options?branch=${encodeURIComponent(branchFilter)}`, { cache: "no-store" });
        if (!response.ok || cancelled) return;
        const data = await response.json() as CrmScheduleOptions;
        if (!cancelled) {
          setCrmOptions({
            teachers: data.teachers || [],
            rooms: data.rooms || [],
            teacherSubjects: data.teacherSubjects || {},
            busySlots: data.busySlots || []
          });
        }
      } catch { /* 목록이 없으면 선택지 없이 표시 */ }
    })();
    return () => { cancelled = true; };
  }, [auth, branchFilter]);

  // 모든 목록은 선택된 지점의 데이터만 보여준다 (지점 표시가 없는 예전 데이터는 기본 지점으로 간주)
  // 강사 모드(lockedTeacher)에서는 그 강사에게 체험수업이 배정된 학생만 보인다
  const reservationMatchesTeacher = (item: ReservationRecord) => (
    !lockedTeacher
    || item.trial_teacher === lockedTeacher
    || (Array.isArray(item.trial_slots) && item.trial_slots.some((slot) => slot.teacher === lockedTeacher))
  );
  const branchReservations = useMemo(
    () => reservations.filter((item) => (item.branch_name || DEFAULT_BRANCH) === branchFilter && reservationMatchesTeacher(item)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reservations, branchFilter, lockedTeacher]
  );
  const branchRecords = useMemo(() => {
    const scoped = records.filter((item) => (item.branch_name || DEFAULT_BRANCH) === branchFilter);
    if (!lockedTeacher) return scoped;
    const myReservationIds = new Set(branchReservations.map((item) => item.id));
    return scoped.filter((item) => (
      (item.reservation_id && myReservationIds.has(item.reservation_id))
      || item.assigned_teacher === lockedTeacher
    ));
  }, [records, branchFilter, lockedTeacher, branchReservations]);
  const branchDiagnoses = useMemo(() => {
    const recordIds = new Set(branchRecords.map((item) => item.id));
    return diagnoses.filter((item) => (
      item.consultation_id
        ? recordIds.has(item.consultation_id)
        : !lockedTeacher && (item.branch_name || DEFAULT_BRANCH) === branchFilter
    ));
  }, [diagnoses, branchRecords, branchFilter, lockedTeacher]);
  const branchConsents = useMemo(() => {
    const recordIds = new Set(branchRecords.map((item) => item.id));
    return consents.filter((item) => recordIds.has(item.consultation_id));
  }, [consents, branchRecords]);
  // 전체 지점 목록: 상담 기록이 없는 지점도 고를 수 있게 CRM에서 정답 목록을 받아온다.
  // 지점 이름은 CRM 지점 관리와 똑같이 보여 준다 (원장 지시 2026-12-16): CRM 이 순서(다지점 관리 순서)와
  // 화면에 보이는 이름(「1호점 군포본점」…)을 함께 내려준다. 조회·저장에는 저장된 이름을 그대로 쓰고, 보여 줄 때만 바꾼다.
  const [crmBranchNames, setCrmBranchNames] = useState<string[]>([]);
  const [crmBranchLabels, setCrmBranchLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    fetch("https://220-9-crm-crm-crm-next.vercel.app/api/branches", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { branches?: string[]; labels?: Record<string, string> }) => {
        if (cancelled) return;
        if (Array.isArray(data?.branches)) setCrmBranchNames(data.branches.filter(Boolean));
        if (data?.labels && typeof data.labels === "object") {
          // 띄어쓰기가 두 칸인 지점 이름("5호점  안양")도 찾을 수 있게 한 칸으로 맞춰 둔다
          setCrmBranchLabels(Object.fromEntries(
            Object.entries(data.labels)
              .filter(([, label]) => typeof label === "string" && label.trim())
              .map(([name, label]) => [name.replace(/\s+/g, " ").trim(), label.trim()])
          ));
        }
      })
      .catch(() => { /* CRM 응답 실패 시 기존 방식(기록 있는 지점만, 저장된 이름 그대로)으로 동작 */ });
    return () => { cancelled = true; };
  }, []);
  const branchLabel = (name: string) => crmBranchLabels[name.replace(/\s+/g, " ").trim()] || name;
  const branchOptions = useMemo(() => {
    // CRM 목록을 받았으면 그 순서가 먼저, 받지 못했으면 예전처럼 기본 지점부터
    const names = new Set<string>(crmBranchNames.length > 0 ? crmBranchNames : [DEFAULT_BRANCH]);
    names.add(DEFAULT_BRANCH);
    reservations.forEach((item) => names.add(item.branch_name || DEFAULT_BRANCH));
    records.forEach((item) => names.add(item.branch_name || DEFAULT_BRANCH));
    diagnoses.forEach((item) => { if (item.branch_name) names.add(item.branch_name); });
    return Array.from(names);
  }, [crmBranchNames, reservations, records, diagnoses]);

  // 월 단위 보기: 이번 달 접수·이번 달 체험 확정 건을 보여주고,
  // 아직 진행 중(대기·확정)인 예약은 지난달 접수여도 이번 달 화면에 이월되어 계속 보인다
  const currentMonthKey = seoulMonth(new Date());
  const monthlyRecords = useMemo(
    () => branchRecords.filter((record) => monthOfIso(record.created_at) === monthKey),
    [branchRecords, monthKey]
  );
  const monthlyDiagnoses = useMemo(
    () => branchDiagnoses.filter((diagnosis) => monthOfIso(diagnosis.created_at) === monthKey),
    [branchDiagnoses, monthKey]
  );
  const monthlyReservations = useMemo(() => branchReservations.filter((item) => (
    monthOfIso(item.created_at) === monthKey
    || monthOfIso(item.confirmed_at) === monthKey
    || (monthKey === currentMonthKey && item.status !== "상담완료")
  )), [branchReservations, monthKey, currentMonthKey]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("ko-KR");
    const queryDigits = digits(query);
    return monthlyRecords.filter((record) => {
      if (cardFilter !== "전체" && record.card_type !== cardFilter) return false;
      if (registrationFilter === "등록완료" && record.status !== "등록") return false;
      if (registrationFilter === "미등록" && record.status === "등록") return false;
      if (!query) return true;
      return record.name.toLocaleLowerCase("ko-KR").includes(query)
        || (queryDigits.length > 0 && (
          digits(record.student_phone).includes(queryDigits)
          || digits(record.parent_phone).includes(queryDigits)
        ));
    });
  }, [cardFilter, registrationFilter, monthlyRecords, search]);

  const filteredDiagnoses = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("ko-KR");
    if (!query) return monthlyDiagnoses;
    return monthlyDiagnoses.filter((diagnosis) => diagnosis.student_name.toLocaleLowerCase("ko-KR").includes(query));
  }, [monthlyDiagnoses, search]);

  const filteredReservations = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("ko-KR");
    const queryDigits = digits(query);
    const today = seoulDay(new Date());
    return monthlyReservations.filter((item) => !query || item.name.toLocaleLowerCase("ko-KR").includes(query) || (queryDigits && digits(item.phone).includes(queryDigits))).sort((a, b) => {
      const aToday = a.confirmed_at && seoulDay(new Date(a.confirmed_at)) === today ? 1 : 0;
      const bToday = b.confirmed_at && seoulDay(new Date(b.confirmed_at)) === today ? 1 : 0;
      return bToday - aToday || new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [monthlyReservations, search]);

  // 예약 ↔ 상담 카드 연결 (단계 분류에서 먼저 필요하므로 위쪽에서 선언)
  const consultationByReservation = useMemo(() => new Map(records.flatMap((item) => item.reservation_id ? [[item.reservation_id, item] as const] : [])), [records]);

  // 파이프라인 단계별 분류 (검색 반영된 목록)
  const stagedReservations = useMemo(() => {
    const groups: Record<ReservationStage, ReservationRecord[]> = { "예약": [], "상담중": [], "완료": [] };
    filteredReservations.forEach((item) => { groups[reservationStageOf(item, renderedAt)].push(item); });
    return groups;
  }, [filteredReservations, renderedAt]);
  const completedPendingReservations = useMemo(
    () => stagedReservations["완료"].filter((item) => !consultationByReservation.has(item.id)),
    [stagedReservations, consultationByReservation]
  );
  // 탭 숫자용 (검색과 무관하게 이번 달 전체 기준)
  const monthlyStageCounts = useMemo(() => {
    const counts = { "예약": 0, "상담중": 0, "완료": 0, pendingCompleted: 0 };
    monthlyReservations.forEach((item) => {
      const stage = reservationStageOf(item, renderedAt);
      counts[stage] += 1;
      if (stage === "완료" && !consultationByReservation.has(item.id)) counts.pendingCompleted += 1;
    });
    return counts;
  }, [monthlyReservations, consultationByReservation, renderedAt]);

  // 지난 상담 월별 보기: 모든 상담을 월 단위 섹션으로 정리 (검색 적용, 최신 달부터)
  const archiveGroups = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("ko-KR");
    const queryDigits = digits(query);
    const rows = branchRecords.filter((record) => !query
      || record.name.toLocaleLowerCase("ko-KR").includes(query)
      || (queryDigits.length > 0 && (digits(record.student_phone).includes(queryDigits) || digits(record.parent_phone).includes(queryDigits))));
    const map = new Map<string, ConsultationRecord[]>();
    rows.forEach((record) => {
      const key = monthOfIso(record.created_at) || "0000-00";
      map.set(key, [...(map.get(key) || []), record]);
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [branchRecords, search]);

  const diagnosisByConsultation = useMemo(() => new Map(
    diagnoses.flatMap((diagnosis) => diagnosis.consultation_id ? [[diagnosis.consultation_id, diagnosis] as const] : []),
  ), [diagnoses]);

  const consentByConsultation = useMemo(() => new Map(
    consents.map((consent) => [consent.consultation_id, consent] as const),
  ), [consents]);

  const latestRequestByConsultation = useMemo(() => {
    const map = new Map<string, ConsentRequestRecord>();
    for (const request of consentRequests) if (!map.has(request.consultation_id)) map.set(request.consultation_id, request);
    return map;
  }, [consentRequests]);

  const reservationById = useMemo(() => new Map(reservations.map((item) => [item.id, item] as const)), [reservations]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginBusy(true);
    setLoginError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "로그인하지 못했습니다.");
      setPassword("");
      setAuth("signed-in");
      await Promise.all([loadConsultations(), loadReservations(), loadDiagnoses(), loadConsents(), loadConsentRequests()]);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "로그인하지 못했습니다.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setRecords([]);
    setReservations([]);
    setDiagnoses([]);
    setConsents([]);
    setConsentRequests([]);
    setSelected(null);
    setDiagnosisEditor(null);
    setRegistrationRecord(null);
    setConsentViewer(null);
    setSignatureRecord(null);
    setAuth("signed-out");
  }

  const [editingInfoId, setEditingInfoId] = useState("");
  // 인적정보만 보낸다. 확정일시·배정은 서버가 건드리지 않는다.
  async function updateReservationInfo(record: ReservationRecord, fields: ReservationInfoFields) {
    setUpdatingId(record.id); setLoadError("");
    try {
      const response = await fetch(`/api/admin/reservations/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields)
      });
      const result = await response.json() as ReservationRecord | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result && result.error ? result.error : "예약 정보를 저장하지 못했습니다.");
      setReservations((current) => current.map((item) => item.id === result.id ? result : item));
      setEditingInfoId("");
    } catch (error) { setLoadError(error instanceof Error ? error.message : "예약 정보를 저장하지 못했습니다."); }
    finally { setUpdatingId(""); }
  }

  async function updateReservationSlots(record: ReservationRecord, slots: EditableSlot[]) {
    setUpdatingId(record.id); setLoadError("");
    try {
      const trialSlots = slots.map((slot) => ({
        subject: slot.subject,
        at: slot.atLocal ? new Date(slot.atLocal).toISOString() : null,
        teacher: slot.teacher,
        room: slot.room
      }));
      const scheduled = trialSlots.filter((slot) => slot.at).sort((a, b) => (a.at! < b.at! ? -1 : 1));
      const primary = scheduled[0] || trialSlots[0];
      const response = await fetch(`/api/admin/reservations/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed_at: scheduled[0]?.at ?? null,
          trial_teacher: primary?.teacher || null,
          trial_room: primary?.room || null,
          trial_slots: trialSlots
        })
      });
      const result = await response.json() as ReservationRecord | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result && result.error ? result.error : "체험수업 배정을 저장하지 못했습니다.");
      setReservations((current) => current.map((item) => item.id === result.id ? result : item));
    } catch (error) { setLoadError(error instanceof Error ? error.message : "체험수업 배정을 저장하지 못했습니다."); }
    finally { setUpdatingId(""); }
  }

  async function deleteRecord(target: DeleteTarget, id: string, name: string) {
    const label = target === "consultation" ? "상담 기록" : target === "reservation" ? "상담 예약" : "보컬 진단서";
    const linkedNotice = target === "consultation"
      ? "\n연결된 동의서·서명 요청·보컬 진단서도 함께 삭제됩니다."
      : target === "reservation"
        ? "\n이미 작성된 상담 기록은 삭제되지 않고 예약 연결만 해제됩니다."
        : "";
    if (!window.confirm(`${name}님의 ${label}을 삭제할까요?${linkedNotice}\n\n삭제 후에는 되돌릴 수 없습니다.`)) return;

    const endpoint = target === "consultation"
      ? `/api/admin/consultations/${id}`
      : target === "reservation"
        ? `/api/admin/reservations/${id}`
        : `/api/admin/vocal-diagnoses/${id}`;
    const key = `${target}:${id}`;
    setDeletingKey(key);
    setLoadError("");
    try {
      const response = await fetch(endpoint, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || `${label}을 삭제하지 못했습니다.`);

      if (target === "reservation") {
        setReservations((current) => current.filter((item) => item.id !== id));
        setRecords((current) => current.map((item) => item.reservation_id === id ? { ...item, reservation_id: null } : item));
        setSelected((current) => current?.reservation_id === id ? { ...current, reservation_id: null } : current);
      } else if (target === "consultation") {
        const deleted = records.find((item) => item.id === id);
        setRecords((current) => current.filter((item) => item.id !== id));
        setDiagnoses((current) => current.filter((item) => item.consultation_id !== id));
        setConsents((current) => current.filter((item) => item.consultation_id !== id));
        setConsentRequests((current) => current.filter((item) => item.consultation_id !== id));
        if (deleted?.reservation_id) {
          setReservations((current) => current.map((item) => item.id === deleted.reservation_id
            ? { ...item, status: item.confirmed_at ? "확정" : "대기" }
            : item));
        }
        setSelected((current) => current?.id === id ? null : current);
        setRegistrationRecord((current) => current?.id === id ? null : current);
        setSignatureRecord((current) => current?.id === id ? null : current);
        setConsentViewer((current) => current?.consultation.id === id ? null : current);
      } else {
        setDiagnoses((current) => current.filter((item) => item.id !== id));
        setDiagnosisEditor((current) => current?.diagnosis?.id === id ? null : current);
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : `${label}을 삭제하지 못했습니다.`);
    } finally {
      setDeletingKey("");
    }
  }

  const storeConsentRequest = useCallback((request: ConsentRequestRecord) => {
    setConsentRequests((current) => [request, ...current.filter((item) => item.id !== request.id)]);
  }, []);

  const upsertDiagnosis = useCallback((record: VocalDiagnosisRecord) => {
    setDiagnoses((current) => {
      const found = current.some((item) => item.id === record.id);
      return found
        ? current.map((item) => item.id === record.id ? record : item)
        : [record, ...current];
    });
  }, []);

  async function openDiagnosis(consultation: ConsultationRecord) {
    const existing = diagnosisByConsultation.get(consultation.id);
    if (existing) {
      setDiagnosisEditor({ diagnosis: existing, consultation });
      return;
    }
    if (diagnosisBusyId) return;
    setDiagnosisBusyId(consultation.id);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/vocal-diagnoses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultation_id: consultation.id }),
      });
      const result = (await response.json()) as VocalDiagnosisRecord | { error?: string };
      if (!response.ok || !("id" in result)) {
        throw new Error("error" in result && result.error ? result.error : "진단서를 만들지 못했습니다.");
      }
      upsertDiagnosis(result);
      setDiagnosisEditor({ diagnosis: result, consultation });
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "진단서를 만들지 못했습니다.");
    } finally {
      setDiagnosisBusyId("");
    }
  }

  // 상담지 토스: 체험 강사와 정규 강사가 다를 때, 관리자가 이 상담지를 볼 강사를 지정한다.
  async function assignConsultationTeacher(record: ConsultationRecord, teacherName: string) {
    if (updatingId) return;
    setUpdatingId(record.id);
    setLoadError("");
    try {
      const response = await fetch(`/api/admin/consultations/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigned_teacher: teacherName || null }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "담당 강사를 바꾸지 못했습니다.");
      setRecords((current) => current.map((item) => item.id === record.id ? { ...item, assigned_teacher: teacherName || null } : item));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "담당 강사를 바꾸지 못했습니다.");
    } finally {
      setUpdatingId("");
    }
  }

  async function updateStatus(record: ConsultationRecord, status: ConsultationStatus, options: { skipConsent?: boolean } = {}) {
    if (status === "등록" && !consentByConsultation.has(record.id) && !options.skipConsent) {
      setSelected(null);
      // 이미 등록 상태(서명만 남음)면 바로 동의서 화면, 아니면 "지금 서명 / 나중에 서명" 선택
      if (record.status === "등록") setRegistrationRecord(record);
      else setRegistrationChoice(record);
      return;
    }
    if (record.status === status || updatingId) return;
    setUpdatingId(record.id);
    setLoadError("");
    try {
      const response = await fetch(`/api/admin/consultations/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, ...(options.skipConsent ? { skipConsent: true } : {}) }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "상태를 바꾸지 못했습니다.");
      setRecords((current) => current.map((item) => item.id === record.id ? { ...item, status } : item));
      setSelected((current) => current?.id === record.id ? { ...current, status } : current);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "상태를 바꾸지 못했습니다.");
    } finally {
      setUpdatingId("");
    }
  }

  function completeRegistration(consent: ConsentRecord) {
    setConsents((current) => current.some((item) => item.id === consent.id)
      ? current.map((item) => item.id === consent.id ? consent : item)
      : [consent, ...current]);
    setRecords((current) => current.map((item) => item.id === consent.consultation_id ? { ...item, status: "등록" } : item));
    setSelected((current) => current?.id === consent.consultation_id ? { ...current, status: "등록" } : current);
    setRegistrationRecord(null);
    const consultation = records.find((item) => item.id === consent.consultation_id);
    if (consultation) setConsentViewer({ consentId: consent.id, consultation: { ...consultation, status: "등록" } });
  }

  if (auth === "checking") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f4f2ee] p-6">
        <p className="font-semibold text-[#6b6459]">관리자 세션을 확인하고 있어요…</p>
      </main>
    );
  }

  if (auth === "signed-out") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f4f2ee] p-5">
        <section className="w-full max-w-md rounded-[20px] bg-white p-7 shadow-[0_2px_14px_rgba(0,0,0,0.08)] sm:p-9">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[#2b2723] text-2xl text-white" aria-hidden="true">♬</div>
          <h1 className="mt-5 text-center text-2xl font-extrabold tracking-tight">상담 관리</h1>
          <p className="mt-2 text-center text-sm text-[#8a8378]">관리자 비밀번호를 입력해 주세요</p>
          <form onSubmit={login} className="mt-6">
            <label htmlFor="admin-password" className="mb-2 block text-sm font-bold text-[#6b6459]">비밀번호</label>
            <input id="admin-password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(event) => setPassword(event.target.value)} className="min-h-14 w-full rounded-xl border-[1.5px] border-[#d8d2c8] bg-[#faf9f6] px-4 text-lg focus:border-[#e8a23d] focus:bg-white focus:outline-none" />
            {loginError ? <p className="mt-3 text-sm font-semibold text-red-700" role="alert">{loginError}</p> : null}
            <button type="submit" disabled={loginBusy} className="mt-5 min-h-14 w-full rounded-[14px] bg-[#e8a23d] px-5 text-lg font-extrabold text-[#2b2723] shadow-[0_4px_14px_rgba(232,162,61,0.3)] disabled:opacity-60">
              {loginBusy ? "확인 중…" : "관리자 화면 열기"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-[#f4f2ee]">
      <header className="sticky top-0 z-20 bg-[#2b2723] px-5 py-4 text-white shadow-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div><h1 className="text-base font-extrabold sm:text-lg">라 실용음악학원 · 상담 관리</h1><p className="mt-0.5 text-xs text-[#b5aea3]">{branchLabel(branchFilter)} · {monthKeyLabel(monthKey)} · 예약 {monthlyReservations.length}건 · 상담 {monthlyRecords.length}건 · 등록완료 {monthlyRecords.filter((record) => record.status === "등록").length}건 · 보컬 진단서 {monthlyDiagnoses.length}건</p></div>
          <div className="flex flex-wrap gap-2">
            {lockedBranch ? (
              <span className="flex min-h-12 items-center rounded-xl border border-[#6b6459] px-3 text-sm font-bold text-[#d8d2c8]">{branchLabel(lockedBranch)}</span>
            ) : (
              <select aria-label="지점 선택" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} className="min-h-12 rounded-xl border border-[#6b6459] bg-[#2b2723] px-3 text-sm font-bold text-white">
                {branchOptions.map((name) => <option key={name} value={name}>{branchLabel(name)}</option>)}
              </select>
            )}
            {lockedTeacher ? (
              <span className="flex min-h-12 items-center rounded-xl bg-[#e8a23d] px-3 text-sm font-black text-[#2b2723]">{lockedTeacher} 강사 · 내 배정 학생</span>
            ) : null}
            {!teacherMode ? <Link href={`/reserve?src=crm&branch=${encodeURIComponent(branchFilter)}`} className="flex min-h-12 items-center rounded-xl bg-[#e8a23d] px-3.5 text-sm font-extrabold text-[#2b2723]">오프라인 신규상담 시작하기</Link> : null}
            {!teacherMode ? <button type="button" onClick={() => (lockedBranch ? setLinkDialogOpen(true) : setLinkBlockedOpen(true))} className="min-h-12 rounded-xl bg-sky-100 px-3.5 text-sm font-extrabold text-sky-900">온라인 신규상담 링크보내기</button> : null}
            <button type="button" onClick={() => setDiagnosisEditor({ diagnosis: null, consultation: null })} className="min-h-12 rounded-xl bg-violet-100 px-3.5 text-sm font-extrabold text-violet-900">새 진단서</button>
            {!teacherMode ? <button type="button" onClick={() => setRulesDocOpen(true)} className="min-h-12 rounded-xl bg-emerald-100 px-3.5 text-sm font-extrabold text-emerald-900">학원 규칙 동의서 업로드 하기</button> : null}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between rounded-[16px] bg-white p-2 shadow-[0_2px_10px_rgba(0,0,0,0.05)]" aria-label="월 선택">
          <button type="button" aria-label="이전 달" onClick={() => setMonthKey(shiftMonthKey(monthKey, -1))} className="min-h-12 min-w-12 rounded-xl bg-[#eee9e0] text-lg font-black text-[#4a453d]">◀</button>
          <div className="flex items-center gap-2">
            <p className="text-lg font-black">{monthKeyLabel(monthKey)}</p>
            {monthKey !== currentMonthKey ? (
              <button type="button" onClick={() => setMonthKey(currentMonthKey)} className="min-h-10 rounded-xl bg-[#e8a23d] px-3 text-xs font-black text-[#2b2723]">이번 달로</button>
            ) : null}
          </div>
          <button type="button" aria-label="다음 달" onClick={() => setMonthKey(shiftMonthKey(monthKey, 1))} className="min-h-12 min-w-12 rounded-xl bg-[#eee9e0] text-lg font-black text-[#4a453d]">▶</button>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-[16px] bg-[#ded8cf] p-2 sm:grid-cols-4" aria-label="관리 화면 선택">
          <button type="button" aria-pressed={view === "reservations"} onClick={() => setView("reservations")} className={`min-h-12 rounded-xl text-sm font-extrabold sm:text-base ${view === "reservations" ? "bg-white text-[#b76e08] shadow-sm" : "text-[#6b6459]"}`}>상담 예약 ({monthlyStageCounts["예약"]})</button>
          <button type="button" aria-pressed={view === "inprogress"} onClick={() => setView("inprogress")} className={`min-h-12 rounded-xl text-sm font-extrabold sm:text-base ${view === "inprogress" ? "bg-white text-sky-800 shadow-sm" : "text-[#6b6459]"}`}>상담중 ({monthlyStageCounts["상담중"]})</button>
          <button type="button" aria-pressed={view === "consultations"} onClick={() => setView("consultations")} className={`min-h-12 rounded-xl text-sm font-extrabold sm:text-base ${view === "consultations" ? "bg-white text-[#2b2723] shadow-sm" : "text-[#6b6459]"}`}>상담완료 ({monthlyRecords.length + monthlyStageCounts.pendingCompleted})</button>
          <button type="button" aria-pressed={view === "diagnoses"} onClick={() => setView("diagnoses")} className={`min-h-12 rounded-xl text-sm font-extrabold sm:text-base ${view === "diagnoses" ? "bg-white text-violet-800 shadow-sm" : "text-[#6b6459]"}`}>보컬 진단서 ({monthlyDiagnoses.length})</button>
        </div>

        <section className="rounded-[18px] bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.05)] sm:p-5">
          <div className={`grid gap-3 ${view === "consultations" ? "sm:grid-cols-[1fr_auto_auto]" : "sm:grid-cols-[1fr_auto]"}`}>
            <div>
              <label htmlFor="admin-search" className="sr-only">{view === "diagnoses" ? "진단서 학생 이름 검색" : "이름 또는 전화번호 검색"}</label>
              <input id="admin-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="min-h-12 w-full rounded-xl border-[1.5px] border-[#d8d2c8] bg-[#faf9f6] px-4 focus:border-[#e8a23d] focus:bg-white focus:outline-none" placeholder={view === "diagnoses" ? "진단서 학생 이름 검색" : "이름 또는 전화번호 뒷자리 검색"} />
            </div>
            {view === "consultations" ? (
              <div className="flex flex-wrap gap-2" aria-label="카드 종류 필터">
                {(["전체", "일반", "입시"] as CardFilter[]).map((filter) => (
                  <button key={filter} type="button" aria-pressed={cardFilter === filter} onClick={() => setCardFilter(filter)} className={`min-h-12 rounded-xl px-4 text-sm font-bold ${cardFilter === filter ? "bg-[#2b2723] text-white" : "bg-[#eee9e0] text-[#4a453d]"}`}>{filter}</button>
                ))}
                {(["미등록", "등록완료"] as const).map((filter) => {
                  const count = monthlyRecords.filter((record) => (filter === "등록완료" ? record.status === "등록" : record.status !== "등록")).length;
                  const active = registrationFilter === filter;
                  return (
                    <button key={filter} type="button" aria-pressed={active} onClick={() => setRegistrationFilter(active ? "전체" : filter)} className={`min-h-12 rounded-xl px-4 text-sm font-bold ${active ? filter === "등록완료" ? "bg-emerald-600 text-white" : "bg-amber-600 text-white" : filter === "등록완료" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>{filter} ({count})</button>
                  );
                })}
                <button type="button" aria-pressed={showPastArchive} onClick={() => setShowPastArchive((current) => !current)} className={`min-h-12 rounded-xl px-4 text-sm font-bold ${showPastArchive ? "bg-violet-600 text-white" : "bg-violet-100 text-violet-900"}`}>{showPastArchive ? "이번 달 보기로" : "지난 상담 월별 보기"}</button>
              </div>
            ) : null}
            <button type="button" onClick={() => void Promise.all([loadConsultations(), loadReservations(), loadDiagnoses(), loadConsents(), loadConsentRequests()])} disabled={loading || reservationsLoading || diagnosesLoading || consentsLoading || requestsLoading} className="min-h-12 rounded-xl bg-[#e8a23d] px-4 text-sm font-extrabold text-[#2b2723] disabled:opacity-60">{loading || reservationsLoading || diagnosesLoading || consentsLoading || requestsLoading ? "불러오는 중…" : "새로고침"}</button>
          </div>
        </section>

        {loadError ? <p className="mt-4 rounded-xl bg-red-50 p-4 text-sm font-semibold text-red-700" role="alert">{loadError}</p> : null}

        {view === "consultations" && showPastArchive ? <section className="mt-4 space-y-4" aria-label="지난 상담 월별 보기">
          {archiveGroups.length === 0 ? (
            <div className="rounded-[18px] bg-white p-10 text-center text-[#8a8378]">상담 기록이 없습니다.</div>
          ) : null}
          {archiveGroups.map(([groupMonth, groupRecords]) => (
            <div key={groupMonth} className="rounded-[18px] bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.05)] sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eee9e0] pb-3">
                <h2 className="text-lg font-black">{monthKeyLabel(groupMonth)}</h2>
                <p className="text-sm font-bold text-[#6b6459]">상담 {groupRecords.length}건 · 등록완료 {groupRecords.filter((record) => record.status === "등록").length}건</p>
              </div>
              <div className="mt-1 divide-y divide-[#f3efe7]">
                {groupRecords.map((record) => (
                  <button key={record.id} type="button" onClick={() => setSelected(record)} className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 py-2 text-left">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold">{record.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${record.card_type === "입시" ? "bg-[#dcecf9] text-[#2f6d9f]" : "bg-[#eee9e0] text-[#5a5349]"}`}>{record.card_type}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${record.status === "등록" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{record.status === "등록" ? "등록완료" : "미등록"}</span>
                    </span>
                    <span className="text-xs text-[#9a9389]">{formatCreatedAt(record.created_at)}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section> : null}

        {view === "consultations" && !showPastArchive ? <section className="mt-4 space-y-3" aria-label="상담완료 목록">
          {completedPendingReservations.map((reservation) => (
            <article key={`pending-${reservation.id}`} className="rounded-[18px] border-2 border-[#e8a23d]/60 bg-amber-50 p-4 shadow-[0_2px_10px_rgba(0,0,0,0.05)] sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-[230px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-black">{reservation.name}</h2>
                    <span className="rounded-full bg-amber-200 px-2.5 py-1 text-xs font-black text-amber-900">체험수업 완료 · 상담 카드 대기</span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#4a453d]">{[reservation.phone, reservation.lesson_type, subjectsLabel(reservation.subjects)].filter(Boolean).join(" · ")}</p>
                  {(reservation.trial_slots?.length
                    ? reservation.trial_slots.filter((slot) => slot.at)
                    : reservation.confirmed_at ? [{ subject: reservation.subjects[0] || "체험", at: reservation.confirmed_at, teacher: reservation.trial_teacher || "", room: reservation.trial_room || "" }] : []
                  ).map((slot) => (
                    <p key={slot.subject} className="mt-1 text-sm text-[#6b6459]">{[slot.subject, formatTrialDateTime(slot.at), slot.teacher && `${slot.teacher} 강사`, slot.room].filter(Boolean).join(" · ")}</p>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!teacherMode ? <button type="button" onClick={() => setEditingInfoId(editingInfoId === reservation.id ? "" : reservation.id)} className="min-h-12 rounded-xl border border-[#e8a23d] bg-white px-4 text-sm font-extrabold text-[#b76e08]">{editingInfoId === reservation.id ? "수정 닫기" : "수정"}</button> : null}
                  <Link href={`/consult?reservation_id=${reservation.id}`} className="flex min-h-12 items-center rounded-xl bg-[#2b2723] px-5 text-sm font-black text-white">상담 시작 →</Link>
                  {!teacherMode ? <button type="button" disabled={deletingKey === `reservation:${reservation.id}`} onClick={() => void deleteRecord("reservation", reservation.id, reservation.name)} className="min-h-12 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-extrabold text-red-700 disabled:opacity-50">{deletingKey === `reservation:${reservation.id}` ? "삭제 중…" : "예약 삭제"}</button> : null}
                </div>
              </div>
              {editingInfoId === reservation.id ? (
                <div className="mt-3 space-y-3">
                  <ReservationInfoEditor record={reservation} busy={updatingId === reservation.id} onSave={(fields) => void updateReservationInfo(reservation, fields)} onCancel={() => setEditingInfoId("")} />
                  <div className="rounded-xl border-[1.5px] border-[#e8a23d]/70 bg-white p-3">
                    <ReservationConfirmEditor record={reservation} busy={updatingId === reservation.id} options={crmOptions} onSave={(slots) => void updateReservationSlots(reservation, slots)} />
                  </div>
                </div>
              ) : null}
            </article>
          ))}
          {!loading && filtered.length === 0 && completedPendingReservations.length === 0 ? (
            <div className="rounded-[18px] bg-white p-10 text-center text-[#8a8378]">상담완료된 건이 없습니다.</div>
          ) : null}
          {filtered.map((record) => (
            <article key={record.id} className="rounded-[18px] bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.05)] sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <button type="button" onClick={() => setSelected(record)} className="min-h-12 flex-1 text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-extrabold">{record.name}</h2>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${record.card_type === "입시" ? "bg-[#dcecf9] text-[#2f6d9f]" : "bg-[#eee9e0] text-[#5a5349]"}`}>{record.card_type}</span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${record.submission_source === "link" ? "bg-violet-100 text-violet-800" : "bg-sky-100 text-sky-800"}`}>{record.submission_source === "link" ? "링크 접수" : "현장"}</span>
                    <span className="rounded-full bg-[#f3efe7] px-2.5 py-1 text-xs font-semibold text-[#9a9389]">{record.branch_name || DEFAULT_BRANCH}</span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${record.status === "등록" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{record.status === "등록" ? "등록함" : "상담만 함"}</span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${consentByConsultation.has(record.id) ? "bg-emerald-100 text-emerald-800" : record.status === "등록" ? "bg-red-100 text-red-800" : latestRequestByConsultation.get(record.id) && !latestRequestByConsultation.get(record.id)?.revoked_at && new Date(latestRequestByConsultation.get(record.id)!.expires_at).getTime() > renderedAt ? "bg-violet-100 text-violet-800" : "bg-[#eee9e0] text-[#6b6459]"}`}>{consentByConsultation.has(record.id) ? "서명 완료" : record.status === "등록" ? "서명 필요" : latestRequestByConsultation.get(record.id) && !latestRequestByConsultation.get(record.id)?.revoked_at && new Date(latestRequestByConsultation.get(record.id)!.expires_at).getTime() > renderedAt ? "서명 대기 중" : "서명 미요청"}</span>
                  </div>
                  <p className="mt-1.5 text-sm text-[#6b6459]">{record.student_phone || record.parent_phone || "연락처 없음"} · {subjectsLabel(record.subjects) || "과목 미입력"}</p>
                  {record.ai_summary ? <p className="mt-1 text-sm font-bold text-violet-900">✨ {record.ai_summary.split("\n")[0].replace(/^[-•·\s]*/, "")}</p> : null}
                  <p className="mt-1 text-xs text-[#9a9389]">{formatCreatedAt(record.created_at)}</p>
                </button>
                <div className="flex flex-wrap gap-2">
                  {record.subjects.includes("보컬") ? (
                    <button type="button" disabled={diagnosisBusyId === record.id} onClick={() => void openDiagnosis(record)} className="min-h-12 rounded-xl bg-violet-100 px-4 text-sm font-extrabold text-violet-900 disabled:opacity-50">
                      {diagnosisBusyId === record.id ? "여는 중…" : diagnosisByConsultation.has(record.id) ? "진단서 보기" : "진단서 작성"}
                    </button>
                  ) : null}
                  {consentByConsultation.has(record.id) ? (
                    <button type="button" onClick={() => setConsentViewer({ consentId: consentByConsultation.get(record.id)!.id, consultation: record })} className="min-h-12 rounded-xl bg-emerald-100 px-4 text-sm font-extrabold text-emerald-900">동의서 보기</button>
                  ) : null}
                  <button type="button" onClick={() => setSelected(record)} className="min-h-12 rounded-xl bg-[#eee9e0] px-4 text-sm font-bold text-[#4a453d]">상세 보기</button>
                  {!teacherMode ? <select aria-label="담당 강사 토스" value={record.assigned_teacher || ""} disabled={updatingId === record.id} onChange={(event) => void assignConsultationTeacher(record, event.target.value)} className="min-h-12 rounded-xl border border-[#e4ded4] bg-white px-3 text-sm font-extrabold text-[#4a453d]">
                    <option value="">강사 토스 안 함</option>
                    {(crmOptions?.teachers || []).map((name) => <option key={name} value={name}>{name}에게 토스</option>)}
                    {record.assigned_teacher && !(crmOptions?.teachers || []).includes(record.assigned_teacher) && <option value={record.assigned_teacher}>{record.assigned_teacher}에게 토스</option>}
                  </select> : null}
                  {!teacherMode ? <button type="button" disabled={updatingId === record.id} onClick={() => void updateStatus(record, record.status === "상담" || !consentByConsultation.has(record.id) ? "등록" : "상담")} className={`min-h-12 rounded-xl px-4 text-sm font-extrabold disabled:opacity-50 ${record.status === "상담" || !consentByConsultation.has(record.id) ? "bg-[#e8a23d] text-[#2b2723]" : "bg-[#2b2723] text-white"}`}>{record.status === "상담" ? "등록으로 변경" : consentByConsultation.has(record.id) ? "상담으로 변경" : "동의서 받기"}</button> : null}
                  <button type="button" disabled={deletingKey === `consultation:${record.id}`} onClick={() => void deleteRecord("consultation", record.id, record.name)} className="min-h-12 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-extrabold text-red-700 disabled:opacity-50">{deletingKey === `consultation:${record.id}` ? "삭제 중…" : "삭제"}</button>
                </div>
              </div>
            </article>
          ))}
        </section> : view === "reservations" || view === "inprogress" ? (
          <section className="mt-4 space-y-3" aria-label={view === "reservations" ? "상담 예약 목록" : "상담중 목록"}>
            {view === "reservations" ? <p className="rounded-xl bg-sky-50 p-3 text-sm font-semibold text-sky-900">체험수업 날짜·시간과 강사를 확정해 저장하면 자동으로 [상담중]으로 넘어갑니다.</p> : <p className="rounded-xl bg-sky-50 p-3 text-sm font-semibold text-sky-900">체험수업이 끝나면(수업 시간 30분 경과) 자동으로 [상담완료]로 넘어갑니다.</p>}
            {!reservationsLoading && (view === "reservations" ? stagedReservations["예약"] : stagedReservations["상담중"]).length === 0 ? <div className="rounded-[18px] bg-white p-10 text-center text-[#8a8378]">{view === "reservations" ? "새로 들어온 상담 예약이 없습니다." : "체험수업이 확정된 대기 건이 없습니다."}</div> : null}
            {(view === "reservations" ? stagedReservations["예약"] : stagedReservations["상담중"]).map((reservation) => {
              const linked = consultationByReservation.get(reservation.id);
              const todayConfirmed = reservation.confirmed_at && seoulDay(new Date(reservation.confirmed_at)) === seoulDay(new Date());
              return <article key={reservation.id} className={`rounded-[18px] p-4 shadow-[0_2px_10px_rgba(0,0,0,0.05)] sm:p-5 ${todayConfirmed ? "border-2 border-[#e8a23d] bg-amber-50" : "bg-white"}`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-[230px] flex-1">
                    <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-black">{reservation.name}</h2>{todayConfirmed ? <span className="rounded-full bg-[#e8a23d] px-2.5 py-1 text-xs font-black text-[#2b2723]">오늘 상담</span> : null}{monthOfIso(reservation.created_at) !== monthKey ? <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-black text-violet-800">지난달 접수 이월</span> : null}<span className={`rounded-full px-2.5 py-1 text-xs font-bold ${reservation.status === "상담완료" ? "bg-emerald-100 text-emerald-800" : reservation.status === "확정" ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}`}>{reservation.status}</span><span className="rounded-full bg-[#eee9e0] px-2.5 py-1 text-xs font-bold text-[#5a5349]">{reservation.source === "link" ? "링크" : reservation.source === "tablet" ? "현장" : "직접"}</span><span className="rounded-full bg-[#f3efe7] px-2.5 py-1 text-xs font-semibold text-[#9a9389]">{reservation.branch_name || DEFAULT_BRANCH}</span></div>
                    <p className="mt-2 text-sm font-semibold text-[#4a453d]">{[reservation.phone, reservation.gender, reservation.birth_date].filter(Boolean).join(" · ")}</p>
                    <p className="mt-1 text-sm text-[#6b6459]">{[reservation.lesson_type, subjectsLabel(reservation.subjects)].filter(Boolean).join(" · ")}</p>
                    <div className="mt-3 rounded-xl bg-white/80 p-3 text-sm leading-6 text-[#5f584e]">{reservation.schedule_preferences.map((item) => item.days?.length || item.day || item.timeSlot || item.timeText ? <p key={item.rank}><strong>{item.rank}순위</strong> · {reservationScheduleLabel(item)}</p> : null)}{reservation.schedule_note ? <p className="mt-2 border-t border-[#ded8cf] pt-2"><strong>참고</strong> · {reservation.schedule_note}</p> : null}</div>
                    {reservation.learning_goal ? <div className="mt-2 rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm leading-6 text-[#4a453d]"><p className="text-xs font-black text-violet-900">🎯 배우고 싶은 것</p><p className="mt-0.5 whitespace-pre-wrap font-semibold">{reservation.learning_goal}</p></div> : null}
                    {(reservation.trial_slots?.length || reservation.confirmed_at) ? (
                      <div className="mt-3 rounded-xl border-[1.5px] border-[#e8a23d]/70 bg-amber-50 p-3 text-sm leading-7">
                        <p className="font-black text-[#b76e08]">🎯 체험수업 배정</p>
                        {(reservation.trial_slots?.length
                          ? reservation.trial_slots
                          : [{ subject: reservation.subjects[0] || "체험", at: reservation.confirmed_at, teacher: reservation.trial_teacher || "", room: reservation.trial_room || "" }]
                        ).map((slot) => (
                          <p key={slot.subject} className="font-bold text-[#4a453d]">
                            {[slot.subject, formatTrialDateTime(slot.at), slot.teacher && `${slot.teacher} 강사`, slot.room].filter(Boolean).join(" · ") || "일시 미정"}
                          </p>
                        ))}
                      </div>
                    ) : null}
                    <p className="mt-2 text-xs text-[#9a9389]">접수 {formatCreatedAt(reservation.created_at)}</p>
                  </div>
                  <div className="w-full max-w-sm space-y-3 sm:w-[310px]">
                    {!teacherMode ? <button type="button" onClick={() => setEditingInfoId(editingInfoId === reservation.id ? "" : reservation.id)} className="min-h-12 w-full rounded-xl border border-[#e8a23d] bg-white px-4 text-sm font-extrabold text-[#b76e08]">{editingInfoId === reservation.id ? "정보 수정 닫기" : "이름·전화·과목 수정"}</button> : null}
                    {editingInfoId === reservation.id ? <ReservationInfoEditor record={reservation} busy={updatingId === reservation.id} onSave={(fields) => void updateReservationInfo(reservation, fields)} onCancel={() => setEditingInfoId("")} /> : null}
                    <ReservationConfirmEditor key={`${reservation.confirmed_at ?? "empty"}-${JSON.stringify(reservation.trial_slots ?? [])}-${reservation.trial_teacher ?? ""}-${reservation.trial_room ?? ""}`} record={reservation} busy={updatingId === reservation.id} options={crmOptions} onSave={(slots) => void updateReservationSlots(reservation, slots)} onDirtyChange={(dirty) => setUnsavedTrialIds((current) => (dirty ? (current.includes(reservation.id) ? current : [...current, reservation.id]) : (current.includes(reservation.id) ? current.filter((id) => id !== reservation.id) : current)))} />
                    {linked ? <button type="button" onClick={() => { setView("consultations"); setSelected(linked); }} className="min-h-12 w-full rounded-xl bg-emerald-100 px-4 text-sm font-black text-emerald-900">완료된 상담 보기</button>
                      : unsavedTrialIds.includes(reservation.id)
                        ? <button type="button" disabled className="min-h-12 w-full rounded-xl bg-[#eee9e0] px-4 text-sm font-black text-[#9a9389]">체험수업 배정을 먼저 저장해 주세요</button>
                        : <Link href={`/consult?reservation_id=${reservation.id}`} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#2b2723] px-4 text-sm font-black text-white">{reservationStageOf(reservation, renderedAt) === "예약" ? "체험수업 없이 상담 시작" : "체험수업 및 상담 시작"}</Link>}
                    {!teacherMode ? <button type="button" disabled={deletingKey === `reservation:${reservation.id}`} onClick={() => void deleteRecord("reservation", reservation.id, reservation.name)} className="min-h-12 w-full rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-extrabold text-red-700 disabled:opacity-50">{deletingKey === `reservation:${reservation.id}` ? "삭제 중…" : "예약 삭제"}</button> : null}
                  </div>
                </div>
              </article>;
            })}
          </section>
        ) : (
          <section className="mt-4 space-y-3" aria-label="보컬 진단서 목록">
            {!diagnosesLoading && filteredDiagnoses.length === 0 ? (
              <div className="rounded-[18px] bg-white p-10 text-center text-[#8a8378]">
                <p>작성된 보컬 진단서가 없습니다.</p>
                <button type="button" onClick={() => setDiagnosisEditor({ diagnosis: null, consultation: null })} className="mt-4 min-h-12 rounded-xl bg-violet-100 px-5 text-sm font-extrabold text-violet-900">새 진단서 작성</button>
              </div>
            ) : null}
            {filteredDiagnoses.map((diagnosis) => {
              const consultation = diagnosis.consultation_id ? records.find((record) => record.id === diagnosis.consultation_id) ?? null : null;
              return (
                <article key={diagnosis.id} className="rounded-[18px] bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.05)] sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button type="button" onClick={() => setDiagnosisEditor({ diagnosis, consultation })} className="min-h-12 flex-1 text-left">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-extrabold">{diagnosis.student_name}</h2>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${diagnosis.consultation_id ? "bg-amber-100 text-amber-800" : "bg-[#eee9e0] text-[#5a5349]"}`}>{diagnosis.consultation_id ? "상담 연결" : "직접 작성"}</span>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-[#6b6459]">진성 {rangeLabel(diagnosis.chest_low_note, diagnosis.chest_high_note)} · 가성 {rangeLabel(diagnosis.falsetto_low_note, diagnosis.falsetto_high_note)}</p>
                      <p className="mt-1 text-xs text-[#9a9389]">작성 {formatCreatedAt(diagnosis.created_at)} · 수정 {formatCreatedAt(diagnosis.updated_at)}</p>
                    </button>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setDiagnosisEditor({ diagnosis, consultation })} className="min-h-12 rounded-xl bg-violet-100 px-4 text-sm font-extrabold text-violet-900">진단서 보기</button>
                      <button type="button" disabled={deletingKey === `diagnosis:${diagnosis.id}`} onClick={() => void deleteRecord("diagnosis", diagnosis.id, diagnosis.student_name)} className="min-h-12 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-extrabold text-red-700 disabled:opacity-50">{deletingKey === `diagnosis:${diagnosis.id}` ? "삭제 중…" : "삭제"}</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>

      {!teacherMode ? <CrmAssistPanel branch={branchFilter} /> : null}

      {selected ? <ConsultationDetail record={selected} reservation={selected.reservation_id ? reservationById.get(selected.reservation_id) : undefined} diagnosis={diagnosisByConsultation.get(selected.id)} consent={consentByConsultation.get(selected.id)} consentRequest={latestRequestByConsultation.get(selected.id)} diagnosisBusy={diagnosisBusyId === selected.id} busy={updatingId === selected.id || deletingKey === `consultation:${selected.id}`} onClose={() => setSelected(null)} onDiagnosis={() => { const consultation = selected; setSelected(null); void openDiagnosis(consultation); }} onConsent={() => { const consent = consentByConsultation.get(selected.id); if (consent) setConsentViewer({ consentId: consent.id, consultation: selected }); }} onSignatureLink={() => { setSignatureRecord(selected); setSelected(null); }} onRecordUpdate={(record) => { setRecords((current) => current.map((item) => item.id === record.id ? record : item)); setSelected(record); }} onStatus={(status) => void updateStatus(selected, status)} onDelete={() => void deleteRecord("consultation", selected.id, selected.name)} crmOptions={crmOptions} reservationBusy={Boolean(selected.reservation_id) && updatingId === selected.reservation_id} onReservationSlots={(slots) => { const linked = selected.reservation_id ? reservationById.get(selected.reservation_id) : undefined; if (linked) void updateReservationSlots(linked, slots); }} /> : null}
      {linkBlockedOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-labelledby="link-blocked-title" onMouseDown={(event) => { if (event.currentTarget === event.target) setLinkBlockedOpen(false); }}>
          <section className="w-full max-w-md break-keep rounded-[22px] bg-white p-6 shadow-2xl">
            <h2 id="link-blocked-title" className="text-xl font-extrabold">이 화면에서는 상담 링크를 만들 수 없습니다</h2>
            <p className="mt-3 text-sm leading-relaxed text-[#5f584e]">지금 화면은 지점을 손으로 고르는 화면입니다. 다른 지점이 골라진 채 링크를 보내면 고객 예약이 그 지점으로 들어가서, 고객이 엉뚱한 지점으로 가게 됩니다.</p>
            <p className="mt-3 rounded-[14px] border-2 border-[#e8a23d] bg-[#fdf6e9] p-3.5 text-sm font-bold leading-relaxed text-[#2b2723]">CRM에 로그인한 뒤 상담관리의 「상담 링크 보내기」를 눌러 주세요. 로그인한 지점의 링크만 나옵니다. CRM의 「상담 관리자 열기」로 이 화면을 다시 열어도 됩니다 (지점이 고정되어 열립니다).</p>
            <button type="button" onClick={() => setLinkBlockedOpen(false)} className="mt-5 min-h-12 w-full rounded-xl bg-[#2b2723] font-extrabold text-white">닫기</button>
          </section>
        </div>
      ) : null}
      {linkDialogOpen ? <ConsultationLinkDialog onClose={() => setLinkDialogOpen(false)} branchName={branchFilter} branchText={branchLabel(branchFilter).replace(/^\d+호점\s*/, "").trim() || branchFilter} /> : null}
      {rulesDocOpen ? <RulesDocumentDialog onClose={() => setRulesDocOpen(false)} branchName={branchFilter} /> : null}
      {diagnosisEditor ? <VocalDiagnosisEditor initialDiagnosis={diagnosisEditor.diagnosis} consultation={diagnosisEditor.consultation} onClose={() => setDiagnosisEditor(null)} onSaved={upsertDiagnosis} /> : null}
      {registrationChoice ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-[20px] bg-white p-6 shadow-xl">
            <h2 className="text-lg font-black">{registrationChoice.name} 학생 등록</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#6b6459]">등록 동의서와 전자서명을 지금 받을 수 있나요? 학생·학부모가 지금 없으면 등록만 먼저 하고 서명은 나중에 받을 수 있습니다. 서명 전까지 CRM 학생 카드에 「동의서 서명 필요」 표시가 붙습니다.</p>
            <div className="mt-5 flex flex-col gap-2">
              <button type="button" onClick={() => { const record = registrationChoice; setRegistrationChoice(null); setRegistrationRecord(record); }} className="min-h-14 w-full rounded-[14px] bg-[#2b2723] px-5 text-base font-extrabold text-white">지금 동의서·서명 받기</button>
              <button type="button" onClick={() => { const record = registrationChoice; setRegistrationChoice(null); void updateStatus(record, "등록", { skipConsent: true }); }} className="min-h-14 w-full rounded-[14px] bg-[#e8a23d] px-5 text-base font-extrabold text-[#2b2723]">등록만 먼저 하고 서명은 나중에</button>
              <button type="button" onClick={() => setRegistrationChoice(null)} className="min-h-12 w-full rounded-[14px] bg-[#f3efe7] px-5 text-sm font-bold text-[#6b6459]">취소</button>
            </div>
          </div>
        </div>
      ) : null}
      {registrationRecord ? <RegistrationConsentFlow consultation={registrationRecord} branchName={branchFilter} onClose={() => setRegistrationRecord(null)} onComplete={completeRegistration} /> : null}
      {consentViewer ? <ConsentDetailModal consentId={consentViewer.consentId} consultation={consentViewer.consultation} onClose={() => setConsentViewer(null)} /> : null}
      {signatureRecord ? <SignatureLinkDialog consultation={signatureRecord} onClose={() => setSignatureRecord(null)} onCreated={storeConsentRequest} /> : null}
    </main>
  );
}

function ConsultationDetail({
  record,
  reservation,
  diagnosis,
  consent,
  consentRequest,
  diagnosisBusy,
  busy,
  onClose,
  onDiagnosis,
  onConsent,
  onSignatureLink,
  onRecordUpdate,
  onStatus,
  onDelete,
  crmOptions,
  reservationBusy,
  onReservationSlots,
}: {
  record: ConsultationRecord;
  reservation?: ReservationRecord;
  crmOptions: CrmScheduleOptions | null;
  reservationBusy: boolean;
  onReservationSlots: (slots: EditableSlot[]) => void;
  diagnosis?: VocalDiagnosisRecord;
  consent?: ConsentRecord;
  consentRequest?: ConsentRequestRecord;
  diagnosisBusy: boolean;
  busy: boolean;
  onClose: () => void;
  onDiagnosis: () => void;
  onConsent: () => void;
  onSignatureLink: () => void;
  onRecordUpdate: (record: ConsultationRecord) => void;
  onStatus: (status: ConsultationStatus) => void;
  onDelete: () => void;
}) {
  const [memo, setMemo] = useState(record.admin_memo || "");
  const [memoBusy, setMemoBusy] = useState(false);
  const [memoMessage, setMemoMessage] = useState("");
  const [tidyBusy, setTidyBusy] = useState(false);
  const [tidyDraft, setTidyDraft] = useState("");
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryMessage, setSummaryMessage] = useState("");
  const [summary, setSummary] = useState(record.ai_summary || "");
  const [summarySaving, setSummarySaving] = useState(false);
  const [renderedAt] = useState(() => Date.now());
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

  async function saveMemo() {
    setMemoBusy(true); setMemoMessage("");
    try {
      const response = await fetch(`/api/admin/consultations/${record.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ admin_memo: memo }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "관리자 메모를 저장하지 못했습니다.");
      onRecordUpdate({ ...record, admin_memo: memo }); setMemoMessage("저장되었습니다");
    } catch (error) { setMemoMessage(error instanceof Error ? error.message : "관리자 메모를 저장하지 못했습니다."); }
    finally { setMemoBusy(false); }
  }

  // AI 정리: 메모를 항목별로 다듬은 초안을 받아 보여주기만 한다. 메모 칸에 넣는 것은 사람이 「이대로 바꾸기」를 눌러야 한다.
  async function tidyMemo() {
    if (!memo.trim() || tidyBusy) return;
    setTidyBusy(true); setMemoMessage(""); setTidyDraft("");
    try {
      const response = await fetch("/api/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: record.branch_name,
          task: "tidy_memo",
          memo,
          student: { name: record.name, subjects: record.subjects, cardType: record.card_type, purpose: record.purpose }
        })
      });
      const result = await response.json() as { ok?: boolean; text?: string; reason?: string; error?: string };
      if (!response.ok || !result.ok || !result.text) throw new Error(result.error || result.reason || "AI 정리를 받지 못했습니다.");
      setTidyDraft(result.text);
    } catch (error) { setMemoMessage(error instanceof Error ? error.message : "AI 정리를 받지 못했습니다."); }
    finally { setTidyBusy(false); }
  }

  // AI 한눈에 보기: 제출 때 자동으로 붙지만, 안 붙었거나 다시 만들고 싶으면 여기서 만든다.
  async function regenerateSummary() {
    if (summaryBusy) return;
    setSummaryBusy(true); setSummaryMessage("");
    try {
      const response = await fetch(`/api/admin/consultations/${record.id}/summary`, { method: "POST" });
      const result = await response.json() as { ok?: boolean; ai_summary?: string; error?: string };
      if (!response.ok || !result.ai_summary) throw new Error(result.error || "AI 요약을 받지 못했습니다.");
      setSummary(result.ai_summary);
      onRecordUpdate({ ...record, ai_summary: result.ai_summary });
      setSummaryMessage("AI 가 만든 정리를 저장했습니다. 고치고 싶으면 글을 바꾼 뒤 「정리 저장」");
    } catch (error) { setSummaryMessage(error instanceof Error ? error.message : "AI 요약을 받지 못했습니다."); }
    finally { setSummaryBusy(false); }
  }

  // 실장이 손으로 고친 정리를 저장한다
  async function saveSummary() {
    setSummarySaving(true); setSummaryMessage("");
    try {
      const response = await fetch(`/api/admin/consultations/${record.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ai_summary: summary }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "정리를 저장하지 못했습니다.");
      onRecordUpdate({ ...record, ai_summary: summary }); setSummaryMessage("저장되었습니다");
    } catch (error) { setSummaryMessage(error instanceof Error ? error.message : "정리를 저장하지 못했습니다."); }
    finally { setSummarySaving(false); }
  }

  const lesson = safeLesson(record.lesson_experience);
  const schedule = safeSchedule(record.schedule_preferences)
    .filter((item) => item.days?.length || item.timeSlot)
    .map((item) => `${item.rank}순위: ${(item.days || []).join(",")}요일 / ${item.timeSlot || "?"}`)
    .join("\n");

  const rows: [string, string][] = [
    ["작성 일시", formatCreatedAt(record.created_at)],
    ["카드 종류", record.card_type],
    ["접수 방식", record.submission_source === "link" ? "링크(원격)" : "현장 태블릿"],
    ["이름", record.name],
    ["생년월일", record.birth_date || ""],
    ["성별", record.gender],
    ["학생 연락처", record.student_phone],
    ["학부모 연락처", record.parent_phone],
    ["관심 과목", subjectsLabel(record.subjects)],
    ["보컬 고민", record.vocal_difficulties.join(", ")],
    ["악기 고민", record.instrument_difficulties.join(", ")],
    ["악기 소지", record.has_instrument],
    ["레슨 목적", record.purpose],
  ];
  if (record.card_type === "입시") {
    rows.push(
      ["학교", [record.school, record.school_status].filter(Boolean).join(" · ")],
      ["거주 지역", record.region],
      ["입시 유형", [record.ipsi_type, record.ipsi_period].filter(Boolean).join(" / ")],
      ["목표 학교", record.target_school],
      ["상담 내용", record.consult_content],
    );
  }
  rows.push([
    "레슨 경험",
    lesson.hasExperience === true ? `있음 — ${lesson.subjects || "?"} / ${lesson.period || "?"}` : lesson.hasExperience === false ? "없음" : "",
  ]);
  if (record.card_type === "일반") {
    rows.push(["관심 곡·장르", record.genre_song], ["궁금한 점", record.question]);
  }
  rows.push(
    ["유입 경로", record.referral_source === "지인추천" ? `지인추천 (${record.referral_name || "?"})` : record.referral_source],
    ["가능 스케줄", schedule],
    ["시작 가능", record.start_available],
    ["기타 참고", record.etc_memo],
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-labelledby="detail-title" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <section className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-[22px] bg-white shadow-2xl sm:rounded-[22px]">
        <header className="sticky top-0 flex items-center justify-between gap-4 border-b border-[#eee9e0] bg-white px-5 py-4 sm:px-6">
          <div><h2 id="detail-title" className="text-xl font-extrabold">{record.name} 상담 카드</h2><p className="mt-0.5 text-xs text-[#8a8378]">{record.card_type} · {formatCreatedAt(record.created_at)}</p></div>
          <button type="button" onClick={onClose} aria-label="상세 보기 닫기" className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#eee9e0] text-xl font-bold">×</button>
        </header>
        <div className="p-5 sm:p-6">
          <section className="mb-5 rounded-[16px] border border-[#ded8cf] bg-[#f7f4ee] p-4"><h3 className="font-black">학생 흐름 연결</h3><div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs font-extrabold"><div className={`rounded-xl p-3 ${reservation ? "bg-sky-100 text-sky-900" : "bg-white text-[#8a8378]"}`}>예약<br />{reservation ? reservation.status : "없음(바로 방문)"}</div><div className={`rounded-xl p-3 ${diagnosis ? "bg-violet-100 text-violet-900" : "bg-white text-[#8a8378]"}`}>보컬 진단서<br />{record.subjects.includes("보컬") ? diagnosis ? "작성됨" : "미작성" : "해당 없음"}</div><div className={`rounded-xl p-3 ${consent ? "bg-emerald-100 text-emerald-900" : consentRequest && !consentRequest.revoked_at && new Date(consentRequest.expires_at).getTime() > renderedAt ? "bg-amber-100 text-amber-900" : "bg-white text-[#8a8378]"}`}>등록 동의서<br />{consent ? "완료" : consentRequest && !consentRequest.revoked_at && new Date(consentRequest.expires_at).getTime() > renderedAt ? "서명 대기 중" : "미요청"}</div></div>{reservation ? <div className="mt-3 text-sm leading-6 text-[#5f584e]"><p><strong>예약 접수:</strong> {formatCreatedAt(reservation.created_at)} · {reservation.lesson_type} · {reservation.source === "link" ? "링크" : "현장"}</p><p><strong>확정 일시:</strong> {reservation.confirmed_at ? formatCreatedAt(reservation.confirmed_at) : "미정"}</p><p><strong>예약 희망 시간:</strong> {reservation.schedule_preferences.filter((item) => item.days?.length || item.day || item.timeSlot || item.timeText).map((item) => `${item.rank}순위 ${reservationScheduleLabel(item)}`).join(" / ")}</p>{reservation.learning_goal ? <p className="whitespace-pre-wrap"><strong>배우고 싶은 것(예약 때):</strong> {reservation.learning_goal}</p> : null}{reservation.schedule_note ? <p><strong>예약 참고사항:</strong> {reservation.schedule_note}</p> : null}</div> : null}</section>
          {/* 체험수업 배정: 상담 기록에서도 바로 고친다. 상담이 끝난 뒤 체험 날짜가 바뀌는 일이 잦다. */}
          <section className="mb-5 rounded-[16px] border-[1.5px] border-[#e8a23d]/70 bg-amber-50 p-4">
            <h3 className="font-black text-[#b76e08]">🎯 체험수업 배정</h3>
            {reservation ? (
              <>
                <div className="mt-2 text-sm leading-7 text-[#4a453d]">
                  {(() => {
                    const shown = (reservation.trial_slots?.length
                      ? reservation.trial_slots.filter((slot) => slot.at)
                      : reservation.confirmed_at ? [{ subject: reservation.subjects[0] || "체험", at: reservation.confirmed_at, teacher: reservation.trial_teacher || "", room: reservation.trial_room || "" }] : []);
                    return shown.length > 0
                      ? shown.map((slot) => <p key={slot.subject} className="font-bold">{[slot.subject, formatTrialDateTime(slot.at), slot.teacher && `${slot.teacher} 강사`, slot.room].filter(Boolean).join(" · ")}</p>)
                      : <p className="font-bold text-[#8a8378]">아직 배정된 체험수업이 없습니다.</p>;
                  })()}
                </div>
                <p className="mt-1 text-xs font-semibold text-[#9a9389]">상담이 끝난 뒤에도 여기서 날짜·시간·강사·연습실을 바꿀 수 있습니다. 저장하면 CRM 상담관리 카드에도 반영됩니다.</p>
                <div className="mt-3">
                  <ReservationConfirmEditor
                    key={`${reservation.confirmed_at ?? "empty"}-${JSON.stringify(reservation.trial_slots ?? [])}-${reservation.trial_teacher ?? ""}-${reservation.trial_room ?? ""}`}
                    record={reservation}
                    busy={reservationBusy}
                    options={crmOptions}
                    onSave={onReservationSlots}
                  />
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm leading-6 text-[#6b6459]">연결된 예약이 없어 체험수업을 잡을 수 없습니다. 예약 화면에서 이 학생의 예약을 만들면 여기서 배정할 수 있습니다.</p>
            )}
          </section>
          {record.subjects.includes("보컬") ? (
            <button type="button" disabled={diagnosisBusy} onClick={onDiagnosis} className="mb-4 min-h-14 w-full rounded-[14px] bg-violet-100 px-5 text-base font-extrabold text-violet-900 disabled:opacity-50">
              {diagnosisBusy ? "진단서 여는 중…" : diagnosis ? "보컬 진단서 보기·수정" : "보컬 진단서 작성"}
            </button>
          ) : null}
          {consent ? (
            <button type="button" onClick={onConsent} className="mb-4 min-h-14 w-full rounded-[14px] bg-emerald-100 px-5 text-base font-extrabold text-emerald-900">등록 동의서 보기 · 인쇄</button>
          ) : null}
          {!consent ? <button type="button" onClick={onSignatureLink} className="mb-4 min-h-14 w-full rounded-[14px] bg-sky-100 px-5 text-base font-extrabold text-sky-900">{consentRequest && !consentRequest.revoked_at && new Date(consentRequest.expires_at).getTime() > renderedAt ? "서명 링크 재발급 · QR" : "서명 링크 만들기 · QR"}</button> : null}
          <div className="mb-6 flex gap-2 rounded-[14px] bg-[#f7f4ee] p-2">
            <button type="button" disabled={busy} onClick={() => onStatus("상담")} className={`min-h-12 flex-1 rounded-xl text-sm font-extrabold ${record.status === "상담" ? "bg-white text-amber-800 shadow-sm" : "text-[#6b6459]"}`}>상담만 함</button>
            <button type="button" disabled={busy} onClick={() => onStatus("등록")} className={`min-h-12 flex-1 rounded-xl text-sm font-extrabold ${record.status === "등록" ? "bg-[#2b2723] text-white shadow-sm" : "text-[#6b6459]"}`}>{record.status === "등록" && !consent ? "동의서 받기" : "등록함"}</button>
          </div>
          <h3 className="mb-3 font-black">학생 개인정보</h3>
          <dl className="grid grid-cols-[105px_1fr] gap-x-4 gap-y-3 text-[0.95rem] sm:grid-cols-[128px_1fr]">
            {rows.map(([label, value]) => value ? <div key={label} className="contents"><dt className="font-bold text-[#6b6459]">{label}</dt><dd className="whitespace-pre-line break-words leading-relaxed">{value}</dd></div> : null)}
          </dl>
          {/* 학생 정보 정리: 학생이 적어 낸 것들을 AI 가 요약해 채우고, 실장이 고쳐서 저장한다. 관리자 메모 바로 위. */}
          <section className="mt-6 rounded-[16px] border-[1.5px] border-violet-300 bg-violet-50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-violet-200 px-1.5 py-0.5 text-[10px] font-black text-[#2b2723]">AI</span>
              <label htmlFor="detail-summary" className="font-black text-violet-900">학생 정보 정리</label>
              <button type="button" disabled={summaryBusy} onClick={() => void regenerateSummary()} className="ml-auto min-h-10 rounded-lg border border-violet-300 bg-white px-3 text-xs font-black text-violet-900 disabled:opacity-50">
                {summaryBusy ? "만드는 중…" : summary ? "AI로 다시 만들기" : "AI로 만들기"}
              </button>
            </div>
            <textarea id="detail-summary" value={summary} onChange={(event) => setSummary(event.target.value)} className="mt-2 min-h-[150px] w-full resize-y rounded-xl border border-violet-200 bg-white p-3 text-[#2b2723] focus:outline-none" placeholder="제출 직후 AI 가 자동으로 채웁니다. 비어 있으면 「AI로 만들기」를 누르거나 직접 적어주세요." />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" disabled={summarySaving || summary === (record.ai_summary || "")} onClick={() => void saveSummary()} className="min-h-12 rounded-xl bg-violet-200 px-5 font-black text-[#2b2723] disabled:opacity-50">{summarySaving ? "저장 중…" : "정리 저장"}</button>
              {summaryMessage ? <p className="text-sm font-bold text-violet-900">{summaryMessage}</p> : null}
            </div>
          </section>
          <section className="mt-6 rounded-[16px] bg-[#2b2723] p-4 text-white"><label htmlFor="detail-admin-memo" className="font-black">상담 시작시 관리자 메모</label><textarea id="detail-admin-memo" value={memo} onChange={(event) => setMemo(event.target.value)} className="mt-2 min-h-[150px] w-full resize-y rounded-xl bg-white p-3 text-[#2b2723] focus:outline-none" placeholder="상담 중 기록한 관리자 메모" />{tidyDraft ? (
            <div className="mt-3 rounded-xl border border-violet-300/60 bg-[#3a3430] p-3">
              <p className="text-xs font-black text-violet-200">AI 가 정리한 초안 — 확인하고 마음에 들면 아래 「이대로 바꾸기」를 누른 뒤 「메모 저장」</p>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-6 text-white">{tidyDraft}</pre>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => { setMemo(tidyDraft); setTidyDraft(""); setMemoMessage("메모 칸에 넣었습니다. 「메모 저장」을 눌러야 저장됩니다."); }} className="min-h-10 rounded-lg bg-violet-200 px-4 text-sm font-black text-[#2b2723]">이대로 바꾸기</button>
                <button type="button" onClick={() => setTidyDraft("")} className="min-h-10 rounded-lg border border-white/30 px-4 text-sm font-bold text-white/80">버리기</button>
              </div>
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={memoBusy || memo === (record.admin_memo || "")} onClick={() => void saveMemo()} className="min-h-12 rounded-xl bg-[#e8a23d] px-5 font-black text-[#2b2723] disabled:opacity-50">{memoBusy ? "저장 중…" : "메모 저장"}</button><button type="button" disabled={tidyBusy || !memo.trim()} onClick={() => void tidyMemo()} className="min-h-12 rounded-xl border border-violet-300/70 bg-violet-200/10 px-4 font-black text-violet-100 disabled:opacity-50"><span className="mr-1.5 rounded-md bg-violet-200 px-1.5 py-0.5 text-[10px] font-black text-[#2b2723]">AI</span>{tidyBusy ? "정리 중…" : "AI로 정리"}</button>{memoMessage ? <p className="text-sm font-bold text-[#f4cf91]">{memoMessage}</p> : null}</div></section>
          <button type="button" disabled={busy} onClick={onDelete} className="mt-5 min-h-12 w-full rounded-xl border border-red-200 bg-red-50 px-5 text-sm font-extrabold text-red-700 disabled:opacity-50">{busy ? "처리 중…" : "이 상담 기록 삭제"}</button>
        </div>
      </section>
    </div>
  );
}
