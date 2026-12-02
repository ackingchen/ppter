import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const execFileAsync = promisify(execFile);

const SKILL_ROOT = path.resolve(process.cwd(), 'skills', 'GordenPPTSkill');
const TEMPLATES_DIR = path.join(SKILL_ROOT, 'templates');
const BUILD_SCRIPT = path.join(SKILL_ROOT, 'scripts', 'build_pptx.py');
const MAX_JSON_BODY_BYTES = 35 * 1024 * 1024; // 35MB，兼容用户自定义 .pptx base64 上传

let cachedPythonPath: string | null = null;
const wireframeCache = new Map<
  string,
  { masterChrome: Record<string, unknown>; wireframes: Record<string, unknown> }
>();

function getPythonCandidates(): string[] {
  const home = os.homedir();
  const list = [
    process.env.PPTER_PYTHON,
    'D:\\ANACONDA\\python.exe',
    'C:\\ProgramData\\anaconda3\\python.exe',
    'C:\\ProgramData\\miniconda3\\python.exe',
    path.join(home, 'anaconda3', 'python.exe'),
    path.join(home, 'miniconda3', 'python.exe'),
    'python',
    'python3',
  ].filter((item): item is string => Boolean(item && item.trim()));
  return Array.from(new Set(list));
}

function testPythonWithPptx(candidate: string): { ok: boolean; version?: string } {
  const isBareCmd = !candidate.includes('\\') && !candidate.includes('/');
  if (!isBareCmd && !fsSync.existsSync(candidate)) {
    return { ok: false };
  }
  try {
    const out = execFileSync(
      candidate,
      ['-c', 'import sys, pptx; print(f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}")'],
      {
        timeout: 5000,
        encoding: 'utf8',
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const version = out.trim().split(/\r?\n/).pop()?.trim();
    return { ok: Boolean(version), version };
  } catch {
    return { ok: false };
  }
}

function resolvePythonExecutable(): { pythonPath: string | null; pythonVersion: string | null } {
  if (cachedPythonPath) {
    const check = testPythonWithPptx(cachedPythonPath);
    if (check.ok) {
      return { pythonPath: cachedPythonPath, pythonVersion: check.version ?? null };
    }
    cachedPythonPath = null;
  }

  for (const candidate of getPythonCandidates()) {
    const res = testPythonWithPptx(candidate);
    if (res.ok) {
      cachedPythonPath = candidate;
      return { pythonPath: candidate, pythonVersion: res.version ?? null };
    }
  }
  return { pythonPath: null, pythonVersion: null };
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new Error('请求体超过 35MB 大小限制');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

function isSafeSlug(slug: string): boolean {
  return /^[a-z0-9-]+$/i.test(slug);
}

function extractIntroSummary(introMd: string): string {
  if (!introMd.trim()) return '';
  const lines = introMd.split(/\r?\n/).map((l) => l.trim());
  const oneLinerIdx = lines.findIndex((l) => /^##\s*一句话/.test(l));
  if (oneLinerIdx >= 0) {
    for (let i = oneLinerIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      if (line.startsWith('#')) break;
      return line.replace(/\*\*/g, '');
    }
  }
  for (const line of lines) {
    if (line && !line.startsWith('#') && !line.startsWith('>')) {
      return line.replace(/\*\*/g, '');
    }
  }
  return '';
}

const CUSTOM_INSPECTOR_PY = `
import json, math, sys
from collections import Counter
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

EMU_PER_CM = 360000.0
PT_PER_CM = 28.3465

def vw_of(s):
    w = 0.0
    for c in s:
        if "\\u4e00" <= c <= "\\u9fff" or "\\u3000" <= c <= "\\u303f" or "\\uff00" <= c <= "\\uffef":
            w += 1.0
        elif c == " ":
            w += 0.35
        elif c.isascii():
            w += 0.5
        else:
            w += 0.8
    return w

def iter_shapes(shapes):
    for sh in shapes:
        yield sh
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from iter_shapes(sh.shapes)

def _extract_rgb(color_obj):
    try:
        if color_obj is not None and getattr(color_obj, "rgb", None) is not None:
            return "#" + str(color_obj.rgb).lower()
    except Exception:
        pass
    return None

def infer_role(slide_num, total_slides, texts):
    joined = " ".join(texts).lower()
    if any(k in joined for k in ["稻壳", "wps", "模板下载", "感谢下载", "template_promo"]):
        return "template_promo"
    if slide_num == 1:
        return "cover"
    if any(k in joined for k in ["thank", "感谢聆听", "谢谢观看", "欢迎交流"]):
        return "ending"
    if any(k in joined for k in ["目录", "contents", "agenda"]):
        return "agenda"
    if slide_num == total_slides and len(texts) <= 3:
        return "ending"
    if len(texts) <= 2 and all(len(t) <= 36 for t in texts):
        return "section_divider"
    return "content"

def inspect_pptx(path):
    prs = Presentation(path)
    w_cm = round(prs.slide_width / EMU_PER_CM, 2)
    h_cm = round(prs.slide_height / EMU_PER_CM, 2)
    total = len(prs.slides)
    pages = []
    page_roles = {"cover": [], "agenda": [], "section_divider": [], "content": [], "ending": []}
    skip_pages = []
    color_counter = Counter()
    font_counter = Counter()

    for idx, slide in enumerate(prs.slides, 1):
        slots = []
        raw_texts = []
        has_pic = False
        has_chart = False
        has_table = False
        col_buckets = set()

        for sh in iter_shapes(slide.shapes):
            try:
                if sh.shape_type == MSO_SHAPE_TYPE.PICTURE:
                    has_pic = True
                if getattr(sh, "has_chart", False):
                    has_chart = True
                if getattr(sh, "has_table", False):
                    has_table = True
            except Exception:
                pass
            try:
                if hasattr(sh, "fill") and sh.fill is not None and sh.fill.type is not None:
                    hx = _extract_rgb(getattr(sh.fill, "fore_color", None))
                    if hx:
                        color_counter[hx] += 1
            except Exception:
                pass

            if not getattr(sh, "has_text_frame", False):
                continue
            box_w_cm = max(1.0, (sh.width or EMU_PER_CM * 4) / EMU_PER_CM)
            box_h_cm = max(0.5, (sh.height or EMU_PER_CM * 1) / EMU_PER_CM)
            pos_x = "左侧" if (sh.left or 0) < prs.slide_width * 0.3 else ("右侧" if (sh.left or 0) > prs.slide_width * 0.65 else "居中")
            col_buckets.add(pos_x)

            for p_idx, para in enumerate(sh.text_frame.paragraphs):
                txt = (para.text or "").strip()
                if not txt:
                    continue
                raw_texts.append(txt)
                font_pt = 16.0
                try:
                    if para.font.name:
                        font_counter[para.font.name] += 1
                    hx = _extract_rgb(getattr(para.font, "color", None))
                    if hx:
                        color_counter[hx] += 1
                    if para.font.size is not None:
                        font_pt = float(para.font.size.pt)
                    else:
                        for r in para.runs:
                            if r.font.name:
                                font_counter[r.font.name] += 1
                            rhx = _extract_rgb(getattr(r.font, "color", None))
                            if rhx:
                                color_counter[rhx] += 1
                            if r.font.size is not None:
                                font_pt = float(r.font.size.pt)
                                break
                except Exception:
                    pass
                cpl = max(2, int((max(0.5, box_w_cm - 0.25) * PT_PER_CM) / max(8.0, font_pt)))
                max_lines = max(1, int((max(0.4, box_h_cm - 0.08) * PT_PER_CM) / (max(8.0, font_pt) * 1.1)))
                est_cap = max(int(math.ceil(vw_of(txt) * 1.25)), int(cpl * max_lines * 1.15))
                pos_y = "顶部" if (sh.top or 0) < prs.slide_height * 0.3 else ("底部" if (sh.top or 0) > prs.slide_height * 0.68 else "中部")
                is_decor = txt.isdigit() and len(txt) <= 2
                slots.append({
                    "slot_id": f"s{idx}_sh{sh.shape_id}_p{p_idx}",
                    "role": "标题/文本" if font_pt >= 20 else "正文槽位",
                    "position": f"{pos_y}{pos_x}",
                    "address": {"shape_id": int(sh.shape_id), "paragraph": int(p_idx)},
                    "current_text": txt,
                    "max_chars": est_cap,
                    "chars_per_line": cpl,
                    "max_lines": max_lines,
                    "font_size_pt": round(font_pt, 1),
                    "editable": not is_decor,
                    "guidance": "学习版式构图，按用户真实资料撰写精炼文本"
                })

        role = infer_role(idx, total, raw_texts)
        if role == "template_promo":
            skip_pages.append(idx)
        elif role in page_roles:
            page_roles[role].append(idx)

        extras = []
        if len(col_buckets) >= 2:
            extras.append(f"{len(col_buckets)}区域分布")
        if has_pic:
            extras.append("含图片区域")
        if has_chart:
            extras.append("含数据图表")
        if has_table:
            extras.append("含表格")
        layout_desc = f"包含 {len(slots)} 个文本槽位" + (f"（{'、'.join(extras)}）" if extras else "")

        pages.append({
            "slide_number": idx,
            "role": role,
            "layout": layout_desc,
            "use_for": " / ".join(raw_texts[:2])[:40] or f"第 {idx} 页",
            "text_slots": slots
        })

    # Filter extreme pure black/white if richer brand colors exist
    brand_colors = [c for c, _ in color_counter.most_common(12) if c not in ("#000000", "#ffffff", "#0d0d0d")]
    theme_colors = (brand_colors[:4] + ["#ffffff"]) if brand_colors else ["#18181b", "#3f3f46", "#ffffff"]
    top_fonts = [f for f, _ in font_counter.most_common(4)]
    cn_font = next((f for f in top_fonts if any(ord(ch) > 127 or k in f.lower() for k in ["yahei", "heiti", "pingfang", "song", "kai", "思源", "微软", "宋体", "黑体"] for ch in f[:1])), "微软雅黑")
    en_font = next((f for f in top_fonts if f.isascii()), "Arial")

    out = {
        "$schema": "ppt-template-detail/v1",
        "slug": "custom-upload",
        "name": sys.argv[2] if len(sys.argv) > 2 else "自定义模板",
        "slide_count": total,
        "slide_size_cm": [w_cm, h_cm],
        "aspect": "16:9" if w_cm / max(0.1, h_cm) > 1.55 else "4:3",
        "style": "custom-template",
        "theme_colors": theme_colors,
        "fonts": {"cn": cn_font, "en": en_font},
        "skip_pages": skip_pages,
        "page_roles": page_roles,
        "pages": pages
    }
    print(json.dumps(out, ensure_ascii=False))

if __name__ == "__main__":
    inspect_pptx(sys.argv[1])
`;

const EXTRACT_WIREFRAME_PY = `
import json, math, statistics, sys
from pathlib import Path
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.enum.text import PP_ALIGN

A_NS = "{http://schemas.openxmlformats.org/drawingml/2006/main}"

def vw_of(s):
    w = 0.0
    for c in s:
        if "\\u4e00" <= c <= "\\u9fff" or "\\u3000" <= c <= "\\u303f" or "\\uff00" <= c <= "\\uffef":
            w += 1.0
        elif c == " ":
            w += 0.35
        elif c.isascii():
            w += 0.5
        else:
            w += 0.8
    return w

def _extract_rgb(color_obj):
    try:
        if color_obj is not None and getattr(color_obj, "rgb", None) is not None:
            return "#" + str(color_obj.rgb).lower()
    except Exception:
        pass
    return None

def _shape_fill_stroke(sh):
    fill = None
    stroke = None
    try:
        if hasattr(sh, "fill") and sh.fill is not None and sh.fill.type is not None:
            fill = _extract_rgb(getattr(sh.fill, "fore_color", None))
    except Exception:
        pass
    try:
        if hasattr(sh, "line") and sh.line is not None:
            stroke = _extract_rgb(getattr(sh.line, "color", None))
    except Exception:
        pass
    return fill, stroke

def _group_child_transform(grp):
    try:
        grpSpPr = grp._element.find(f"{A_NS.replace('main','main')}grpSpPr")
        if grpSpPr is None:
            # Try presentationml namespace parent children lookup
            for child in grp._element:
                if child.tag.endswith("grpSpPr"):
                    grpSpPr = child
                    break
        if grpSpPr is None:
            return None
        xfrm = grpSpPr.find(f"{A_NS}xfrm")
        if xfrm is None:
            return None
        off = xfrm.find(f"{A_NS}off")
        ext = xfrm.find(f"{A_NS}ext")
        chOff = xfrm.find(f"{A_NS}chOff")
        chExt = xfrm.find(f"{A_NS}chExt")
        if off is None or ext is None or chOff is None or chExt is None:
            return None
        gx, gy = float(off.get("x", 0)), float(off.get("y", 0))
        gw, gh = max(1.0, float(ext.get("cx", 1))), max(1.0, float(ext.get("cy", 1)))
        cx, cy = float(chOff.get("x", 0)), float(chOff.get("y", 0))
        cw, ch = max(1.0, float(chExt.get("cx", 1))), max(1.0, float(chExt.get("cy", 1)))
        return (gx, gy, gw / cw, gh / ch, cx, cy)
    except Exception:
        return None

def _flatten_shapes(shapes, sx, sy, offset=(0.0, 0.0, 1.0, 1.0, 0.0, 0.0), depth=0):
    gx, gy, rx, ry, cx, cy = offset
    for sh in shapes:
        raw_l = float(getattr(sh, "left", 0) or 0)
        raw_t = float(getattr(sh, "top", 0) or 0)
        raw_w = float(getattr(sh, "width", 0) or 0)
        raw_h = float(getattr(sh, "height", 0) or 0)
        abs_l = gx + (raw_l - cx) * rx if depth > 0 else raw_l
        abs_t = gy + (raw_t - cy) * ry if depth > 0 else raw_t
        abs_w = raw_w * rx if depth > 0 else raw_w
        abs_h = raw_h * ry if depth > 0 else raw_h

        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            child_tf = _group_child_transform(sh)
            if child_tf and depth < 2:
                cgx, cgy, crx, cry, ccx, ccy = child_tf
                if depth > 0:
                    mapped_gx = gx + (cgx - cx) * rx
                    mapped_gy = gy + (cgy - cy) * ry
                    next_tf = (mapped_gx, mapped_gy, rx * crx, ry * cry, ccx, ccy)
                else:
                    next_tf = child_tf
                yield from _flatten_shapes(sh.shapes, sx, sy, next_tf, depth + 1)
                continue

        x = round(abs_l * sx)
        y = round(abs_t * sy)
        w = round(abs_w * sx)
        h = round(abs_h * sy)
        yield (sh, x, y, w, h)

def _text_meta(sh):
    txt = ""
    try:
        txt = (sh.text_frame.text or "").strip()
    except Exception:
        return None
    if not txt:
        return None
    font_pt = 15.0
    font_color = None
    bold = False
    align = "left"
    try:
        for p in sh.text_frame.paragraphs:
            if not (p.text or "").strip():
                continue
            if p.alignment == PP_ALIGN.CENTER:
                align = "center"
            elif p.alignment == PP_ALIGN.RIGHT:
                align = "right"
            if p.font.size is not None:
                font_pt = float(p.font.size.pt)
            if p.font.bold:
                bold = True
            c = _extract_rgb(getattr(p.font, "color", None))
            if c:
                font_color = c
            for r in p.runs:
                if r.font.size is not None:
                    font_pt = float(r.font.size.pt)
                if r.font.bold:
                    bold = True
                rc = _extract_rgb(getattr(r.font, "color", None))
                if rc:
                    font_color = rc
                if font_pt and font_color:
                    break
            break
    except Exception:
        pass
    return {
        "maxChars": max(4, round(vw_of(txt) * 1.15)),
        "fontPt": font_pt,
        "fontSize": max(11, min(64, round(font_pt * 1.18))),
        "fontColor": font_color,
        "bold": bold,
        "align": align,
    }

def extract(pptx_path, detail_path):
    prs = Presentation(pptx_path)
    sw = max(1.0, float(prs.slide_width))
    sh_h = max(1.0, float(prs.slide_height))
    sx = 1280.0 / sw
    sy = 720.0 / sh_h

    skip_set = set()
    role_map = {}
    if detail_path and Path(detail_path).exists():
        try:
            dt = json.loads(Path(detail_path).read_text(encoding="utf-8"))
            skip_set = set(dt.get("skip_pages") or [])
            for p in dt.get("pages") or []:
                role_map[int(p["slide_number"])] = p.get("role", "content")
                if p.get("role") == "template_promo":
                    skip_set.add(int(p["slide_number"]))
        except Exception:
            pass

    wireframes = {}
    header_titles = []
    header_dividers = []
    footer_bars = []
    has_badges = 0
    has_banners = 0
    has_cards = 0
    has_visuals = 0

    for idx, slide in enumerate(prs.slides, 1):
        if idx in skip_set:
            continue
        bg_color = None
        try:
            if slide.background and slide.background.fill and slide.background.fill.type is not None:
                bg_color = _extract_rgb(getattr(slide.background.fill, "fore_color", None))
        except Exception:
            pass

        blocks = []
        for shape_obj, x, y, w, h in _flatten_shapes(slide.shapes, sx, sy):
            if w <= 2 and h <= 2:
                continue
            if x >= 1278 or y >= 718 or (x + w) <= 2 or (y + h) <= 2:
                continue
            cx = max(0, min(1276, x))
            cy = max(0, min(716, y))
            cw = max(2, min(1280 - cx, w))
            ch = max(2, min(720 - cy, h))

            try:
                stype = shape_obj.shape_type
            except Exception:
                stype = None

            if getattr(shape_obj, "has_chart", False):
                blocks.append({"kind": "chart", "x": cx, "y": cy, "w": cw, "h": ch})
                has_visuals += 1
                continue
            if getattr(shape_obj, "has_table", False):
                blocks.append({"kind": "table", "x": cx, "y": cy, "w": cw, "h": ch})
                continue
            if stype == MSO_SHAPE_TYPE.PICTURE and cw >= 48 and ch >= 48:
                blocks.append({"kind": "visual_zone", "x": cx, "y": cy, "w": cw, "h": ch})
                has_visuals += 1
                continue

            fill, stroke = _shape_fill_stroke(shape_obj)
            tmeta = _text_meta(shape_obj) if getattr(shape_obj, "has_text_frame", False) else None

            is_divider = (stype == MSO_SHAPE_TYPE.LINE) or ((ch <= 8 and cw >= 60) or (cw <= 8 and ch >= 60))
            if is_divider and not tmeta:
                blocks.append({
                    "kind": "divider", "x": cx, "y": cy, "w": cw, "h": min(8, ch) if ch <= 8 else ch,
                    **({"fill": stroke or fill} if (stroke or fill) else {}),
                    **({"stroke": stroke or fill} if (stroke or fill) else {}),
                })
                continue

            # Large geometric freeform (graphic/illustration) without text
            if stype == MSO_SHAPE_TYPE.FREEFORM and not tmeta and cw >= 120 and ch >= 120 and cw * ch < 1280 * 720 * 0.7:
                blocks.append({
                    "kind": "visual_zone", "x": cx, "y": cy, "w": cw, "h": ch,
                    **({"fill": fill} if fill else {}),
                })
                has_visuals += 1
                continue

            if not tmeta:
                if cw >= 880 and ch <= 125 and (cy <= 125 or cy >= 560) and fill:
                    blocks.append({"kind": "banner", "x": cx, "y": cy, "w": cw, "h": ch, "fill": fill})
                    has_banners += 1
                elif cw <= 95 and ch <= 95 and cw >= 14 and ch >= 14 and (fill or stroke):
                    blocks.append({
                        "kind": "badge", "x": cx, "y": cy, "w": cw, "h": ch,
                        **({"fill": fill} if fill else {}),
                        **({"stroke": stroke} if stroke else {}),
                    })
                    has_badges += 1
                elif cw >= 130 and ch >= 60 and cw * ch < 1280 * 720 * 0.8 and (fill or stroke):
                    blocks.append({
                        "kind": "card", "x": cx, "y": cy, "w": cw, "h": ch,
                        **({"fill": fill} if fill else {}),
                        **({"stroke": stroke} if stroke else {}),
                    })
                    has_cards += 1
                continue

            # Shape has text: emit card container if filled box is large enough, plus text block
            if fill and cw >= 140 and ch >= 60 and cw * ch < 1280 * 720 * 0.8:
                if cw >= 880 and ch <= 125 and (cy <= 125 or cy >= 560):
                    blocks.append({"kind": "banner", "x": cx, "y": cy, "w": cw, "h": ch, "fill": fill})
                    has_banners += 1
                else:
                    blocks.append({
                        "kind": "card", "x": cx, "y": cy, "w": cw, "h": ch, "fill": fill,
                        **({"stroke": stroke} if stroke else {}),
                    })
                    has_cards += 1

            fpt = tmeta["fontPt"]
            kind = "title" if (fpt >= 22 or (cy <= 125 and cw >= 200 and fpt >= 18)) else ("subtitle" if fpt >= 16 else "body")
            blk = {
                "kind": kind,
                "x": cx,
                "y": cy,
                "w": cw,
                "h": ch,
                "fontSize": tmeta["fontSize"],
                "align": tmeta["align"],
                "maxChars": tmeta["maxChars"],
            }
            if tmeta["fontColor"]:
                blk["fontColor"] = tmeta["fontColor"]
            if tmeta["bold"]:
                blk["bold"] = True
            blocks.append(blk)

        # Keep top 16 high-signal blocks sorted by visual hierarchy + top-to-bottom
        priority = {"banner": 0, "divider": 1, "card": 2, "visual_zone": 3, "chart": 3, "table": 3, "title": 4, "subtitle": 5, "badge": 6, "body": 7}
        blocks.sort(key=lambda b: (priority.get(b["kind"], 9), b["y"], b["x"]))
        blocks = blocks[:16]

        slide_role = role_map.get(idx, "content")
        if idx >= 2 and slide_role not in ("cover", "ending", "section_divider"):
            for b in blocks:
                if b["kind"] == "title" and b["y"] <= 130 and b["w"] >= 200:
                    header_titles.append(b)
                    break
            for b in blocks:
                if b["kind"] == "divider" and b["y"] <= 155 and b["w"] >= 450 and b["h"] <= 10:
                    header_dividers.append(b)
                    break
            for b in blocks:
                if b["kind"] in ("banner", "divider") and b["y"] >= 630 and b["w"] >= 500:
                    footer_bars.append(b)
                    break

        wf = {"slideNumber": idx, "blocks": blocks}
        if bg_color:
            wf["bgColor"] = bg_color
        wireframes[str(idx)] = wf

    master_chrome = {}
    if header_titles:
        master_chrome["headerTitleZone"] = {
            "x": round(statistics.median([b["x"] for b in header_titles])),
            "y": round(statistics.median([b["y"] for b in header_titles])),
            "w": round(statistics.median([b["w"] for b in header_titles])),
            "h": round(statistics.median([b["h"] for b in header_titles])),
            "fontSize": round(statistics.median([b.get("fontSize", 28) for b in header_titles])),
            **({"fontColor": header_titles[0]["fontColor"]} if header_titles[0].get("fontColor") else {}),
        }
    if header_dividers:
        d0 = header_dividers[0]
        master_chrome["headerDivider"] = {
            "x": round(statistics.median([b["x"] for b in header_dividers])),
            "y": round(statistics.median([b["y"] for b in header_dividers])),
            "w": round(statistics.median([b["w"] for b in header_dividers])),
            "h": max(2, min(6, round(statistics.median([b["h"] for b in header_dividers])))),
            **({"color": d0.get("fill") or d0.get("stroke")} if (d0.get("fill") or d0.get("stroke")) else {}),
        }
    if footer_bars:
        f0 = footer_bars[0]
        master_chrome["footerBar"] = {
            "x": round(statistics.median([b["x"] for b in footer_bars])),
            "y": round(statistics.median([b["y"] for b in footer_bars])),
            "w": round(statistics.median([b["w"] for b in footer_bars])),
            "h": round(statistics.median([b["h"] for b in footer_bars])),
            **({"fill": f0.get("fill") or f0.get("stroke")} if (f0.get("fill") or f0.get("stroke")) else {}),
        }

    traits = []
    if master_chrome.get("headerTitleZone"):
        traits.append("统一左上页眉标题区")
    if master_chrome.get("headerDivider"):
        traits.append("顶部全宽细分隔线")
    if has_banners:
        traits.append("品牌主色通栏横幅")
    if has_cards:
        traits.append("模块化结构卡片")
    if has_badges:
        traits.append("几何序号徽章")
    if has_visuals:
        traits.append("图文/数据可视化融合区")
    if traits:
        master_chrome["accentSummary"] = "、".join(traits)

    print(json.dumps({"masterChrome": master_chrome, "wireframes": wireframes}, ensure_ascii=False))

if __name__ == "__main__":
    extract(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "")
`;

function sanitizeFilename(raw: string): string {
  const base = path.basename(raw || 'gorden-deck').replace(/[<>:"/\\|?*]+/g, '_').trim();
  const clean = base.replace(/\.pptx$/i, '') || 'gorden-deck';
  return `${clean}.pptx`;
}

async function extractWireframesForPptx(
  cacheKey: string | null,
  pptxPath: string,
  detailPath?: string
): Promise<{ masterChrome: Record<string, unknown>; wireframes: Record<string, unknown> }> {
  if (cacheKey && wireframeCache.has(cacheKey)) {
    return wireframeCache.get(cacheKey)!;
  }
  const { pythonPath } = resolvePythonExecutable();
  if (!pythonPath || !fsSync.existsSync(pptxPath)) {
    return { masterChrome: {}, wireframes: {} };
  }
  try {
    const { stdout } = await execFileAsync(
      pythonPath,
      ['-c', EXTRACT_WIREFRAME_PY, pptxPath, detailPath || ''],
      {
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
        maxBuffer: 10 * 1024 * 1024,
        timeout: 25000,
      }
    );
    const parsed = JSON.parse(stdout) as {
      masterChrome?: Record<string, unknown>;
      wireframes?: Record<string, unknown>;
    };
    const result = {
      masterChrome: parsed.masterChrome || {},
      wireframes: parsed.wireframes || {},
    };
    if (cacheKey) {
      wireframeCache.set(cacheKey, result);
    }
    return result;
  } catch {
    return { masterChrome: {}, wireframes: {} };
  }
}

export function gordenSkillPlugin(): Plugin {
  return {
    name: 'ppter-gorden-skill-bridge',
    configureServer(server) {
      server.middlewares.use('/api/gorden-skill', async (req, res) => {
        const reqUrl = req.url || '/';
        const pathname = reqUrl.split('?')[0] || '/';
        const method = (req.method || 'GET').toUpperCase();

        if (method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        try {
          // 1. GET /api/gorden-skill/status
          if (method === 'GET' && (pathname === '/status' || pathname === '/status/')) {
            const skillInstalled =
              fsSync.existsSync(SKILL_ROOT) &&
              fsSync.existsSync(BUILD_SCRIPT) &&
              fsSync.existsSync(TEMPLATES_DIR);
            let version = '';
            let templateCount = 0;
            if (skillInstalled) {
              try {
                version = (await fs.readFile(path.join(SKILL_ROOT, 'VERSION'), 'utf8')).trim();
              } catch {
                version = 'unknown';
              }
              try {
                const entries = await fs.readdir(TEMPLATES_DIR, { withFileTypes: true });
                templateCount = entries.filter(
                  (e) => e.isDirectory() && fsSync.existsSync(path.join(TEMPLATES_DIR, e.name, 'detail.json'))
                ).length;
              } catch {
                templateCount = 0;
              }
            }
            const { pythonPath, pythonVersion } = resolvePythonExecutable();
            const available = skillInstalled && Boolean(pythonPath);
            sendJson(res, 200, {
              available,
              skillInstalled,
              pythonPath,
              pythonVersion,
              hasPythonPptx: Boolean(pythonPath),
              templateCount,
              version,
              error: !skillInstalled
                ? '未找到 skills/GordenPPTSkill 目录'
                : !pythonPath
                  ? '未检测到安装有 python-pptx 的 Python 解释器（可设置环境变量 PPTER_PYTHON）'
                  : undefined,
            });
            return;
          }

          // 2. GET /api/gorden-skill/templates
          if (method === 'GET' && (pathname === '/templates' || pathname === '/templates/')) {
            if (!fsSync.existsSync(TEMPLATES_DIR)) {
              sendJson(res, 404, { error: 'GordenPPTSkill 模板目录不存在' });
              return;
            }
            const entries = await fs.readdir(TEMPLATES_DIR, { withFileTypes: true });
            const templates: Array<Record<string, unknown>> = [];
            for (const entry of entries) {
              if (!entry.isDirectory()) continue;
              const slug = entry.name;
              const tplDir = path.join(TEMPLATES_DIR, slug);
              const detailFile = path.join(tplDir, 'detail.json');
              if (!fsSync.existsSync(detailFile)) continue;
              try {
                const detailRaw = await fs.readFile(detailFile, 'utf8');
                const detail = JSON.parse(detailRaw) as Record<string, unknown>;
                let summary = '';
                const introFile = path.join(tplDir, 'intro.md');
                if (fsSync.existsSync(introFile)) {
                  const introRaw = await fs.readFile(introFile, 'utf8');
                  summary = extractIntroSummary(introRaw);
                }
                templates.push({
                  slug,
                  name: detail.name || slug,
                  slideCount: detail.slide_count || (Array.isArray(detail.pages) ? detail.pages.length : 0),
                  aspect: detail.aspect || '16:9',
                  style: detail.style || '',
                  themeColors: Array.isArray(detail.theme_colors) ? detail.theme_colors : [],
                  fonts: detail.fonts || { cn: '微软雅黑', en: 'Arial' },
                  summary,
                  previewUrl: `/api/gorden-skill/templates/${encodeURIComponent(slug)}/preview.png`,
                  pageRoles: detail.page_roles || {},
                  hasDataCharts: Array.isArray(detail.data_charts) && detail.data_charts.length > 0,
                });
              } catch {
                // skip malformed directory
              }
            }
            templates.sort((a, b) => Number(a.slideCount || 0) - Number(b.slideCount || 0));
            sendJson(res, 200, { templates });
            return;
          }

          // 3. GET /api/gorden-skill/templates/:slug/preview.png
          const previewMatch = pathname.match(/^\/templates\/([^/]+)\/preview\.png$/);
          if (method === 'GET' && previewMatch) {
            const slug = decodeURIComponent(previewMatch[1]);
            if (!isSafeSlug(slug)) {
              sendJson(res, 400, { error: '无效模板标识' });
              return;
            }
            const imgPath = path.join(TEMPLATES_DIR, slug, 'preview.png');
            if (!fsSync.existsSync(imgPath)) {
              sendJson(res, 404, { error: '预览图不存在' });
              return;
            }
            const buf = await fs.readFile(imgPath);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.end(buf);
            return;
          }

          // 4. GET /api/gorden-skill/templates/:slug/detail
          const detailMatch = pathname.match(/^\/templates\/([^/]+)\/detail$/);
          if (method === 'GET' && detailMatch) {
            const slug = decodeURIComponent(detailMatch[1]);
            if (!isSafeSlug(slug)) {
              sendJson(res, 400, { error: '无效模板标识' });
              return;
            }
            const detailPath = path.join(TEMPLATES_DIR, slug, 'detail.json');
            if (!fsSync.existsSync(detailPath)) {
              sendJson(res, 404, { error: '模板 detail.json 不存在' });
              return;
            }
            const detail = JSON.parse(await fs.readFile(detailPath, 'utf8'));
            let introMd = '';
            const introPath = path.join(TEMPLATES_DIR, slug, 'intro.md');
            if (fsSync.existsSync(introPath)) {
              introMd = await fs.readFile(introPath, 'utf8');
            }
            const tplPptxPath = path.join(TEMPLATES_DIR, slug, 'template.pptx');
            const { masterChrome, wireframes } = await extractWireframesForPptx(
              slug,
              tplPptxPath,
              detailPath
            );
            sendJson(res, 200, { slug, introMd, detail, masterChrome, wireframes });
            return;
          }

          // 5. POST /api/gorden-skill/inspect-custom
          if (method === 'POST' && (pathname === '/inspect-custom' || pathname === '/inspect-custom/')) {
            const { pythonPath } = resolvePythonExecutable();
            if (!pythonPath) {
              sendJson(res, 503, { error: '本机未找到可用的 Python + python-pptx 环境' });
              return;
            }
            const body = await readJsonBody<{ filename?: string; pptxBase64?: string }>(req);
            if (!body.pptxBase64) {
              sendJson(res, 400, { error: '缺少 pptxBase64 内容' });
              return;
            }
            const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppter-inspect-'));
            try {
              const safeName = sanitizeFilename(body.filename || 'custom-template.pptx');
              const tmpPptx = path.join(tmpDir, safeName);
              const cleanBase64 = body.pptxBase64.replace(/^data:[^;]+;base64,/, '');
              await fs.writeFile(tmpPptx, Buffer.from(cleanBase64, 'base64'));
              const { stdout } = await execFileAsync(
                pythonPath,
                ['-c', CUSTOM_INSPECTOR_PY, tmpPptx, safeName.replace(/\.pptx$/i, '')],
                {
                  env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
                  maxBuffer: 10 * 1024 * 1024,
                  timeout: 30000,
                }
              );
              const detail = JSON.parse(stdout);
              const { masterChrome, wireframes } = await extractWireframesForPptx(
                null,
                tmpPptx
              );
              sendJson(res, 200, { detail, masterChrome, wireframes });
            } finally {
              await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
            }
            return;
          }

          // 6. POST /api/gorden-skill/build
          if (method === 'POST' && (pathname === '/build' || pathname === '/build/')) {
            const { pythonPath } = resolvePythonExecutable();
            if (!pythonPath) {
              sendJson(res, 503, { error: '本机未找到可用的 Python + python-pptx 环境' });
              return;
            }
            if (!fsSync.existsSync(BUILD_SCRIPT)) {
              sendJson(res, 500, { error: '未找到 scripts/build_pptx.py' });
              return;
            }

            const body = await readJsonBody<{
              templateSlug?: string;
              customTemplateBase64?: string;
              customTemplateName?: string;
              selectedSlides?: number[];
              edits?: Array<{
                slide: number;
                slot_id?: string;
                address?: { shape_id: number; paragraph: number; run?: number };
                expected_text?: string;
                new_text: string;
              }>;
              outputName?: string;
            }>(req);

            const selectedSlides = Array.isArray(body.selectedSlides) ? body.selectedSlides : [];
            const edits = Array.isArray(body.edits) ? body.edits : [];
            if (selectedSlides.length === 0) {
              sendJson(res, 400, { error: 'selectedSlides 不能为空' });
              return;
            }

            const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppter-gorden-'));
            try {
              let templatePptxPath = '';
              let detailPath: string | null = null;

              if (body.customTemplateBase64) {
                templatePptxPath = path.join(tmpDir, 'custom_template.pptx');
                const cleanBase64 = body.customTemplateBase64.replace(/^data:[^;]+;base64,/, '');
                await fs.writeFile(templatePptxPath, Buffer.from(cleanBase64, 'base64'));
              } else {
                const slug = body.templateSlug || '';
                if (!isSafeSlug(slug)) {
                  sendJson(res, 400, { error: '缺少有效的 templateSlug' });
                  return;
                }
                const tplDir = path.join(TEMPLATES_DIR, slug);
                templatePptxPath = path.join(tplDir, 'template.pptx');
                detailPath = path.join(tplDir, 'detail.json');
                if (!fsSync.existsSync(templatePptxPath)) {
                  sendJson(res, 404, { error: `模板 ${slug}/template.pptx 不存在` });
                  return;
                }
              }

              const editsJsonPath = path.join(tmpDir, 'edits.json');
              const outFilename = sanitizeFilename(body.outputName || 'gorden-presentation.pptx');
              const outputPptxPath = path.join(tmpDir, outFilename);

              await fs.writeFile(
                editsJsonPath,
                JSON.stringify(
                  {
                    template_slug: body.templateSlug || 'custom-upload',
                    selected_slides: selectedSlides,
                    edits,
                  },
                  null,
                  2
                ),
                'utf8'
              );

              const args = [BUILD_SCRIPT, templatePptxPath, editsJsonPath, outputPptxPath];
              if (detailPath && fsSync.existsSync(detailPath)) {
                args.push('--detail', detailPath);
              }

              const { stdout, stderr } = await execFileAsync(pythonPath, args, {
                env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
                maxBuffer: 10 * 1024 * 1024,
                timeout: 60000,
              });

              const pptxBuffer = await fs.readFile(outputPptxPath);
              const combinedLogs = [stdout, stderr].filter(Boolean).join('\n');
              const warnings = combinedLogs
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter((l) => /^(WARN|ERR|note|提示|⚠️)/i.test(l));

              sendJson(res, 200, {
                ok: true,
                filename: outFilename,
                pptxBase64: pptxBuffer.toString('base64'),
                slideCount: selectedSlides.length,
                editCount: edits.length,
                warnings,
                logs: combinedLogs,
              });
            } finally {
              await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
            }
            return;
          }

          sendJson(res, 404, { error: `未知接口: ${method} ${pathname}` });
        } catch (err) {
          sendJson(res, 500, {
            error: (err as Error).message || 'GordenPPTSkill 桥接服务执行失败',
          });
        }
      });
    },
  };
}
