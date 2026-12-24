#!/usr/bin/env python3
"""목업 정적 검사 (v0.2)
- 실패: 알 수 없는 Lucide 아이콘, 금지 아이콘(9.5), <style> 하드코딩 색, 스크립트 순서, 프레임 없음, 38/34/30px 등 폐기된 바 높이
- 경고: 라벨 없는 아이콘 버튼, <style>/style 속성의 토큰 밖 간격 값
"""
import json, re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
ICONS = set(json.load(open(ROOT / "tools" / "lucide-icons.json")))
BANNED = {"square-pen": "새 대화는 message-square-plus, 편집은 pencil", "sparkle": "모델은 cpu", "circle-alert": "triangle-alert", "github": "글자 캡슐 사용"}
ALLOWED_PX = {"0px", "1px", "2px", "3px", "4px", "6px", "8px", "12px", "16px", "24px", "32px", "40px", "48px"}
PARTIAL_SRC = (ROOT / "shared" / "partials.js").read_text()
PARTIAL_ICONS = set(re.findall(r'ic\("([a-z0-9-]+)"', PARTIAL_SRC))

files = [pathlib.Path(a) for a in sys.argv[1:]] or sorted(ROOT.glob("*.html"))
fail = False
for f in files:
    src = f.read_text()
    icons = re.findall(r'data-lucide="([^"]+)"', src)
    bad_icons = sorted({n for n in icons if n not in ICONS})
    banned = sorted({n for n in icons if n in BANNED})
    styles = "\n".join(re.findall(r"<style>(.*?)</style>", src, re.S))
    hexes = sorted(set(re.findall(r"#[0-9a-fA-F]{3,8}\b", styles)))
    order = re.findall(r'<script src="([^"]+)"', src)
    order_ok = order[-3:] == ["shared/partials.js", "https://cdn.jsdelivr.net/npm/lucide@0.460.0/dist/umd/lucide.min.js", "shared/viewer.js"]
    frames = len(re.findall(r'class="frame[ "]', src))
    old_bars = sorted(set(re.findall(r'height:\s*(38|34|30)px', styles)))
    spacing_css = styles + "\n" + "\n".join(re.findall(r'style="([^"]*)"', src))
    off = sorted({v for _, val in re.findall(r'(?<![-\w])(padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)?\s*:\s*([^;"}\n]+)', spacing_css)
                  for v in re.findall(r'-?\d+(?:\.\d+)?px', val) if v.lstrip('-') not in ALLOWED_PX})
    unlabeled = sum(1 for m in re.finditer(r'<(?:div|button|span) class="icon-btn[^"]*"([^>]*)>', src) if "title=" not in m.group(1) and "aria-label" not in m.group(1))
    problems, warns = [], []
    bad_icons and problems.append(f"알 수 없는 아이콘: {bad_icons}")
    banned and problems.append("금지 아이콘: " + ", ".join(f"{b}→{BANNED[b]}" for b in banned))
    hexes and problems.append(f"<style> 안 하드코딩 색: {hexes}")
    order_ok or problems.append(f"스크립트 순서 오류: {order}")
    frames or problems.append("프레임 없음")
    old_bars and problems.append(f"폐기된 바 높이 {old_bars}px → --bar-lg/md/sm 사용")
    off and warns.append(f"토큰 밖 간격 값: {off}")
    unlabeled and warns.append(f"라벨 없는 icon-btn {unlabeled}개 (title + aria-label 필요)")
    fail = fail or bool(problems)
    print(f"{'✗' if problems else ('△' if warns else '✓')} {f.name}  (프레임 {frames}개)")
    [print(f"    - {p}") for p in problems]
    [print(f"    · {w}") for w in warns]

bad_partial = sorted((PARTIAL_ICONS - ICONS) | (PARTIAL_ICONS & set(BANNED)))
bad_partial and print(f"✗ partials.js 아이콘 문제: {bad_partial}")
sys.exit(1 if fail or bad_partial else 0)
