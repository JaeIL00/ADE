import { useMemo } from "react";
import { create } from "zustand";
import { EMPTY_LEDGER, type Ledger, parseLedger } from "#shared/domain/task-ledger.mts";

// 병합 원장 저장 키: 저장소 루트 (작업 공간 워크트리가 달라도 같은 저장소면 같은 원장)
// Q-7: 앱 데이터. shortcut: 앱 로컬 저장소(작업 기록과 같은 곳) — 창 간 실시간 공유가 필요해지면 main 저장 + 이벤트로
export const ledgerKeyOf = (repo: string): string => `ade.ledger:${repo}`;

const load = (key: string): Ledger => {
  try {
    return parseLedger(JSON.parse(window.localStorage.getItem(key) ?? "null"));
  } catch {
    return EMPTY_LEDGER;
  }
};

const save = (key: string, ledger: Ledger): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(ledger));
  } catch {
    // 저장할 수 없으면 이번 실행 동안만
  }
};

type LedgerStore = {
  readonly ledgers: Readonly<Record<string, Ledger>>;
  // 같은 값을 돌려주면 그대로
  readonly update: (key: string, change: (ledger: Ledger) => Ledger) => void;
};

export const useLedgers = create<LedgerStore>()((set, get) => ({
  ledgers: {},
  update: (key, change) => {
    const current = get().ledgers[key] ?? load(key);
    const next = change(current);
    next !== current && save(key, next);
    next !== current && set((state) => ({ ledgers: { ...state.ledgers, [key]: next } }));
  },
}));

export const readLedger = (key: string): Ledger => useLedgers.getState().ledgers[key] ?? load(key);

// 화면에서 구독 (스토어에 없으면 저장소에서 한 번 읽음)
export const useLedger = (key: string): Ledger => {
  const known = useLedgers((state) => state.ledgers[key]);
  const loaded = useMemo(() => (known === undefined ? load(key) : null), [key, known]);
  return known ?? loaded ?? EMPTY_LEDGER;
};
