// 도메인 ID 브랜드 타입: ID 혼용을 컴파일 단계에서 차단
export type Brand<T, B extends string> = T & { readonly __brand: B };

export type SessionId = Brand<string, "SessionId">;
export type TurnId = Brand<string, "TurnId">;
export type BlockId = Brand<string, "BlockId">;
export type ToolUseId = Brand<string, "ToolUseId">;
export type RequestId = Brand<string, "RequestId">;
export type ProjectPath = Brand<string, "ProjectPath">;
