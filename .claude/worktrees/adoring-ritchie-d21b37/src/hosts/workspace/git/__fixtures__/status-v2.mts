// 실제 git 2.x `status --porcelain=v2 -z --branch` 출력 (2026-09-23, core.quotepath=false)
export const STATUS_MIXED =
  "# branch.oid 7b9a8d6741d0140f100bdce41df585786c9852a3\0# branch.head main\0" +
  "1 MM N... 100644 100644 100644 61780798228d17af2d34fce4cfbdf35556832472 7de6a6c57c99b6582bb692bf533458081438d396 both.ts\0" +
  "1 .M N... 100644 100644 100644 78981922613b2afb6025042ff6bd878ac1994e85 78981922613b2afb6025042ff6bd878ac1994e85 mod.ts\0" +
  "2 R. N... 100644 100644 100644 f2ad6c76f0115a6ba5b00456a849810e7ec0af20 f2ad6c76f0115a6ba5b00456a849810e7ec0af20 R100 new.ts\0old.ts\0" +
  '? a"b.ts\0? new\nline.ts\0? untracked.ts\0? 한글 파일.ts\0';

export const STATUS_DETACHED = "# branch.oid 7b9a8d6741d0140f100bdce41df585786c9852a3\0# branch.head (detached)\0";

export const STATUS_CONFLICT =
  "# branch.oid 41b89d33d6e8373f5f003154b459487776b0ceed\0# branch.head main\0" +
  "u UU N... 100644 100644 100644 100644 587be6b4c3f93f93c489c0111bba5596147a26cb b68025345d5301abad4d9ec9166f455243a0d746 975fbec8256d3e8a3797e7a3611380f27c49f4ac conflict.ts\0";

export const STATUS_INITIAL = "# branch.oid (initial)\0# branch.head main\0";

export const STATUS_UPSTREAM =
  "# branch.oid 7b9a8d6741d0140f100bdce41df585786c9852a3\0# branch.head main\0" +
  "# branch.upstream origin/main\0# branch.ab +2 -1\0" +
  "1 A. N... 000000 100644 100644 0000000000000000000000000000000000000000 78981922613b2afb6025042ff6bd878ac1994e85 added.ts\0" +
  "1 D. N... 100644 000000 000000 78981922613b2afb6025042ff6bd878ac1994e85 0000000000000000000000000000000000000000 gone.ts\0" +
  "! dist\0";
