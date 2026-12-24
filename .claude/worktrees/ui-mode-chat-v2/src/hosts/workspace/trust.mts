import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { TRUST_FILES, type TrustReport } from "#shared/domain/trust.mts";

// 시트에 펼쳐 보이는 원문 최대 길이
const SOURCE_PREVIEW_CHARS = 20_000;

type LoadedFile = { readonly file: string; readonly text: string; readonly json: unknown; readonly ok: boolean };

// JSON 파싱 (실패는 값으로)
const parseJson = (text: string): { readonly ok: boolean; readonly json: unknown } => {
  const holder = { ok: true, json: undefined as unknown };
  // JSON.parse는 예외로만 실패를 알림
  try {
    holder.json = JSON.parse(text);
  } catch {
    holder.ok = false;
  }
  return holder;
};

const loadFile = async (root: string, file: string): Promise<LoadedFile | null> => {
  const text = await readFile(join(root, file), "utf8").catch(() => null);
  return text === null ? null : { file, text, ...parseJson(text) };
};

const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asArray = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const strings = (value: unknown): string[] => asArray(value).filter((item): item is string => typeof item === "string");

// settings.json의 hooks: { 이벤트: [{ matcher?, hooks: [{ type, command }] }] }
const hooksOf = ({ file, json }: LoadedFile): TrustReport["hooks"] =>
  Object.entries(asRecord(asRecord(json)["hooks"])).flatMap(([event, groups]) =>
    asArray(groups).map((group) => {
      const matcher = asRecord(group)["matcher"];
      const commands = asArray(asRecord(group)["hooks"])
        .map((hook) => asRecord(hook)["command"])
        .filter((command): command is string => typeof command === "string");
      return { file, event, ...(typeof matcher === "string" && matcher ? { matcher } : {}), commands };
    }),
  );

// .mcp.json의 mcpServers: stdio는 명령 + 인자, 원격은 url
const mcpServersOf = ({ json }: LoadedFile): TrustReport["mcpServers"] =>
  Object.entries(asRecord(asRecord(json)["mcpServers"])).map(([name, spec]) => {
    const { command, args, url } = asRecord(spec);
    const commandLine = typeof command === "string" ? [command, ...strings(args)].join(" ") : "";
    return { name, command: commandLine || (typeof url === "string" ? url : "") };
  });

const permissionsOf = ({ file, json }: LoadedFile): TrustReport["permissions"] => {
  const permissions = asRecord(asRecord(json)["permissions"]);
  const allow = strings(permissions["allow"]);
  const deny = strings(permissions["deny"]);
  return allow.length + deny.length > 0 ? [{ file, allow, deny }] : [];
};

// 파일 경로와 내용을 이어 붙인 해시 (없는 파일은 경로만: 새로 생겨도 해시가 바뀜)
const hashOf = (files: readonly (LoadedFile | null)[]): string =>
  files
    .reduce(
      (hash, loaded, index) => hash.update(`${TRUST_FILES[index]}\0${loaded?.text ?? "<none>"}\0`),
      createHash("sha256"),
    )
    .digest("hex");

/**
 * 프로젝트 신뢰 확인 보고서 (WS-03, R5)
 * @param root - 프로젝트 루트 실제 경로
 * @returns hooks·MCP 서버·권한 규칙·해시
 */
export const inspectTrust = async (root: string): Promise<TrustReport> => {
  const loaded = await Promise.all(TRUST_FILES.map((file) => loadFile(root, file)));
  const present = loaded.filter((file): file is LoadedFile => file !== null);
  const parsed = present.filter((file) => file.ok);
  const settings = parsed.filter((file) => file.file.startsWith(".claude/"));
  const mcp = parsed.filter((file) => file.file === ".mcp.json");
  const hooks = settings.flatMap(hooksOf);
  const mcpServers = mcp.flatMap(mcpServersOf);
  const permissions = settings.flatMap(permissionsOf);
  const unreadable = present.filter((file) => !file.ok).map((file) => file.file);
  return {
    hooks,
    mcpServers,
    permissions,
    unreadable,
    sources: present.map(({ file, text }) => ({ file, text: text.slice(0, SOURCE_PREVIEW_CHARS) })),
    hash: hashOf(loaded),
    needsConfirmation: hooks.length + mcpServers.length + permissions.length + unreadable.length > 0,
  };
};
