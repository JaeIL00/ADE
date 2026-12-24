import { constants } from "node:fs";
import { access, readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { delimiter, dirname, join } from "node:path";

export type ProviderKind = "lsp" | "tsserver" | "bundled";

// "7.0.2"·"6.0.0-beta"·"7.1.0-dev.20260101" → 주 버전 (해석 불가면 null)
export const tsMajor = (version: string): number | null => {
  const match = /^\s*v?(\d+)\./.exec(version);
  return match ? Number(match[1]) : null;
};

/**
 * 진단 제공자 선택 (TS-01, ARCH 12.3)
 * @param projectTs - 프로젝트 node_modules의 typescript 버전 (없으면 번들 TS 7)
 * @param nodeAvailable - 로그인 환경에 node가 있는지 (TS 6 이하 tsserver 실행에 필요)
 * @returns TS 6 이하인데 node가 없으면 "nodeMissing" (Electron을 Node로 쓰지 않음)
 */
export const pickProvider = (projectTs?: string, nodeAvailable = true): ProviderKind | "nodeMissing" => {
  const major = projectTs === undefined ? null : tsMajor(projectTs);
  return major === null ? "bundled" : major >= 7 ? "lsp" : nodeAvailable ? "tsserver" : "nodeMissing";
};

// TS 7 네이티브 실행 파일 (typescript 7 패키지가 플랫폼별 선택 의존성으로 설치)
export const nativeTscPath = (nodeModules: string, platform: string = process.platform, arch: string = process.arch) =>
  join(nodeModules, "@typescript", `typescript-${platform}-${arch}`, "lib", platform === "win32" ? "tsc.exe" : "tsc");

const exists = (path: string, mode: number = constants.F_OK): Promise<boolean> =>
  access(path, mode).then(
    () => true,
    () => false,
  );

/**
 * PATH에서 실행 파일 찾기
 * @returns 첫 번째 경로, 없으면 null
 */
export const findOnPath = async (name: string, pathEnv: string | undefined): Promise<string | null> => {
  const candidates = (pathEnv ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, name));
  const found = await Promise.all(candidates.map((candidate) => exists(candidate, constants.X_OK)));
  return candidates[found.indexOf(true)] ?? null;
};

// 프로젝트 typescript 버전 (package.json의 version)
const projectTsVersion = async (root: string): Promise<string | undefined> => {
  const text = await readFile(join(root, "node_modules", "typescript", "package.json"), "utf8").catch(() => null);
  const version = text ? (JSON.parse(text) as { version?: unknown }).version : undefined;
  return typeof version === "string" ? version : undefined;
};

// 앱에 번들한 TS 7 (dependencies의 @typescript/native, 실행 파일은 asarUnpack). 패키지가 없으면 null
const bundledTs = async (): Promise<{ readonly nodeModules: string; readonly version: string } | null> => {
  const pkg = ((): string | null => {
    try {
      return createRequire(import.meta.url).resolve("@typescript/native/package.json");
    } catch {
      return null;
    }
  })();
  const text = pkg ? await readFile(pkg, "utf8").catch(() => null) : null;
  const version = text ? (JSON.parse(text) as { version?: unknown }).version : undefined;
  return pkg && typeof version === "string"
    ? { nodeModules: dirname(dirname(dirname(pkg))).replace("app.asar/", "app.asar.unpacked/"), version }
    : null;
};

// 하위 tsconfig 탐색 한도 (루트 = 0단계, 한 단계에 볼 폴더 수)
const TSCONFIG_MAX_DEPTH = 4;
const TSCONFIG_MAX_DIRS = 2_000;

// 하위 폴더 (node_modules·숨김 폴더 제외, 이름순)
const childDirs = async (dir: string): Promise<readonly string[]> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith("."))
    .map((entry) => join(dir, entry.name))
    .sort();
};

/**
 * TS 프로젝트 폴더: 루트 tsconfig, 없으면 가장 얕은 하위 tsconfig 폴더 (모노레포·하위 모듈)
 * @returns 없거나 탐색 한도를 넘으면 null
 */
export const findTsProjectDir = async (root: string): Promise<string | null> => {
  const search = async (level: readonly string[], depth: number): Promise<string | null> => {
    const found = await Promise.all(level.map((dir) => exists(join(dir, "tsconfig.json"))));
    const hit = level[found.indexOf(true)];
    const next =
      hit === undefined && depth < TSCONFIG_MAX_DEPTH && level.length > 0
        ? (await Promise.all(level.map(childDirs))).flat().slice(0, TSCONFIG_MAX_DIRS)
        : [];
    return hit ?? (next.length > 0 ? search(next, depth + 1) : null);
  };
  return search([root], 0);
};

export type ServerCommand = { readonly command: string; readonly args: readonly string[] };

export type ProviderPlan =
  | { readonly kind: "lsp" | "bundled"; readonly version: string; readonly server: ServerCommand }
  | { readonly kind: "tsserver"; readonly version: string; readonly server: ServerCommand }
  | {
      readonly kind: "unavailable";
      readonly reason: "noTsconfig" | "nodeMissing" | "binaryMissing" | "startFailed";
      readonly version?: string;
      readonly message?: string;
    };

/**
 * 프로젝트 → 실행 계획 (tsconfig 없으면 진단 안 함)
 * 서버는 루트에서 하나만 띄움 (파일별 가까운 tsconfig는 서버가 찾음). TS는 tsconfig 폴더 → 루트 순으로 찾음
 * @param pathEnv - 로그인 셸 PATH (node 탐색)
 */
export const planProvider = async (root: string, pathEnv: string | undefined): Promise<ProviderPlan> => {
  const projectDir = await findTsProjectDir(root);
  const hasTsconfig = projectDir !== null;
  const projectVersion = projectDir ? await projectTsVersion(projectDir) : undefined;
  const rootVersion = hasTsconfig && !projectVersion && projectDir !== root ? await projectTsVersion(root) : undefined;
  const version = projectVersion ?? rootVersion;
  // typescript가 설치된 폴더 (모노레포는 루트로 끌어올려진 경우도 있음)
  const tsHome = projectVersion && projectDir ? projectDir : root;
  const node = hasTsconfig ? await findOnPath("node", pathEnv) : null;
  const kind = pickProvider(version, node !== null);
  const projectNative = nativeTscPath(join(tsHome, "node_modules"));
  // tsconfig 없으면 번들 TS도 찾지 않음
  const bundled = hasTsconfig && kind === "bundled" ? await bundledTs() : null;
  const bundledNative = bundled ? nativeTscPath(bundled.nodeModules) : "";
  const lspArgs = ["--lsp", "--stdio"] as const;
  // typescript 6 대체 패키지(@typescript/typescript6)처럼 tsserver.js가 없는 설치도 있음
  const tsserverJs = join(tsHome, "node_modules", "typescript", "lib", "tsserver.js");
  const hasTsserver = kind === "tsserver" && (await exists(tsserverJs));
  return !hasTsconfig
    ? { kind: "unavailable", reason: "noTsconfig" }
    : kind === "nodeMissing"
      ? { kind: "unavailable", reason: "nodeMissing", ...(version ? { version } : {}) }
      : hasTsserver && node && version
        ? {
            kind: "tsserver",
            version,
            server: {
              command: node,
              args: [tsserverJs, "--disableAutomaticTypingAcquisition"],
            },
          }
        : kind === "lsp" && version && (await exists(projectNative))
          ? { kind, version, server: { command: projectNative, args: lspArgs } }
          : kind === "lsp" && version && node
            ? {
                kind,
                version,
                server: { command: node, args: [join(tsHome, "node_modules", "typescript", "bin", "tsc"), ...lspArgs] },
              }
            : bundled && (await exists(bundledNative))
              ? { kind: "bundled", version: bundled.version, server: { command: bundledNative, args: lspArgs } }
              : { kind: "unavailable", reason: "binaryMissing", ...(version ? { version } : {}) };
};
