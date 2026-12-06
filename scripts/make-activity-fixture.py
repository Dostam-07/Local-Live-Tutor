"""Create a small, real PDF worksheet for the Phase 20 extraction test.

The document pipeline needs a genuine PDF to prove that an uploaded sheet's
matching question becomes an interactive activity. Writing the PDF by hand keeps
the fixture dependency-free (no reportlab in this project).

Run: python scripts/make-activity-fixture.py
"""

from __future__ import annotations

import os

LINES = [
    "Geography revision sheet",
    "1. Match the following countries with their capitals.",
    "France - Paris",
    "Japan - Tokyo",
    "Egypt - Cairo",
    "Kenya - Nairobi",
    "2. Explain why a capital is not always the largest city.",
]


def escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf() -> bytes:
    content_lines = ["BT", "/F1 14 Tf", "60 760 Td", "18 TL"]
    for index, line in enumerate(LINES):
        if index > 0:
            content_lines.append("T*")
        content_lines.append(f"({escape(line)}) Tj")
    content_lines.append("ET")
    stream = "\n".join(content_lines).encode("latin-1")

    objects: list[bytes] = []
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    objects.append(
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>"
    )
    objects.append(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream")
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_at = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        out += f"{offset:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n"
    ).encode()
    return bytes(out)


if __name__ == "__main__":
    target = os.path.join("apps", "backend", "tests", "fixtures", "documents", "activities-worksheet.pdf")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "wb") as handle:
        handle.write(build_pdf())
    print(f"wrote {target} ({os.path.getsize(target)} bytes)")
