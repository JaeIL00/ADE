// 렌더러 → main 앱 입력 메시지 (설계 UI-MODE-ELECTRON 5.2·5.6)
import { z } from "zod";

// 앱 CSS px
const coord = z.number().min(0).max(100_000);
// CDP modifiers 비트: Alt 1 · Ctrl 2 · Meta 4 · Shift 8
const modifiers = z.number().int().min(0).max(15);

export const CdpInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mouse"),
    type: z.enum(["mouseMoved", "mousePressed", "mouseReleased"]),
    x: coord,
    y: coord,
    button: z.enum(["none", "left", "middle", "right"]),
    buttons: z.number().int().min(0).max(31),
    clickCount: z.number().int().min(0).max(10),
    modifiers,
  }),
  z.object({
    kind: z.literal("wheel"),
    x: coord,
    y: coord,
    deltaX: z.number().min(-100_000).max(100_000),
    deltaY: z.number().min(-100_000).max(100_000),
    modifiers,
  }),
  z.object({
    kind: z.literal("key"),
    type: z.enum(["keyDown", "rawKeyDown", "keyUp", "char"]),
    key: z.string().max(32),
    code: z.string().max(32),
    keyCode: z.number().int().min(0).max(255),
    text: z.string().max(8),
    modifiers,
    // 편집 명령 (selectAll·copy·paste·cut·undo·redo)
    commands: z.array(z.string().max(32)).max(4),
  }),
  // 조합 끝난 글자
  z.object({ kind: z.literal("text"), text: z.string().max(2000) }),
  // 조합 중 글자
  z.object({
    kind: z.literal("ime"),
    text: z.string().max(200),
    selectionStart: z.number().int().min(0).max(200),
    selectionEnd: z.number().int().min(0).max(200),
  }),
]);

export type CdpInput = z.infer<typeof CdpInputSchema>;
