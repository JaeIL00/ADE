import { formatBytes } from "#shared/domain/attachment.mts";
import { MAX_TEXT_FILE_BYTES } from "#shared/domain/fs.mts";

// 확장자 → 사람이 아는 형식 이름 (목업 04-08 "크기 대신 형식": "WebAssembly · 1.2MB")
const FORMATS: Readonly<Record<string, string>> = {
  wasm: "WebAssembly",
  pdf: "PDF 문서",
  zip: "압축 파일",
  gz: "압축 파일",
  tgz: "압축 파일",
  tar: "압축 파일",
  "7z": "압축 파일",
  rar: "압축 파일",
  woff: "글꼴",
  woff2: "글꼴",
  ttf: "글꼴",
  otf: "글꼴",
  mp4: "동영상",
  mov: "동영상",
  webm: "동영상",
  mp3: "오디오",
  wav: "오디오",
  m4a: "오디오",
  ogg: "오디오",
  flac: "오디오",
  sqlite: "데이터베이스",
  db: "데이터베이스",
  dylib: "라이브러리",
  so: "라이브러리",
  dll: "라이브러리",
  docx: "Word 문서",
  xlsx: "Excel 문서",
  pptx: "PowerPoint 문서",
  key: "Keynote 문서",
  numbers: "Numbers 문서",
  pages: "Pages 문서",
  psd: "Photoshop 문서",
};

/**
 * 바이너리 파일 형식 이름: 아는 형식은 이름, 모르면 "BIN 파일", 확장자가 없으면 "바이너리 파일"
 * @param path - 프로젝트 기준 경로
 */
export const binaryFormatOf = (path: string): string => {
  const name = path.split("/").at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return FORMATS[ext] ?? (ext ? `${ext.toUpperCase()} 파일` : "바이너리 파일");
};

// 편집기 한도 "5MB" (Host와 같은 값, 이진 단위라 나눠 떨어짐)
export const TEXT_LIMIT_LABEL = `${MAX_TEXT_FILE_BYTES / 1024 / 1024}MB`;

// 크기 비교 캡슐 "7.4MB > 5MB" (목업 04-08 ②)
export const overLimitText = (size: number): string => `${formatBytes(size)} > ${TEXT_LIMIT_LABEL}`;
