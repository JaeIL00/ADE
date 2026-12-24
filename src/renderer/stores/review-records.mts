import { useMemo } from "react";
import { create } from "zustand";
import { type ReviewRecord, parseReviewRecord } from "#shared/domain/review-record.mts";

// 저장 키: 작업 공간 폴더 + PR 번호 (리뷰 대화와 Git 패널이 함께 아는 값)
export const reviewRecordKeyOf = (root: string, prNumber: number): string => `ade.reviewRecord:${root}#${prNumber}`;

const load = (key: string): ReviewRecord | null => {
  try {
    return parseReviewRecord(JSON.parse(window.localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
};

const save = (key: string, record: ReviewRecord): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(record));
  } catch {
    // 저장할 수 없으면 이번 실행 동안만 (스토어에 들고 있음)
  }
};

type ReviewRecordsStore = {
  // 읽었거나 바꾼 기록 (없는 기록은 null로 기억해 저장소를 다시 읽지 않음)
  readonly records: Readonly<Record<string, ReviewRecord | null>>;
  // change가 null을 돌려주면 그대로 (기록이 없을 때 바꿀 게 없는 경우)
  readonly update: (key: string, change: (record: ReviewRecord | null) => ReviewRecord | null) => void;
};

/**
 * PR별 리뷰 기록 (CR-04): 앱 로컬 저장소에 남고, 리뷰 대화·Git 패널이 함께 봄
 */
export const useReviewRecords = create<ReviewRecordsStore>()((set) => ({
  records: {},
  update: (key, change) => {
    const current = readReviewRecord(key);
    const next = change(current);
    // 바뀐 게 없으면 다시 그리지 않음
    const changed = next !== null && next !== current;
    changed && save(key, next);
    changed && set((state) => ({ records: { ...state.records, [key]: next } }));
  },
}));

// 기록 읽기 (처음이면 저장소에서)
export const readReviewRecord = (key: string): ReviewRecord | null => {
  const { records } = useReviewRecords.getState();
  const known = records[key];
  return known === undefined ? load(key) : known;
};

// 화면에서 구독 (키가 없으면 null)
export const useReviewRecord = (key: string | null): ReviewRecord | null => {
  const known = useReviewRecords((state) => (key === null ? null : state.records[key]));
  // 스토어에 없는 키는 저장소에서 한 번 읽음 (선택자에서 읽으면 매번 새 값이라 다시 그리기가 멈추지 않음)
  const loaded = useMemo(() => (key === null || known !== undefined ? null : load(key)), [key, known]);
  return known === undefined ? loaded : known;
};
