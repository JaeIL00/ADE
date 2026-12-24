// 경계(IPC·Git·파일)에서 예외 대신 쓰는 결과 타입
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export const ok = <T,>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E,>(error: E): Result<never, E> => ({ ok: false, error });

// 판별 유니온 완전성 검사
export const assertNever = (value: never): never => {
  throw new Error(`처리하지 않은 경우: ${JSON.stringify(value)}`);
};
