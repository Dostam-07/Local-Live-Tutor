"""
Generate the Phase 0 test fixtures.

These files are committed under apps/backend/tests/fixtures/documents so CI
never has to build them. Re-run this script only when the fixture contract
changes:

    python scripts/make-fixtures.py

Everything is written with the standard library: no PDF or Office packages.
The PDFs are real PDFs (correct xref table) with a text layer, except
`scanned-no-text.pdf`, which deliberately has an image-only page so the
pipeline's scanned-document path is exercised.
"""
from __future__ import annotations

import pathlib
import textwrap
import zipfile
import zlib

OUT = pathlib.Path(__file__).resolve().parents[1] / "apps/backend/tests/fixtures/documents"
OUT.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Minimal PDF writer
# ---------------------------------------------------------------------------

def pdf_escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
        .replace("\u2019", "'")
    )


def wrap_lines(text: str, width: int = 88) -> list[str]:
    lines: list[str] = []
    for paragraph in text.split("\n"):
        if not paragraph.strip():
            lines.append("")
            continue
        lines.extend(textwrap.wrap(paragraph, width=width) or [""])
    return lines


def text_pdf(pages: list[str], title: str) -> bytes:
    """Build a valid multi-page PDF with Helvetica text."""
    objects: list[bytes] = []

    def obj(body: bytes) -> None:
        objects.append(body)

    obj(b"<< /Type /Catalog /Pages 2 0 R >>")
    # Pages object is filled after page objects are known; reserve index 1.
    obj(b"")
    obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")

    page_ids: list[int] = []
    for page_text in pages:
        lines = wrap_lines(page_text)
        content_parts = ["BT", "/F1 11 Tf", "56 780 Td", "15 TL"]
        for line in lines:
            if line:
                content_parts.append(f"({pdf_escape(line)}) Tj")
            content_parts.append("T*")
        content_parts.append("ET")
        stream = "\n".join(content_parts).encode("latin-1", "replace")

        content_id = len(objects) + 1
        obj(
            b"<< /Length "
            + str(len(stream)).encode()
            + b" /Filter /FlateDecode >>\nstream\n"
            + zlib.compress(stream)
            + b"\nendstream"
        )
        page_id = len(objects) + 1
        obj(
            (
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>"
            ).encode()
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()

    header = b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"
    body = bytearray(header)
    offsets: list[int] = []
    for index, content in enumerate(objects, start=1):
        offsets.append(len(body))
        body += f"{index} 0 obj\n".encode() + content + b"\nendobj\n"

    xref_at = len(body)
    body += f"xref\n0 {len(objects) + 1}\n".encode()
    body += b"0000000000 65535 f \n"
    for offset in offsets:
        body += f"{offset:010d} 00000 n \n".encode()
    body += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R /Info << /Title ({pdf_escape(title)}) >> >>\n"
        f"startxref\n{xref_at}\n%%EOF\n"
    ).encode()
    return bytes(body)


def image_only_pdf() -> bytes:
    """A PDF with one full-page grayscale image and NO text layer (a scan)."""
    width, height = 240, 240
    pixels = bytes([235] * (width * height))  # near-white page
    image = zlib.compress(pixels)

    objects: list[bytes] = []
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(b"")  # pages, filled later
    # 3: image XObject
    objects.append(
        (
            f"<< /Type /XObject /Subtype /Image /Width {width} /Height {height} "
            "/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode "
            f"/Length {len(image)} >>\nstream\n"
        ).encode()
        + image
        + b"\nendstream"
    )
    # 4: content stream that only paints the image
    content = f"q 612 0 0 792 0 0 cm /Im1 Do Q".encode()
    objects.append(
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream"
    )
    objects.append(
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /XObject << /Im1 3 0 R >> >> /Contents 4 0 R >>"
    )
    objects[1] = b"<< /Type /Pages /Kids [5 0 R] /Count 1 >>"

    header = b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"
    body = bytearray(header)
    offsets: list[int] = []
    for index, content in enumerate(objects, start=1):
        offsets.append(len(body))
        body += f"{index} 0 obj\n".encode() + content + b"\nendobj\n"
    xref_at = len(body)
    body += f"xref\n0 {len(objects) + 1}\n".encode() + b"0000000000 65535 f \n"
    for offset in offsets:
        body += f"{offset:010d} 00000 n \n".encode()
    body += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n"
    ).encode()
    return bytes(body)


# ---------------------------------------------------------------------------
# Minimal DOCX / PPTX writers (zip + OOXML)
# ---------------------------------------------------------------------------

DOCX_CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"""

DOCX_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""


def docx(paragraphs: list[str]) -> bytes:
    body = []
    for paragraph in paragraphs:
        escaped = (
            paragraph.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        )
        body.append(
            '<w:p><w:r><w:t xml:space="preserve">'
            + escaped
            + "</w:t></w:r></w:p>"
        )
    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>" + "".join(body) + "</w:body></w:document>"
    )
    path = OUT / "worksheet-3.docx"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", DOCX_CONTENT_TYPES)
        archive.writestr("_rels/.rels", DOCX_RELS)
        archive.writestr("word/document.xml", document)
    return path.read_bytes()


PPTX_CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  OVERRIDES
</Types>"""

PPTX_PRESENTATION = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>SLIDE_IDS</p:sldIdLst>
  <p:sldSz cx="9144000" cy="6858000" type="screen4x3"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>"""

PPTX_SLIDE = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      SHAPES
    </p:spTree>
  </p:cSld>
</p:sld>"""


def text_shape(shape_id: int, name: str, text: str, x: int, y: int, w: int, h: int) -> str:
    escaped = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return f"""<p:sp>
  <p:nvSpPr><p:cNvPr id="{shape_id}" name="{name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
  <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>{escaped}</a:t></a:r></a:p></p:txBody>
</p:sp>"""


def shape(shape_id: int, name: str, prst: str, x: int, y: int, w: int, h: int) -> str:
    return f"""<p:sp>
  <p:nvSpPr><p:cNvPr id="{shape_id}" name="{name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm>
    <a:prstGeom prst="{prst}"><a:avLst/></a:prstGeom>
    <a:solidFill><a:srgbClr val="D9EAD3"/></a:solidFill>
    <a:ln w="19050"><a:solidFill><a:srgbClr val="38761D"/></a:solidFill></a:ln></p:spPr>
</p:sp>"""


def pptx(slides: list[list[str]]) -> bytes:
    overrides = "\n".join(
        f'<Override PartName="/ppt/slides/slide{i}.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
        for i in range(1, len(slides) + 1)
    )
    slide_ids = "".join(
        f'<p:sldId id="{255 + i}" r:id="rId{i}"/>' for i in range(1, len(slides) + 1)
    )
    presentation = PPTX_PRESENTATION.replace("SLIDE_IDS", slide_ids)

    presentation_rels = "".join(
        f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>'
        for i in range(1, len(slides) + 1)
    )
    presentation_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + presentation_rels
        + "</Relationships>"
    )

    root_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>"""

    path = OUT / "lesson-with-diagram.pptx"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", PPTX_CONTENT_TYPES.replace("OVERRIDES", overrides))
        archive.writestr("_rels/.rels", root_rels)
        archive.writestr("ppt/presentation.xml", presentation)
        archive.writestr("ppt/_rels/presentation.xml.rels", presentation_rels)
        for index, slide in enumerate(slides, start=1):
            shapes = []
            # Title shape + body text + one labelled diagram rectangle.
            shapes.append(text_shape(2, f"Title {index}", slide[0], 457200, 365760, 8229600, 914400))
            body = "\n".join(slide[1:])
            shapes.append(text_shape(3, f"Body {index}", body, 457200, 1371600, 8229600, 2743200))
            if index == 2:
                shapes.append(shape(4, "Diagram: water cycle", "ellipse", 2743200, 4572000, 1371600, 914400))
                shapes.append(shape(5, "Arrow: evaporation", "rightArrow", 4114800, 4800600, 1371600, 457200))
            xml = PPTX_SLIDE.replace("SHAPES", "".join(shapes))
            archive.writestr(f"ppt/slides/slide{index}.xml", xml)
            archive.writestr(
                f"ppt/slides/_rels/slide{index}.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
            )
    return path.read_bytes()


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

def worksheet_pages(total: int, per_page: int) -> list[str]:
    pages: list[str] = []
    for page_index in range((total + per_page - 1) // per_page):
        lines = [f"Fractions and Decimals Worksheet - Page {page_index + 1}", ""]
        lines.append("Learning objective: add fractions with unlike denominators and explain each step.")
        lines.append("")
        for item in range(per_page):
            number = page_index * per_page + item + 1
            if number > total:
                break
            if number % 3 == 0:
                lines.append(
                    f"{number}. Show your working. A recipe uses 3/4 cup of flour and 1/2 cup of sugar. "
                    "How much in total? Explain why the denominators must match."
                )
            elif number % 3 == 1:
                lines.append(
                    f"{number}. Calculate 2/3 + 1/4. Write the common denominator first, then the answer."
                )
            else:
                lines.append(
                    f"{number}. True or false: 1/2 + 1/3 = 2/5. Justify your answer in one sentence."
                )
        pages.append("\n".join(lines))
    return pages


def main() -> None:
    (OUT / "worksheet-5.pdf").write_bytes(
        text_pdf(worksheet_pages(5, 3), "Fractions worksheet (5 activities)")
    )
    (OUT / "worksheet-20.pdf").write_bytes(
        text_pdf(worksheet_pages(20, 5), "Fractions worksheet (20 activities)")
    )
    # Phase 7 exit test: a worksheet long enough that coverage must be enforced
    # activity by activity, and a reload must resume mid-worksheet.
    (OUT / "worksheet-25.pdf").write_bytes(
        text_pdf(worksheet_pages(25, 5), "Fractions worksheet (25 activities)")
    )
    (OUT / "scanned-no-text.pdf").write_bytes(image_only_pdf())
    docx(
        [
            "Worksheet: Equivalent Fractions",
            "1. Circle the fractions equivalent to 1/2: 2/4, 3/6, 4/9, 5/10.",
            "2. Explain in your own words why 2/4 and 1/2 are the same amount.",
            "3. A pizza is cut into eight slices. You eat four. Write the fraction and simplify it.",
        ]
    )
    pptx(
        [
            [
                "The Water Cycle",
                "Water moves between the ocean, atmosphere and land.",
                "Key terms: evaporation, condensation, precipitation, collection.",
            ],
            [
                "Evaporation and Condensation",
                "Heat from the Sun turns surface water into vapour.",
                "High in the atmosphere the vapour cools and condenses into droplets.",
            ],
            [
                "Check your understanding",
                "Which stage needs energy from the Sun? Explain how you know.",
                "What happens to the droplets when they become too heavy?",
            ],
        ]
    )
    (OUT / "poor-writing.txt").write_text(
        "The thing about the water cycle is that it is very important for everyone. "
        "The water cycle is a process that is used by the planet to move water around. "
        "The water goes up and then it comes down. Water is evaporated by the sun and it is also "
        "condensed and then it is precipitated back down to the earth where it is collected in "
        "rivers and lakes and oceans and then the whole thing happens again and again forever.\n",
        encoding="utf-8",
    )
    (OUT / "multilingual-hindi.txt").write_text(
        "जल चक्र एक प्रक्रिया है जिसमें पानी समुद्र से वाष्प बनकर हवा में जाता है। "
        "ऊपर ठंडा होकर बादल बनता है और फिर बारिश के रूप में नीचे आता है।\n",
        encoding="utf-8",
    )
    for path in sorted(OUT.iterdir()):
        print(f"{path.name:28} {path.stat().st_size:>8} bytes")


if __name__ == "__main__":
    main()
