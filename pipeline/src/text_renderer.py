"""Render a parsed law's text as clean HTML for the reader in the frontend.

The norm text in build/laws_parsed is GII's own markup: paragraphs, numbered
lists, CALS tables, footnotes and a tail of layout tags (`<P>`, `<DL>`,
`<entry namest=…>`, `<Split/>`, …). A browser does not understand it, so this
module translates it into a small, fixed set of HTML tags.

The output is built tag by tag from a whitelist and every piece of text is
escaped. Nothing from the source is passed through as markup, which is what
lets the frontend insert the result with innerHTML.
"""
from __future__ import annotations

import html
import json
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from lxml import etree

# GII tag → HTML tag, for the ones that translate one to one.
_INLINE = {
    "B": "b", "I": "i", "U": "u", "SUP": "sup", "SUB": "sub", "small": "small",
    "DT": "dt",
}
# GII tag → class of the <span>/<div> standing in for it.
_SPANS = {"SP": "sp", "NB": "nb", "kommentar": "k"}
_BLOCKS = {"TOC": "toc", "Ident": "ti", "Title": "tt", "Subtitle": "ts", "LA": None}
# Tags that would break out of an HTML <p>: a P holding one becomes a <div>.
_BLOCK_LEVEL = {"P", "DL", "LA", "table", "pre", "TOC", "Title", "Subtitle", "Ident", "Footnotes"}
# HTML tags that start on their own line: blank space at their edges is noise.
_BLOCK_HTML = {"p", "div", "dd", "dt", "td", "th"}
# An <entry align=…> other than the default left/justify.
_ALIGN = {"right": "r", "center": "c"}

_WS = re.compile(r"\s+")
_REPEALED_MARK = re.compile(r"^\(X+\)\s*")
# GII pads blocks with line breaks ("Buch 1<BR/><BR/>"); spacing is the
# stylesheet's job.
_EDGE_BREAKS = re.compile(r"^(?:\s|<br>)+|(?:\s|<br>)+$")
_PARSER = etree.XMLParser(recover=True, resolve_entities=False, remove_comments=True)


def _esc(text: str | None, keep_space: bool = False) -> str:
    if not text:
        return ""
    return html.escape(text if keep_space else _WS.sub(" ", text), quote=False)


class _Renderer:
    def __init__(self, root: etree._Element):
        # footnote id → its mark ("1)", "*"), so a reference can show it
        self.marks: dict[str, str] = {}
        for note in root.iter("Footnote"):
            self.marks[note.get("ID", "")] = self._mark(note)

    @staticmethod
    def _mark(note: etree._Element) -> str:
        return (note.get("FnZ") or "*") + (note.get("Postfix") or "")

    def children(self, el: etree._Element, pre: bool = False) -> str:
        """The text and child elements of `el`, without `el` itself."""
        parts = [_esc(el.text, pre)]
        for child in el:
            if isinstance(child.tag, str):  # comments and the like have no tag name
                parts.append(self.element(child, pre))
            parts.append(_esc(child.tail, pre))
        return "".join(parts)

    def wrapped(self, tag: str, el: etree._Element, cls: str | None = None, pre: bool = False) -> str:
        inner = self.children(el, pre)
        if tag in _BLOCK_HTML:
            inner = _EDGE_BREAKS.sub("", inner)
        if not inner.strip():
            return ""
        attr = f' class="{cls}"' if cls else ""
        return f"<{tag}{attr}>{inner}</{tag}>"

    def element(self, el: etree._Element, pre: bool = False) -> str:
        tag = el.tag
        if tag == "BR":
            return "\n" if pre else "<br>"
        if tag == "P":
            # an HTML <p> cannot hold a list or a table; the browser would
            # close it early and leave the rest outside
            blocky = any(isinstance(d.tag, str) and d.tag in _BLOCK_LEVEL for d in el.iterdescendants())
            return self.wrapped("div", el, "p") if blocky else self.wrapped("p", el)
        if tag in _INLINE:
            return self.wrapped(_INLINE[tag], el, pre=pre)
        if tag in _SPANS:
            return self.wrapped("span", el, _SPANS[tag], pre)
        if tag in _BLOCKS:
            return self.wrapped("div", el, _BLOCKS[tag])
        if tag == "DL":
            return self.wrapped("dl", el)
        if tag == "DD":
            # one <LA> per list paragraph; a lone one needs no wrapper
            las = [c for c in el if c.tag == "LA"]
            if len(las) == 1 and len(el) == 1 and not (el.text or "").strip():
                return self.wrapped("dd", las[0])
            return self.wrapped("dd", el)
        if tag == "pre":
            return self.wrapped("pre", el, pre=True)
        if tag == "table":
            return self.table(el)
        if tag == "FnR":
            return f'<sup class="fn">{_esc(self.marks.get(el.get("ID", ""), "*"))}</sup>'
        if tag == "Footnotes":
            return self.wrapped("div", el, "fns")
        if tag == "Footnote":
            inner = _EDGE_BREAKS.sub("", self.children(el))
            return f'<div class="fn"><sup>{_esc(self._mark(el))}</sup> {inner}</div>' if inner else ""
        if tag in ("IMG", "FILE"):
            # the pictures and PDFs live in the law's zip and are not shipped;
            # the reader links to the official page instead
            what = "Abbildung" if tag == "IMG" else "Dokument"
            title = (el.get("title") or "").strip() if tag == "IMG" else ""
            label = f"{what}: {title}" if title else what
            return f'<span class="img">[{_esc(label)} – siehe Original]</span>'
        if tag == "Split":
            return " "
        # Content, noindex, F, FnArea, Revision, … and whatever GII invents
        # next: keep the text, drop the tag
        return self.children(el, pre)

    def table(self, el: etree._Element) -> str:
        """CALS table → HTML table. Spans come from column names and `morerows`."""
        body: list[str] = []
        for group in el.findall("tgroup"):  # direct children only: a cell may hold a table of its own
            columns = {
                spec.get("colname"): i
                for i, spec in enumerate(group.findall("colspec"))
                if spec.get("colname")
            }
            for section in group:
                if section.tag not in ("thead", "tbody", "tfoot"):
                    continue
                cell = "th" if section.tag == "thead" else "td"
                rows = "".join(self.row(row, cell, columns) for row in section.findall("row"))
                if rows:
                    body.append(f"<{section.tag}>{rows}</{section.tag}>")
        if not body:
            return ""
        # frame="none" marks a table used for layout (forms, two-column lists)
        cls = ' class="n"' if el.get("frame") == "none" else ""
        return f'<div class="tw"><table{cls}>{"".join(body)}</table></div>'

    def row(self, row: etree._Element, cell: str, columns: dict) -> str:
        cells = []
        for entry in row.findall("entry"):
            attrs = ""
            first = columns.get(entry.get("namest") or "")
            last = columns.get(entry.get("nameend") or "")
            if first is not None and last is not None and last > first:
                attrs += f' colspan="{last - first + 1}"'
            more = entry.get("morerows", "")
            if more.isdigit() and int(more) > 0:
                attrs += f' rowspan="{int(more) + 1}"'
            if entry.get("align") in _ALIGN:
                attrs += f' class="{_ALIGN[entry.get("align")]}"'
            cells.append(f"<{cell}{attrs}>{_EDGE_BREAKS.sub('', self.children(entry))}</{cell}>")
        return f"<tr>{''.join(cells)}</tr>" if cells else ""


def render_text(text_xml: str | None) -> str:
    """One norm's GII markup as HTML. Unparseable input yields its plain text."""
    if not text_xml or not text_xml.strip():
        return ""
    try:
        root = etree.fromstring(f"<r>{text_xml}</r>".encode("utf-8"), parser=_PARSER)
    except etree.XMLSyntaxError:
        root = None
    if root is None:
        return f"<p>{_esc(re.sub(r'<[^>]*>', ' ', text_xml))}</p>"
    out = _Renderer(root).children(root)
    # GII pads with runs of line breaks; two in a row is the most a reader needs
    out = re.sub(r"(?:<br>\s*){3,}", "<br><br>", out)
    return out.strip()


def law_text(law: dict, jurisdiction: str, source_url: str | None = None) -> dict:
    """The reader's document for one parsed law (a build/laws_parsed JSON).

    `norms` keeps the order of the law. A division heading has a `level`
    (1 = outermost) and no text; everything else has `html`, and usually a
    `label` ("§ 1") and a `title`. Norms with nothing to show are left out.
    """
    norms: list[dict] = []
    current_division = None  # kennzahl of the division heading emitted last
    for norm in law.get("norms", []):
        division = norm.get("gliederung") or {}
        number = division.get("kennzahl")
        # "-" is GII's filler for "no division" (front matter of article laws)
        division_label = division.get("bez") if division.get("bez") != "-" else None
        heading = {"level": max(1, len(number or "") // 3)}
        if division_label:
            heading["label"] = _WS.sub(" ", division_label).strip()
        if division.get("titel"):
            heading["title"] = _WS.sub(" ", division["titel"]).strip()
        has_heading = len(heading) > 1

        if division and not norm.get("enbez"):
            # a norm that only opens a division; it rarely has text of its own
            entry: dict = heading if has_heading else {}
            label = title = None
            if has_heading:
                current_division = number
        else:
            # In article laws every § repeats the article it belongs to
            # ("Art 2" on § 1 and on § 2): show it once, where it begins.
            if has_heading and number != current_division:
                norms.append(heading)
                current_division = number
            entry = {}
            label, title = norm.get("enbez"), norm.get("titel")
        if label:
            # "(XXXX) §§ 3 bis 6": GII's marker for a repealed range
            entry["label"] = _REPEALED_MARK.sub("", _WS.sub(" ", label).strip())
        if title:
            entry["title"] = _WS.sub(" ", title).strip()
        text = render_text(norm.get("text_xml"))
        if text:
            entry["html"] = text
        if entry.get("label") or entry.get("title") or text:
            norms.append(entry)

    out = {"jurisdiction": jurisdiction, "slug": law.get("slug")}
    if source_url:
        out["source"] = source_url
    out["norms"] = norms
    return out


def _render_file(job: tuple[str, str, str, str | None]) -> str | None:
    """Worker: one parsed law → its text file. Returns an error text, or None."""
    src, dst, jurisdiction, url_pattern = job
    try:
        law = json.loads(Path(src).read_text(encoding="utf-8"))
        slug = law.get("slug") or Path(src).stem
        law["slug"] = slug
        source = url_pattern.format(slug=slug) if url_pattern else None
        doc = law_text(law, jurisdiction, source)
        Path(dst).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return None
    except Exception as exc:  # one broken law must not stop the other six thousand
        return f"{type(exc).__name__}: {exc}"


def render_law_files(
    paths: list,
    out_dir: Path,
    jurisdiction: str,
    url_pattern: str | None = None,
    workers: int = 1,
) -> list[tuple[str, str]]:
    """Write `<out_dir>/<slug>.json` for every parsed law in `paths`.

    Returns [(file name, error)] for the laws that failed. The laws are
    independent of each other, so they are spread over worker processes.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs = [(str(p), str(out_dir / Path(p).name), jurisdiction, url_pattern) for p in paths]
    if workers <= 1 or len(jobs) < 2:
        results = [_render_file(job) for job in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(_render_file, jobs, chunksize=64))
    return [(Path(job[0]).name, error) for job, error in zip(jobs, results) if error]
