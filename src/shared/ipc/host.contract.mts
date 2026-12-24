import { z } from "zod";
import { HOST_NAMES } from "./rpc.mts";

// 모든 Host가 공통으로 제공하는 명령
export const hostBaseCommands = {
  "host.ping": {
    input: z.object({}),
    output: z.object({ host: z.enum(HOST_NAMES), pid: z.number().int(), uptimeMs: z.number() }),
  },
} as const;
