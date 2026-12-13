from importlib.util import find_spec
from pathlib import Path
from runpy import run_path
from shutil import which
import subprocess
import tempfile
import unittest

renderer = run_path(str(Path(__file__).resolve().parents[2] / "scripts" / "render_mary_meet.py"))
load_deck = renderer["load_deck"]
render = renderer["render"]


@unittest.skipUnless(which("node"), "The portal deck requires Node")
class MaryMeetTests(unittest.TestCase):
    def setUp(self):
        self.deck = load_deck()
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.pdf = Path(directory.name) / "mary-meet-v1.pdf"

    def test_refuses_incomplete_deck_and_hidden_disclosure(self):
        slides = self.deck["slides"]
        removed = slides.pop()
        with self.assertRaisesRegex(ValueError, "order"):
            render(self.deck, self.pdf)
        slides.append(removed)
        slides[0]["subtitle"] = "Mary"
        with self.assertRaisesRegex(ValueError, "disclosure"):
            render(self.deck, self.pdf)
        self.assertFalse(self.pdf.exists())

    @unittest.skipUnless(find_spec("reportlab"), "Optional PDF renderer")
    def test_overflow_keeps_existing_export(self):
        self.pdf.write_bytes(b"previous")
        self.deck["slides"][-1]["note"] = "Pergunta longa " * 30
        with self.assertRaisesRegex(ValueError, "layout"):
            render(self.deck, self.pdf)
        self.assertEqual(self.pdf.read_bytes(), b"previous")

    @unittest.skipUnless(find_spec("reportlab") and which("pdfinfo") and which("pdftotext"),
                         "Optional ReportLab and Poppler")
    def test_widescreen_pages_match_portal_and_disclose_ai(self):
        render(self.deck, self.pdf)
        info = subprocess.check_output(["pdfinfo", self.pdf], text=True)
        self.assertRegex(info, r"Page size:\s+960 x 540 pts")
        text = subprocess.check_output(["pdftotext", "-raw", self.pdf, "-"], encoding="utf-8")
        pages = text.rstrip().split("\f")
        self.assertEqual(len(pages), 9)
        self.assertEqual(len(pages), len(self.deck["slides"]))
        for page, slide in zip(pages, self.deck["slides"]):
            contents = " ".join(page.split())
            self.assertIn("Mary · Assistente de IA da Billion Insurance Group", contents)
            for field in (slide["title"], slide["subtitle"], *slide["bullets"], slide["note"]):
                self.assertIn(field, contents)
