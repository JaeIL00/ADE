import { realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { net, protocol } from "electron";
import { buildCsp } from "./csp.mts";
import { FILE_SCHEME, imagePathOf, imageTypeOf, servableImage } from "#shared/domain/image-file.mts";

// 프로덕션 Renderer를 제공하는 앱 전용 스킴 (4.1)
export const APP_SCHEME = "app";
export const APP_ORIGIN = `${APP_SCHEME}://bundle`;

// app ready 이전에 호출해야 함
export const registerAppScheme = (): void =>
  protocol.registerSchemesAsPrivileged([
    // codeCache: 번들 스크립트의 V8 코드 캐시 (standard 스킴에서만 동작, 다음 실행 기동 단축)
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
    // 로컬 이미지 미리보기 (ED-04): 이미지 태그로만 씀
    { scheme: FILE_SCHEME, privileges: { standard: true, secure: true, stream: true } },
  ]);

// 요청 경로가 번들 폴더 안에 있는지 확인
const isInside = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep);
};

// % 인코딩 해제 (잘못된 인코딩이면 null)
const decodedOrNull = (pathname: string): string | null => {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
};

/**
 * 요청 주소 → 번들 폴더 안 파일 경로
 * @returns 번들 밖이거나 주소가 잘못되면 null
 */
export const bundleFileOf = (rendererDir: string, url: string): string | null => {
  const { pathname } = new URL(url);
  const decoded = decodedOrNull(pathname === "/" ? "/index.html" : pathname);
  const target = decoded === null ? null : resolve(rendererDir, `.${decoded}`);
  return target !== null && isInside(rendererDir, target) ? target : null;
};

// 번들 폴더만 제공하고 CSP 헤더를 붙임
export const handleAppScheme = (rendererDir: string): void =>
  protocol.handle(APP_SCHEME, async (request) => {
    const target = bundleFileOf(rendererDir, request.url);

    return target !== null
      ? net.fetch(pathToFileURL(target).toString()).then((response) => {
          const headers = new Headers(response.headers);
          headers.set("Content-Security-Policy", buildCsp({ dev: false }));
          return new Response(response.body, { status: response.status, headers });
        })
      : new Response("Not Found", { status: 404 });
  });

/**
 * 로컬 이미지 미리보기 프로토콜 (ED-04, ARCH 4.4): 열린 프로젝트 안 이미지 파일만, realpath 기준
 * Renderer에 임의 경로 읽기를 열지 않음 (심볼릭 링크로 바깥을 가리키면 거부)
 * @param roots - 지금 창들에 열린 프로젝트 루트
 */
export const handleFileScheme = (roots: () => readonly string[]): void =>
  protocol.handle(FILE_SCHEME, async (request) => {
    const real = await realpath(imagePathOf(request.url)).catch(() => null);
    const realRoots = await Promise.all(roots().map((root) => realpath(root).catch(() => root)));
    const type = real ? imageTypeOf(real) : null;
    return real && type && servableImage(real, realRoots)
      ? net.fetch(pathToFileURL(real).toString()).then((response) => {
          const headers = new Headers(response.headers);
          headers.set("Content-Type", type);
          return new Response(response.body, { status: response.status, headers });
        })
      : new Response("Not Found", { status: 404 });
  });
