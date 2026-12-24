// 녹화 → fixture 정리: 홈·임시 경로, 이메일, 사용자 이름 치환 (S12)
import { homedir } from "node:os";

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const home = homedir();
const user = home.split("/").at(-1) ?? "user";

const RULES: readonly (readonly [RegExp, string])[] = [
  [/\/private\/var\/folders\/[^"\s/]+\/[^"\s/]+\/T\/([a-z0-9]+)-[A-Za-z0-9]+/g, "/tmp/$1-fixture"],
  [/\/var\/folders\/[^"\s/]+\/[^"\s/]+\/T\/([a-z0-9]+)-[A-Za-z0-9]+/g, "/tmp/$1-fixture"],
  [/\/private\/tmp\/claude-\d+\/[^"\s]*/g, "/tmp/claude-output"],
  [new RegExp(escape(home), "g"), "/Users/<user>"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>"],
  [new RegExp(`\\b${escape(user)}\\b`, "g"), "<user>"],
];

export const sanitize = (text: string): string => RULES.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
