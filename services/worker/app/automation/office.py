from __future__ import annotations

from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from openpyxl import Workbook, load_workbook
from pptx import Presentation

from ..errors import NotFoundError, WorkerError
from .filesystem import resolve_safe_path


def office_create_word_doc(
    workspace_root: Path,
    relative_path: str,
    title: str,
    paragraphs: list[str] | None = None,
    bullets: list[str] | None = None,
) -> dict[str, Any]:
    target = resolve_safe_path(workspace_root, relative_path)
    if target.suffix.lower() != ".docx":
        target = target.with_suffix(".docx")
    target.parent.mkdir(parents=True, exist_ok=True)

    doc = DocxDocument()
    doc.add_heading(title or "Hyder AI Document", level=1)
    for p in paragraphs or []:
        if str(p).strip():
            doc.add_paragraph(str(p))
    for b in bullets or []:
        if str(b).strip():
            doc.add_paragraph(str(b), style="List Bullet")
    doc.save(str(target))
    return {
        "relative_path": target.relative_to(workspace_root).as_posix(),
        "size_bytes": target.stat().st_size,
        "paragraph_count": len(doc.paragraphs),
    }


def office_read_word_doc(workspace_root: Path, relative_path: str) -> dict[str, Any]:
    target = resolve_safe_path(workspace_root, relative_path)
    if not target.exists():
        raise NotFoundError(f"Word document '{relative_path}' not found.")
    try:
        doc = DocxDocument(str(target))
    except Exception as exc:
        raise WorkerError("DOCX_READ_FAILED", f"Failed to read Word document: {exc}", status_code=400) from exc

    paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]
    tables = [[[cell.text.strip() for cell in row.cells] for row in tbl.rows] for tbl in doc.tables]
    return {
        "relative_path": target.relative_to(workspace_root).as_posix(),
        "paragraphs": paragraphs[:200],
        "tables": tables[:20],
    }


def office_create_excel_workbook(
    workspace_root: Path,
    relative_path: str,
    sheet_name: str = "Sheet1",
    headers: list[str] | None = None,
    rows: list[list[Any]] | None = None,
) -> dict[str, Any]:
    target = resolve_safe_path(workspace_root, relative_path)
    if target.suffix.lower() != ".xlsx":
        target = target.with_suffix(".xlsx")
    target.parent.mkdir(parents=True, exist_ok=True)

    wb = Workbook()
    ws = wb.active
    if ws is None:
        ws = wb.create_sheet(sheet_name or "Sheet1")
    else:
        ws.title = (sheet_name or "Sheet1")[:31]

    if headers:
        ws.append(list(headers))
    for row in rows or []:
        ws.append(list(row))

    wb.save(str(target))
    return {
        "relative_path": target.relative_to(workspace_root).as_posix(),
        "sheet_name": ws.title,
        "row_count": ws.max_row,
        "size_bytes": target.stat().st_size,
    }


def office_read_excel_workbook(workspace_root: Path, relative_path: str) -> dict[str, Any]:
    target = resolve_safe_path(workspace_root, relative_path)
    if not target.exists():
        raise NotFoundError(f"Excel workbook '{relative_path}' not found.")
    try:
        wb = load_workbook(str(target), data_only=True)
    except Exception as exc:
        raise WorkerError("XLSX_READ_FAILED", f"Failed to read Excel workbook: {exc}", status_code=400) from exc

    sheets: dict[str, list[list[Any]]] = {}
    for name in wb.sheetnames[:10]:
        ws = wb[name]
        sheets[name] = [
            [cell if cell is not None else "" for cell in row]
            for row in ws.iter_rows(max_row=200, max_col=40, values_only=True)
        ]
    return {
        "relative_path": target.relative_to(workspace_root).as_posix(),
        "sheet_names": list(wb.sheetnames),
        "sheets": sheets,
    }


def office_create_powerpoint(
    workspace_root: Path,
    relative_path: str,
    title: str,
    subtitle: str = "",
    slides: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    target = resolve_safe_path(workspace_root, relative_path)
    if target.suffix.lower() != ".pptx":
        target = target.with_suffix(".pptx")
    target.parent.mkdir(parents=True, exist_ok=True)

    prs = Presentation()
    title_slide = prs.slides.add_slide(prs.slide_layouts[0])
    if title_slide.shapes.title:
        title_slide.shapes.title.text = title or "Hyder AI Presentation"
    if len(title_slide.placeholders) > 1:
        title_slide.placeholders[1].text = subtitle or "Generated locally by Hyder AI Studio"

    for s in slides or []:
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        if slide.shapes.title:
            slide.shapes.title.text = str(s.get("heading", "Slide"))
        if len(slide.placeholders) > 1:
            tf = slide.placeholders[1].text_frame
            points = s.get("bullets") or []
            if points:
                tf.text = str(points[0])
                for pt in points[1:]:
                    p = tf.add_paragraph()
                    p.text = str(pt)

    prs.save(str(target))
    return {
        "relative_path": target.relative_to(workspace_root).as_posix(),
        "slide_count": len(prs.slides),
        "size_bytes": target.stat().st_size,
    }
