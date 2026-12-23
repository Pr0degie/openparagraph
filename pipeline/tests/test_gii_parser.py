"""Unit tests for the GII XML parser (src/gii_parser.py)."""

from pathlib import Path


from src.gii_parser import parse_law, Law

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


class TestParseWellFormedLaw:
    def setup_method(self):
        self.law = parse_law(load_fixture("sample_law.xml"), source="sample_law.xml")

    def test_returns_law_instance(self):
        assert isinstance(self.law, Law)

    def test_jurabk(self):
        assert self.law.jurabk == "TestG"

    def test_amtabk(self):
        assert self.law.amtabk == "TestG"

    def test_ausfertigung_datum(self):
        assert self.law.ausfertigung_datum == "2000-01-01"

    def test_langue(self):
        assert self.law.langue == "Testgesetz"

    def test_norm_count(self):
        # Two content norms (§ 1, § 2); header is not counted in content_norms
        assert self.law.norm_count == 2
        assert len(self.law.content_norms) == 2

    def test_first_norm_enbez(self):
        assert self.law.norms[0].enbez == "§ 1"

    def test_first_norm_titel(self):
        assert self.law.norms[0].titel == "Anwendungsbereich"

    def test_second_norm_no_titel(self):
        # § 2 has no <titel> in the fixture — must be None, not raise
        assert self.law.norms[1].titel is None

    def test_no_parse_warnings(self):
        assert self.law.parse_warnings == []

    def test_text_xml_present(self):
        assert self.law.norms[0].text_xml is not None
        assert "Testfälle" in self.law.norms[0].text_xml


class TestParseMalformedLaw:
    def setup_method(self):
        self.law = parse_law(load_fixture("malformed_law.xml"), source="malformed.xml")

    def test_returns_law_instance(self):
        # Recovery parser should salvage what it can; no exception raised
        assert isinstance(self.law, Law)

    def test_jurabk_recovered(self):
        # Even with broken XML, recovery parser should find <jurabk>
        assert self.law.jurabk == "MalG"

    def test_warning_emitted(self):
        # Parser must log the malformed condition
        assert any("recovered" in w.lower() or "syntax" in w.lower()
                   for w in self.law.parse_warnings)


class TestParseNoLangue:
    def setup_method(self):
        self.law = parse_law(load_fixture("no_langue.xml"), source="no_langue.xml")

    def test_langue_is_none(self):
        assert self.law.langue is None

    def test_warning_about_missing_langue(self):
        assert any("langue" in w.lower() for w in self.law.parse_warnings)

    def test_jurabk_still_present(self):
        assert self.law.jurabk == "NoLangG"

    def test_norm_count(self):
        assert self.law.norm_count == 1

    def test_ausfertigung_datum(self):
        assert self.law.ausfertigung_datum == "2010-06-15"


class TestParseEmptyInput:
    def test_completely_empty_bytes(self):
        law = parse_law(b"", source="empty")
        assert isinstance(law, Law)
        assert law.jurabk is None
        assert law.parse_warnings  # must have at least one warning

    def test_input_without_any_element(self):
        # lxml's recovering parser returns None here instead of raising
        for raw in (b"not xml at all", b"<?xml version='1.0'?>"):
            law = parse_law(raw, source="no-element")
            assert isinstance(law, Law)
            assert law.jurabk is None
            assert law.norm_count == 0
            assert law.parse_warnings

    def test_no_norms(self):
        xml = b"<dokument></dokument>"
        law = parse_law(xml, source="no-norms")
        assert law.norm_count == 0
        assert law.parse_warnings  # must warn about missing norms


def test_kurzue_is_parsed_when_present():
    xml = (
        b"<dokument><norm><metadaten><jurabk>AufenthG 2004</jurabk>"
        b"<kurzue>Aufenthaltsgesetz</kurzue><langue>Gesetz \xc3\xbcber den Aufenthalt</langue>"
        b"</metadaten></norm></dokument>"
    )
    assert parse_law(xml, source="aufenthg_2004").kurzue == "Aufenthaltsgesetz"


def test_kurzue_is_none_when_absent():
    xml = b"<dokument><norm><metadaten><jurabk>X</jurabk><langue>Y</langue></metadaten></norm></dokument>"
    assert parse_law(xml, source="x").kurzue is None


def _law_with_title(langue: str):
    xml = f"<dokument><norm><metadaten><jurabk>X</jurabk>{langue}</metadaten></norm></dokument>"
    return parse_law(xml.encode("utf-8"), source="x")


def test_title_keeps_the_text_after_a_line_break_element():
    # Münz100EuroBek 2007, as published
    law = _law_with_title(
        "<langue>Bekanntmachung<BR/> über die Ausprägung von deutschen Euro-Gedenkmünzen im "
        "Nennwert von 100 Euro (Goldmünze &quot;UNESCO Welterbe — Hansestadt Lübeck&quot;)</langue>"
    )
    assert law.langue == (
        "Bekanntmachung über die Ausprägung von deutschen Euro-Gedenkmünzen im "
        'Nennwert von 100 Euro (Goldmünze "UNESCO Welterbe — Hansestadt Lübeck")'
    )


def test_title_collapses_the_line_breaks_of_the_source():
    law = _law_with_title("<langue>Gesetz über die\n      Ausprägung einer\n Goldmünze </langue>")
    assert law.langue == "Gesetz über die Ausprägung einer Goldmünze"


def test_title_leaves_out_footnote_marks_and_the_comma_between_them():
    # ElektroStoffV, as published
    law = _law_with_title(
        "<langue>Verordnung zur Beschränkung der Verwendung gefährlicher Stoffe in Elektro- und "
        'Elektronikgeräten<FnR ID="F780609_01_BJNR111100013"/><SUP>,</SUP>'
        '<FnR ID="F780609_02_BJNR111100013"/></langue>'
    )
    assert law.langue == (
        "Verordnung zur Beschränkung der Verwendung gefährlicher Stoffe in Elektro- und "
        "Elektronikgeräten"
    )


def test_title_without_any_text_is_none():
    assert _law_with_title("<langue> \n </langue>").langue is None
