// 이름 끝에서 늘 보일 글자 수: 확장자 + 앞 두 글자 ("…1.png", "…12.png")
const TAIL = 6;

/**
 * 가운데 말줄임용 이름 나누기 (Finder 관례): 앞부분만 줄이고 끝(순번·확장자)은 늘 보이게
 * @returns [줄일 앞부분, 늘 보일 끝] — 짧은 이름은 끝이 빈 글자
 */
export const splitNameTail = (name: string): readonly [string, string] =>
  name.length > TAIL + 2 ? [name.slice(0, -TAIL), name.slice(-TAIL)] : [name, ""];
