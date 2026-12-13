"""Export the fixed Billion Meet deck with Node 24+ and optional ReportLab."""

import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SIZE = (960, 540)
BLUE, DEEP, NAVY = "#1e4fb8", "#17408f", "#102949"
CREAM, SKY, PALE = "#f7f7f4", "#a4cfff", "#e1edfd"
TOPICS = "open discovery term renewal iul costs compare review next".split()


def load_deck():
    source = """
        import {buildLifeDeck} from "./apps/portal/src/lib/presentation/life-deck.ts";
        console.log(JSON.stringify(buildLifeDeck({
          language: "portuguese", agentName: "Mary", tenantName: "Billion Insurance Group"
        })));
    """
    return json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", source], cwd=ROOT
    ))


def paragraph(c, text, x, y, width, size, color, *, font="Helvetica", lines=2):
    from reportlab.lib.utils import simpleSplit

    rows = simpleSplit(text, font, size, width)
    if not rows or len(rows) > lines or any(c.stringWidth(row, font, size) > width for row in rows):
        raise ValueError("Review Meet slide layout")
    # Balance the lines so a single word isn't stranded on the next line.
    if len(rows) > 1:
        for narrower in range(width - 10, width // 2, -10):
            candidate = simpleSplit(text, font, size, narrower)
            if len(candidate) > len(rows):
                break
            rows = candidate
    c.setFillColor(color)
    c.setFont(font, size)
    for i, row in enumerate(rows):
        c.drawString(x, y - i * size * 1.25, row)


def illustration(c, topic):
    """An arched window with a changing foreground symbol."""
    c.saveState()
    c.translate(790, 286)
    window = c.beginPath()
    window.moveTo(-110, -133)
    window.lineTo(-110, 24)
    window.arcTo(-110, -86, 110, 134, 180, -180)
    window.lineTo(110, -133)
    window.close()
    c.clipPath(window, stroke=0)
    c.setFillColor(PALE)
    c.rect(-110, -134, 220, 270, fill=1, stroke=0)
    for x, y, radius, color in [(57, 63, 30, "#ffce83"), (-100, -225, 202, SKY),
                                 (95, -224, 189, BLUE), (-45, -311, 226, DEEP)]:
        c.setFillColor(color)
        c.circle(x, y, radius, fill=1, stroke=0)
    c.setLineCap(1)
    c.setLineJoin(1)
    c.setStrokeColor(NAVY)
    c.setLineWidth(5)
    if topic in ("open", "discovery"):
        c.lines([(-68, 8, 0, 64), (0, 64, 68, 8), (-49, 23, -49, -38),
                 (49, 23, 49, -38), (-49, -38, 49, -38)])
        c.rect(-13, -38, 26, 42)
    elif topic == "term":
        c.circle(0, 14, 51)
        c.lines([(0, 44, 0, 14), (0, 14, 23, 2)])
    elif topic == "renewal":
        c.roundRect(-56, -35, 112, 91, 8)
        c.lines([(-56, 27, 56, 27), (-30, 45, -30, 67), (30, 45, 30, 67)])
        for x in (-29, 0, 29):
            for y in (-16, 6):
                c.circle(x, y, 2)
    elif topic == "iul":
        c.lines([(-55, 58, 55, 58), (-55, -34, 55, -34), (-55, -10, -20, 23),
                 (-20, 23, 8, 2), (8, 2, 55, 39)])
    elif topic == "costs":
        c.roundRect(-60, -30, 111, 81, 10)
        c.setFillColor(PALE)
        c.roundRect(12, -7, 48, 35, 9, fill=1)
        c.circle(28, 10, 2)
    elif topic == "review":
        c.roundRect(-52, -33, 78, 102, 4)
        c.lines([(-35, 49, 8, 49), (-35, 30, -12, 30), (42, -13, 67, -38)])
        c.setFillColor(PALE)
        c.circle(22, 7, 28, fill=1)
    elif topic == "next":
        c.lines([(-56, 10, 56, 10), (25, 41, 56, 10), (25, -21, 56, 10)])
    c.restoreState()


def render(deck, output):
    slides = deck["slides"]
    if [s["id"] for s in slides] != ["life-" + topic for topic in TOPICS]:
        raise ValueError("Review Meet slide order")
    disclosure = slides[0]["subtitle"]
    if disclosure != "Mary · Assistente de IA da Billion Insurance Group":
        raise ValueError("Missing Billion AI disclosure")
    from reportlab.pdfgen.canvas import Canvas

    c = Canvas(str(output), pagesize=SIZE, invariant=1, lang="pt-BR")
    c.setTitle(deck["title"])
    c.setAuthor("Billion Insurance Group")
    c.setCreator("Billion Insurance Group")
    c.setSubject("Apresentação educativa com Mary, assistente de IA")
    for i, (topic, slide) in enumerate(zip(TOPICS, slides), 1):
        dark = topic in ("open", "next")
        ink, accent = (CREAM, SKY) if dark else (NAVY, DEEP)
        c.setFillColor(DEEP if dark else CREAM)
        c.rect(0, 0, *SIZE, fill=1, stroke=0)
        paragraph(c, disclosure, 56, 487, 650, 19, ink, font="Helvetica-Bold", lines=1)
        paragraph(c, f"{i:02}  /  {len(slides):02}", 837, 487, 75, 16, ink, lines=1)
        c.setStrokeColor(SKY if dark else "#c1d1e6")
        c.line(56, 465, 904, 465)
        first, second = slide["bullets"]
        compare = topic == "compare"
        width = 840 if compare else 598
        paragraph(c, slide["title"], 56, 387, width, 45, ink, font="Times-Bold", lines=1)
        subtitle = deck["title"] if topic == "open" else slide["subtitle"]
        paragraph(c, subtitle, 56, 336, width, 24, accent, font="Helvetica-Bold")
        if compare:
            c.line(463, 151, 463, 285)
            for x, label, body in [(56, "Term Life", first), (502, "IUL", second)]:
                paragraph(c, label, x, 255, 390, 30, accent, font="Times-Bold")
                paragraph(c, body, x, 214, 390, 22, ink, lines=3)
        else:
            illustration(c, topic)
            for y, body in [(253, first), (178, second)]:
                c.setFillColor(accent)
                c.circle(62, y + 7, 4, stroke=0, fill=1)
                paragraph(c, body, 82, y, 562, 22, ink)
        c.setFillColor(NAVY)
        c.rect(0, 0, SIZE[0], 103, stroke=0, fill=1)
        paragraph(c, slide["note"], 56, 43, 850, 26, CREAM, font="Times-BoldItalic", lines=1)
        c.showPage()
    c.save()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    render(load_deck(), parser.parse_args().output)
