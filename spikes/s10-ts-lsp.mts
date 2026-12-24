// S10: TS 7 `tsc --lsp --stdio` 진단 수신 방식 (push/pull) 확인
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = await mkdtemp(join(tmpdir(), "s10-"));
await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["*.ts"] }));
const source = 'const n: number = "text";\nexport const f = (x: string) => x.nope;\n';
await writeFile(join(root, "a.ts"), source);
const fileUri = pathToFileURL(join(root, "a.ts")).href;

const server = spawn("node_modules/@typescript/native/bin/tsc", ["--lsp", "--stdio"], { cwd: root.startsWith("/") ? process.cwd() : root });
const log: unknown[] = [];
const pending = new Map<number, (value: unknown) => void>();
let buffer = Buffer.alloc(0);

server.stdout.on("data", (chunk: Buffer) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const header = buffer.indexOf("\r\n\r\n");
    if (header < 0) break;
    const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, header).toString())?.[1]);
    if (buffer.length < header + 4 + length) break;
    const message = JSON.parse(buffer.subarray(header + 4, header + 4 + length).toString());
    buffer = buffer.subarray(header + 4 + length);
    log.push(message);
    if (message.id !== undefined && pending.has(message.id)) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
    // 서버 → 클라이언트 요청(예: workspace/configuration)에는 빈 응답
    if (message.id !== undefined && message.method) send({ jsonrpc: "2.0", id: message.id, result: null });
  }
});
server.stderr.on("data", (chunk) => log.push({ stderr: String(chunk) }));

const send = (message: object): void => {
  const body = JSON.stringify(message);
  server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
};
let nextId = 1;
const request = (method: string, params: object): Promise<unknown> =>
  new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    send({ jsonrpc: "2.0", id, method, params });
    setTimeout(() => resolve({ timeout: method }), 15000);
  });

const init = (await request("initialize", {
  processId: process.pid,
  rootUri: pathToFileURL(root).href,
  workspaceFolders: [{ uri: pathToFileURL(root).href, name: "s10" }],
  capabilities: {
    textDocument: { publishDiagnostics: { relatedInformation: true }, diagnostic: { dynamicRegistration: false } },
    workspace: { configuration: true },
  },
})) as { result?: { capabilities?: Record<string, unknown>; serverInfo?: unknown } };
send({ jsonrpc: "2.0", method: "initialized", params: {} });
send({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: fileUri, languageId: "typescript", version: 1, text: source } } });

const caps = init.result?.capabilities ?? {};
const pull = caps["diagnosticProvider"] ? await request("textDocument/diagnostic", { textDocument: { uri: fileUri } }) : null;
await new Promise((r) => setTimeout(r, 4000));
const pushes = log.filter((m) => (m as { method?: string }).method === "textDocument/publishDiagnostics");

console.log(JSON.stringify({
  serverInfo: init.result?.serverInfo,
  diagnosticProvider: caps["diagnosticProvider"] ?? null,
  textDocumentSync: caps["textDocumentSync"],
  pushCount: pushes.length,
  push: pushes.map((m) => (m as { params: { diagnostics: { message: string; range: unknown }[] } }).params.diagnostics.map((d) => d.message)),
  pull: pull && (pull as { result?: { items?: { message: string }[] } }).result?.items?.map((d) => d.message),
  stderr: log.filter((m) => (m as { stderr?: string }).stderr).slice(0, 3),
}, null, 1));
server.kill();
