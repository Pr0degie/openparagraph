"""Unit tests for the law-text renderer (src/text_renderer.py).

The snippets are real GII markup, shortened: 1-DM-GoldmünzG § 4 (list),
SGB9 Bek (table), ÄApprO (footnotes, comment), BGB (division heading).
"""
import json

from src.gii_parser import parse_law
from src.law_serializer import law_to_dict
from src.text_renderer import law_text, render_law_files, render_text


def test_paragraphs():
    xml = "<Content><P>(1) Wer sich an einem Orte niederlässt.</P><P>(2) Der Wohnsitz kann bestehen.</P></Content>"
    assert render_text(xml) == "<p>(1) Wer sich an einem Orte niederlässt.</p><p>(2) Der Wohnsitz kann bestehen.</p>"


def test_empty_text_renders_nothing():
    assert render_text(None) == ""
    assert render_text("<Content><P/></Content>") == ""
    assert render_text("<Content><P> <BR/> </P></Content>") == ""


def test_numbered_list_keeps_its_marks_and_leaves_the_paragraph():
    xml = (
        '<Content><P>(2) Der Erfüllung dienen insbesondere: <DL Font="normal" Type="arabic">'
        '<DT>1.</DT><DD Font="normal"><LA Size="normal">die Durchführung von Forschungsprojekten;</LA></DD> '
        '<DT>2.</DT><DD Font="normal"><LA Size="normal">die Gewährung von Stipendien.</LA></DD> </DL></P></Content>'
    )
    out = render_text(xml)
    # a <p> cannot hold a <dl>: the browser would close it early
    assert out.startswith('<div class="p">(2) Der Erfüllung dienen insbesondere: <dl>')
    assert "<dt>1.</dt><dd>die Durchführung von Forschungsprojekten;</dd>" in out
    assert "<dt>2.</dt><dd>die Gewährung von Stipendien.</dd>" in out
    assert "LA" not in out and "Font" not in out


def test_table_with_header_and_spans():
    xml = (
        '<table colsep="1" frame="topbot"><tgroup cols="3">'
        '<colspec colname="col1"/><colspec colname="col2"/><colspec colname="col3"/>'
        '<thead valign="bottom"><row><entry colname="col1">bisheriger Satz</entry>'
        '<entry namest="col2" nameend="col3">neuer Satz</entry></row></thead>'
        '<tbody><row><entry colname="col1" morerows="1">115 Euro</entry>'
        '<entry colname="col2" align="right">125 Euro</entry><entry colname="col3"/></row></tbody>'
        "</tgroup></table>"
    )
    out = render_text(xml)
    assert out.startswith('<div class="tw"><table><thead><tr><th>bisheriger Satz</th>')
    assert '<th colspan="2">neuer Satz</th>' in out
    assert '<td rowspan="2">115 Euro</td>' in out
    assert '<td class="r">125 Euro</td><td></td>' in out
    assert "colspec" not in out


def test_layout_table_is_marked():
    xml = '<table frame="none"><tgroup cols="1"><tbody><row><entry>Ort, Datum</entry></row></tbody></tgroup></table>'
    assert '<table class="n">' in render_text(xml)


def test_footnote_reference_shows_the_mark():
    xml = (
        '<Content><P>bestanden.<FnR ID="F1"/></P></Content>'
        '<Footnotes><Footnote FnZ="1" ID="F1" Postfix=")">Soweit keine Gesamtnote gebildet wird.</Footnote></Footnotes>'
    )
    out = render_text(xml)
    assert 'bestanden.<sup class="fn">1)</sup>' in out
    assert '<div class="fns"><div class="fn"><sup>1)</sup> Soweit keine Gesamtnote gebildet wird.</div></div>' in out


def test_text_is_escaped_and_source_markup_never_passes_through():
    xml = '<Content><P>a &lt; b &amp; c <script>alert(1)</script><IMG SRC="x.jpg" onerror="evil()" title="Formel"/></P></Content>'
    out = render_text(xml)
    assert "a &lt; b &amp; c alert(1)" in out
    assert "<script" not in out and "onerror" not in out and "x.jpg" not in out
    assert "[Abbildung: Formel – siehe Original]" in out


def test_unknown_tags_keep_their_text():
    xml = "<Content><P><noindex><kommentar typ=\"Fundstelle\">(Fundstelle: BGBl. I 2012, 1546)</kommentar></noindex> <Neu>bleibt</Neu></P></Content>"
    assert render_text(xml) == '<p><span class="k">(Fundstelle: BGBl. I 2012, 1546)</span> bleibt</p>'


def test_preformatted_text_keeps_its_line_breaks():
    xml = '<pre xml:space="preserve">Zeile 1<BR/>   eingerückt</pre>'
    assert render_text(xml) == "<pre>Zeile 1\n   eingerückt</pre>"


def test_padding_line_breaks_are_dropped():
    xml = '<TOC><Ident Class="S5">Buch 1<BR/><BR/></Ident><Title Class="S5">Allgemeiner Teil<BR/><BR/><BR/></Title></TOC>'
    assert render_text(xml) == '<div class="toc"><div class="ti">Buch 1</div><div class="tt">Allgemeiner Teil</div></div>'


LAW_XML = """<dokumente><norm><metadaten><jurabk>BGB</jurabk><langue>Bürgerliches Gesetzbuch</langue></metadaten></norm>
<norm><metadaten><jurabk>BGB</jurabk><gliederungseinheit><gliederungskennzahl>010010</gliederungskennzahl>
<gliederungsbez>Abschnitt 1</gliederungsbez><gliederungstitel>Personen<BR/>(Zu Buch 1)</gliederungstitel>
</gliederungseinheit></metadaten><textdaten><text format="XML"><Content><P/></Content></text></textdaten></norm>
<norm><metadaten><jurabk>BGB</jurabk><enbez>§ 1</enbez><titel>Beginn der Rechtsfähigkeit</titel></metadaten>
<textdaten><text format="XML"><Content><P>Die Rechtsfähigkeit beginnt mit der Geburt.</P></Content></text></textdaten></norm>
<norm><metadaten><jurabk>BGB</jurabk><enbez>(XXXX) §§ 3 bis 6</enbez><titel>(weggefallen)</titel></metadaten>
<textdaten><text format="XML"><Content><P/></Content></text></textdaten></norm>
<norm><metadaten><jurabk>BGB</jurabk></metadaten><textdaten><text format="XML"><Content><P/></Content></text></textdaten></norm>
</dokumente>""".encode("utf-8")


def _parsed() -> dict:
    return law_to_dict("bgb", parse_law(LAW_XML, source="bgb"))


def test_parser_keeps_division_headings():
    norms = _parsed()["norms"]
    assert norms[0]["gliederung"] == {"kennzahl": "010010", "bez": "Abschnitt 1", "titel": "Personen (Zu Buch 1)"}
    assert norms[1]["gliederung"] is None


def test_law_text_document():
    doc = law_text(_parsed(), "de-bund", "https://example.org/bgb/")
    assert doc["jurisdiction"] == "de-bund"
    assert doc["slug"] == "bgb"
    assert doc["source"] == "https://example.org/bgb/"
    assert doc["norms"] == [
        {"level": 2, "label": "Abschnitt 1", "title": "Personen (Zu Buch 1)"},
        {"label": "§ 1", "title": "Beginn der Rechtsfähigkeit", "html": "<p>Die Rechtsfähigkeit beginnt mit der Geburt.</p>"},
        {"label": "§§ 3 bis 6", "title": "(weggefallen)"},
        # the last norm has neither a name nor text and is left out
    ]


def test_article_repeated_on_every_paragraph_is_shown_once():
    # ArztWohnortG: both §§ of Art 2 carry the article; the front matter carries GII's "-" filler
    art2 = {"kennzahl": "020", "bez": "Art 2", "titel": None}
    law = {
        "slug": "arztwohnortg",
        "norms": [
            {"enbez": "Eingangsformel", "titel": None, "text_xml": "<P>Der Bundestag hat beschlossen:</P>",
             "gliederung": {"kennzahl": "000", "bez": "-", "titel": None}},
            {"enbez": "§ 1", "titel": None, "text_xml": "<P>Erster.</P>", "gliederung": art2},
            {"enbez": "§ 2", "titel": None, "text_xml": "<P>Zweiter.</P>", "gliederung": art2},
        ],
    }
    assert law_text(law, "de-bund")["norms"] == [
        {"label": "Eingangsformel", "html": "<p>Der Bundestag hat beschlossen:</p>"},
        {"level": 1, "label": "Art 2"},
        {"label": "§ 1", "html": "<p>Erster.</p>"},
        {"label": "§ 2", "html": "<p>Zweiter.</p>"},
    ]


def test_render_law_files_writes_one_file_per_law(tmp_path):
    src = tmp_path / "parsed"
    src.mkdir()
    (src / "bgb.json").write_text(json.dumps(_parsed(), ensure_ascii=False), encoding="utf-8")
    (src / "kaputt.json").write_text("{not json", encoding="utf-8")
    out = tmp_path / "laws"

    failed = render_law_files(sorted(src.glob("*.json")), out, "de-bund", "https://example.org/{slug}/")

    assert [name for name, _ in failed] == ["kaputt.json"]
    doc = json.loads((out / "bgb.json").read_text(encoding="utf-8"))
    assert doc["source"] == "https://example.org/bgb/"
    assert len(doc["norms"]) == 3
    assert not (out / "kaputt.json").exists()
