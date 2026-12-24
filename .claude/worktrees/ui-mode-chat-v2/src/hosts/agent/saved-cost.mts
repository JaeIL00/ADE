import { readFile } from "node:fs/promises";

// CLI가 닫힐 때 기록에 남기는 누적 비용 줄 (본문에 적힌 같은 글자는 따옴표가 이스케이프되어 걸리지 않음)
const MARK = '{"type":"cost-state"';

/**
 * 대화 기록(JSONL)에 마지막으로 저장된 누적 비용: 이어 연 CLI의 total_cost_usd가 여기서 시작함
 * @returns 없거나 읽을 수 없으면 0
 */
export const savedCostIn = (transcript: string): number => {
  const line = transcript.slice(Math.max(transcript.lastIndexOf(MARK), 0)).split("\n", 1)[0] ?? "";
  try {
    const total = line.startsWith(MARK) ? (JSON.parse(line) as { readonly totalCostUSD?: unknown }).totalCostUSD : 0;
    return typeof total === "number" ? total : 0;
  } catch {
    return 0;
  }
};

// 기록 파일이 없으면 0
export const readSavedCost = (path: string): Promise<number> => readFile(path, "utf8").then(savedCostIn, () => 0);
