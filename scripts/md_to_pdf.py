#!/usr/bin/env python3
"""Convert ARCHITECTURE_OVERVIEW.md to a formatted PDF using fpdf2."""
import re
import html
from fpdf import FPDF

MARKDOWN_FILE = "ARCHITECTURE_OVERVIEW.md"
OUTPUT_FILE = "ARCHITECTURE_OVERVIEW.pdf"

# ---------- colors ----------
NAVY = (20, 45, 90)
STEEL = (70, 100, 140)
LIGHT = (235, 240, 247)
CODE_BG = (245, 246, 248)
BORDER = (180, 190, 205)
ACCENT = (0, 102, 204)
GREY = (110, 115, 120)


def md_inline_to_segments(text):
    """
    Split inline markdown into (text, bold) segments.
    Handles **bold** only (keeps it simple and robust).
    """
    segments = []
    parts = re.split(r"(\*\*.*?\*\*)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) >= 4:
            segments.append((part[2:-2], True))
        else:
            segments.append((part, False))
    return segments


class PDF(FPDF):
    def footer(self):
        self.set_y(-12)
        self.set_font("dejavusans", "I", 8)
        self.set_text_color(*GREY)
        self.cell(0, 8, f"MockLoop - Architecture Overview  |  Page {self.page_no()}", align="C")

    def chapter_title(self, num, title):
        self.set_fill_color(*NAVY)
        self.set_text_color(255, 255, 255)
        self.set_font("dejavusans", "B", 14)
        self.cell(0, 10, f"{num}  {title}", new_x="LMARGIN", new_y="NEXT", fill=True)
        self.ln(2)

    def section_title(self, title):
        self.set_fill_color(*LIGHT)
        self.set_text_color(*NAVY)
        self.set_font("dejavusans", "B", 11.5)
        self.cell(0, 8, title, new_x="LMARGIN", new_y="NEXT", fill=True)
        self.ln(1)

    def subsection_title(self, title):
        self.set_text_color(*STEEL)
        self.set_font("dejavusans", "B", 10.5)
        self.cell(0, 6, title, new_x="LMARGIN", new_y="NEXT")
        self.ln(0.5)

    def body(self, text, size=9.5, bold=False, color=(0, 0, 0), align="J", indent=0, leading=1.45):
        self.set_text_color(*color)
        self.set_font("dejavusans", "B" if bold else "", size)
        effective_w = self.w - self.l_margin - self.r_margin - indent
        x0 = self.l_margin + indent
        self.set_x(x0)
        segments = md_inline_to_segments(text)
        # Build lines manually so we can mix bold within a wrapped paragraph.
        words = []
        for seg_text, seg_bold in segments:
            for w in seg_text.split(" "):
                words.append((w, seg_bold))
        lines = []
        cur = ""
        cur_bold = False
        for w, b in words:
            trial = (cur + " " + w).strip()
            # measure with the current segment's font; approximate by using bold if any part bold
            self.set_font("dejavusans", "B" if b or cur_bold else "", size)
            if self.get_string_width(trial) <= effective_w or cur == "":
                cur = trial
                cur_bold = cur_bold or b
            else:
                lines.append((cur, cur_bold))
                cur = w
                cur_bold = b
        if cur:
            lines.append((cur, cur_bold))
        for line_text, line_bold in lines:
            self.set_x(x0)
            self.set_font("dejavusans", "B" if line_bold else "", size)
            self.cell(self.get_string_width(line_text) + 1, size * leading, line_text)
            self.ln(size * leading)
        self.ln(2)

    def bullet(self, text, size=9.5, indent=6):
        self.set_text_color(0, 0, 0)
        self.set_font("dejavusans", "", size)
        x0 = self.l_margin + indent
        self.set_x(x0 - 3)
        self.cell(3, size * 1.45, "\u2022")
        self.set_x(x0)
        segments = md_inline_to_segments(text)
        words = []
        for seg_text, seg_bold in segments:
            for w in seg_text.split(" "):
                words.append((w, seg_bold))
        effective_w = self.w - self.l_margin - self.r_margin - indent
        cur = ""
        cur_bold = False
        lines = []
        for w, b in words:
            trial = (cur + " " + w).strip()
            self.set_font("dejavusans", "B" if b or cur_bold else "", size)
            if self.get_string_width(trial) <= effective_w or cur == "":
                cur = trial
                cur_bold = cur_bold or b
            else:
                lines.append((cur, cur_bold))
                cur = w
                cur_bold = b
        if cur:
            lines.append((cur, cur_bold))
        first = True
        for line_text, line_bold in lines:
            self.set_x(x0 if not first else x0)
            self.set_font("dejavusans", "B" if line_bold else "", size)
            self.cell(self.get_string_width(line_text) + 1, size * 1.45, line_text)
            self.ln(size * 1.45)
            first = False
        self.ln(1)

    def code_block(self, lines):
        self.set_fill_color(*CODE_BG)
        self.set_draw_color(*BORDER)
        self.set_text_color(30, 30, 30)
        self.set_font("dejavusansmono", "", 7.5)
        line_h = 3.4
        padding = 3
        total_h = len(lines) * line_h + 2 * padding
        x0 = self.l_margin
        y0 = self.get_y()
        self.rect(x0, y0, self.w - self.l_margin - self.r_margin, total_h, style="DF")
        self.set_y(y0 + padding)
        self.set_x(x0 + padding)
        for ln in lines:
            # escape nothing; monospace, small
            self.cell(0, line_h, ln[:110])
            self.ln(line_h)
        self.set_y(y0 + total_h)
        self.ln(2)

    def table(self, headers, rows, col_widths=None, size=8.5, header_bg=NAVY):
        self.set_fill_color(*header_bg)
        self.set_text_color(255, 255, 255)
        self.set_font("dejavusans", "B", size)
        ncol = len(headers)
        # normalize every row to ncol cells
        norm_rows = []
        for row in rows:
            r = list(row)
            if len(r) < ncol:
                r = r + [""] * (ncol - len(r))
            else:
                r = r[:ncol]
            norm_rows.append(r)
        if col_widths is None:
            col_widths = [(self.w - self.l_margin - self.r_margin) / ncol] * ncol
        y0 = self.get_y()
        row_h = 5.2
        # header
        x = self.l_margin
        for i, h in enumerate(headers):
            self.set_xy(x, y0)
            self.cell(col_widths[i], row_h, str(h), border=1, fill=True, align="C")
            x += col_widths[i]
        self.set_y(y0 + row_h)
        self.set_text_color(0, 0, 0)
        self.set_font("dejavusans", "", size)
        fill = False
        for row in norm_rows:
            x = self.l_margin
            max_lines = 1
            # compute lines per cell
            cell_lines = []
            for i, cell in enumerate(row):
                self.set_font("dejavusans", "", size)
                words = str(cell).split(" ")
                lines = []
                cur = ""
                cw = col_widths[i] - 2
                for w in words:
                    trial = (cur + " " + w).strip()
                    if self.get_string_width(trial) <= cw or cur == "":
                        cur = trial
                    else:
                        lines.append(cur)
                        cur = w
                if cur:
                    lines.append(cur)
                cell_lines.append(lines)
                max_lines = max(max_lines, len(lines))
            rh = max(row_h, max_lines * (size * 1.35) + 2)
            for i, cell in enumerate(row):
                self.set_xy(x, self.get_y())
                self.set_fill_color(*(LIGHT if fill else (255, 255, 255)))
                self.cell(col_widths[i], rh, "", border=1, fill=True)
                # text
                lines = cell_lines[i]
                ty = self.get_y() + 2
                for ln in lines:
                    self.set_xy(x + 2, ty)
                    self.cell(col_widths[i] - 4, size * 1.35, ln)
                    ty += size * 1.35
                x += col_widths[i]
            self.set_y(self.get_y() + rh)
            fill = not fill
        self.ln(3)


def parse_markdown(path):
    with open(path, "r", encoding="utf-8") as f:
        raw = f.read()
    # Normalize line endings
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    return raw.split("\n")


def main():
    lines = parse_markdown(MARKDOWN_FILE)
    pdf = PDF(orientation="P", unit="mm", format="A4")
    pdf.set_margins(15, 15, 15)
    pdf.set_auto_page_break(auto=True, margin=18)
    # Register Unicode fonts (DejaVu) so em-dashes, arrows, bullets, etc. render correctly.
    FONT_DIR = "/usr/share/fonts/truetype/dejavu"
    pdf.add_font("dejavusans", "", f"{FONT_DIR}/DejaVuSans.ttf")
    pdf.add_font("dejavusans", "B", f"{FONT_DIR}/DejaVuSans-Bold.ttf")
    pdf.add_font("dejavusans", "I", f"{FONT_DIR}/DejaVuSans-Oblique.ttf")
    pdf.add_font("dejavusans", "BI", f"{FONT_DIR}/DejaVuSans-BoldOblique.ttf")
    pdf.add_font("dejavusansmono", "", f"{FONT_DIR}/DejaVuSansMono.ttf")
    pdf.add_font("dejavusansmono", "B", f"{FONT_DIR}/DejaVuSansMono-Bold.ttf")
    pdf.add_page()

    # ---------------- Title page ----------------
    pdf.set_fill_color(*NAVY)
    pdf.rect(0, 0, pdf.w, pdf.h, style="F")
    pdf.set_y(60)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("dejavusans", "B", 26)
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(0, 12, "MockLoop: AI Interview Platform", align="C")
    pdf.ln(4)
    pdf.set_font("dejavusans", "", 13)
    pdf.set_text_color(220, 230, 240)
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(0, 7, "Architecture Overview & Developer Code-Review Flow", align="C")
    pdf.ln(10)
    pdf.set_font("dejavusans", "", 10)
    pdf.set_text_color(180, 200, 225)
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(0, 6, "Complete overview of how the application works, its current architecture, "
                         "and the recommended order for a developer to review the source code.", align="C")
    pdf.ln(18)
    # meta card
    pdf.set_fill_color(255, 255, 255)
    pdf.set_text_color(*NAVY)
    pdf.set_font("dejavusans", "", 9)
    meta = [
        ("Repository", "/home/adish/Desktop/interview_platform"),
        ("Stack", "Node.js 22+, pnpm, Turborepo, Express 5, React 19 + Vite, PostgreSQL 17 + Prisma"),
        ("Workspaces", "apps/client (@mockloop/client)  |  apps/server (@mockloop/server)  |  packages/db (@mockloop/db)"),
        ("LLM providers", "Free/open-source models via any OpenAI-compatible API (Groq, OpenRouter, Cerebras, Ollama, ...)"),
        ("Generated from", "ARCHITECTURE_OVERVIEW.md"),
    ]
    card_w = pdf.w - 2 * pdf.l_margin
    card_x = pdf.l_margin
    card_y = pdf.get_y()
    row_h = 7
    total_h = row_h * len(meta) + 10
    pdf.rect(card_x, card_y, card_w, total_h, style="DF")
    pdf.set_xy(card_x + 8, card_y + 6)
    for k, v in meta:
        pdf.set_font("dejavusans", "B", 9)
        pdf.cell(32, row_h, k)
        pdf.set_font("dejavusans", "", 9)
        pdf.cell(0, row_h, v, new_x="LMARGIN", new_y="NEXT")
        pdf.set_x(card_x + 8)
    pdf.ln(total_h + 10)
    pdf.add_page()

    # ---------------- Table of contents ----------------
    pdf.chapter_title("", "Contents")
    toc = [
        ("1", "Executive Summary"),
        ("2", "High-Level Architecture"),
        ("3", "Data Model (Prisma Schema)"),
        ("4", "Server Architecture (@mockloop/server)"),
        ("5", "Interview Engine (@mockloop/server/src/interview)"),
        ("6", "LLM Layer (router, JSON parsing, provider check)"),
        ("7", "Authentication & Security"),
        ("8", "Supporting Server Modules (store, workbooks, profile, resume)"),
        ("9", "Client Architecture (@mockloop/client)"),
        ("10", "Key User Flows (step by step)"),
        ("11", "Developer File Review Flow (recommended reading order)"),
        ("12", "Key Design Decisions"),
        ("13", "Security & Abuse Limits"),
        ("14", "Deployment & Operations"),
        ("15", "Glossary"),
    ]
    pdf.set_font("dejavusans", "", 10)
    pdf.set_text_color(0, 0, 0)
    for num, title in toc:
        pdf.cell(12, 6, num, new_x="RIGHT", new_y="TOP", align="R")
        pdf.set_text_color(*STEEL)
        pdf.cell(0, 6, title, new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(0, 0, 0)
    pdf.ln(4)

    # ---------------- Body ----------------
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        stripped = line.strip()

        # Skip the top H1 (already on title page) and the "Contents"-like lines we handle manually
        if stripped.startswith("# "):
            i += 1
            continue

        if re.match(r"^##\s+(.+)", stripped):
            m = re.match(r"^##\s+(.+)", stripped)
            pdf.chapter_title("", m.group(1).strip())
            i += 1
            continue

        if re.match(r"^###\s+(.+)", stripped):
            m = re.match(r"^###\s+(.+)", stripped)
            pdf.section_title(m.group(1).strip())
            i += 1
            continue

        if re.match(r"^####\s+(.+)", stripped):
            m = re.match(r"^####\s+(.+)", stripped)
            pdf.subsection_title(m.group(1).strip())
            i += 1
            continue

        # Horizontal rule
        if stripped in ("---", "***", "___"):
            pdf.set_draw_color(*BORDER)
            pdf.line(pdf.l_margin, pdf.get_y() + 2, pdf.w - pdf.r_margin, pdf.get_y() + 2)
            pdf.ln(5)
            i += 1
            continue

        # Code block (fenced)
        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            block_lines = []
            i += 1
            while i < n and not lines[i].strip().startswith("```"):
                block_lines.append(lines[i])
                i += 1
            i += 1  # skip closing ```
            if block_lines:
                pdf.code_block(block_lines)
            continue

        # Table detection: consecutive lines starting with |
        if stripped.startswith("|") and stripped.endswith("|"):
            table_lines = []
            while i < n and lines[i].strip().startswith("|") and lines[i].strip().endswith("|"):
                table_lines.append(lines[i].strip())
                i += 1
            # Parse rows
            rows = []
            for tl in table_lines:
                cells = [c.strip() for c in tl.strip("|").split("|")]
                rows.append(cells)
            if not rows:
                continue
            # Separator row is the second row (|---|---|) - skip it
            header = rows[0]
            second = "".join(rows[1]) if len(rows) > 1 else ""
            is_sep = len(rows) > 1 and all(re.match(r"^\s*:?-+\s*:?\s*$", c) for c in rows[1])
            data = rows[2:] if is_sep else rows[1:]
            pdf.table(header, data)
            continue

        # Bullet list
        if stripped.startswith("- "):
            # gather consecutive bullets
            while i < n and lines[i].strip().startswith("- "):
                pdf.bullet(lines[i].strip()[2:])
                i += 1
            continue

        # Numbered list
        if re.match(r"^\d+\.\s", stripped):
            while i < n and re.match(r"^\d+\.\s", lines[i].strip()):
                txt = re.sub(r"^\d+\.\s*", "", lines[i].strip())
                pdf.bullet(txt)
                i += 1
            continue

        # Blank line
        if stripped == "":
            pdf.ln(2)
            i += 1
            continue

        # Regular paragraph - gather consecutive non-empty non-markdown lines
        para = []
        while i < n and lines[i].strip() != "" and not lines[i].strip().startswith("#") \
                and not lines[i].strip().startswith("```") and not lines[i].strip().startswith("|") \
                and not lines[i].strip().startswith("- ") and not re.match(r"^\d+\.\s", lines[i].strip()):
            para.append(lines[i])
            i += 1
        if para:
            pdf.body(" ".join(p.strip() for p in para))

    pdf.output(OUTPUT_FILE)
    print(f"PDF written to {OUTPUT_FILE}")


if __name__ == "__main__":
    main()
