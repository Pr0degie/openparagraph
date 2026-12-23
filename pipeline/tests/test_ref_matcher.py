import json

import pytest

from src.ref_matcher import (
    build_edges_and_resolver,
    build_index,
    extract_law_refs,
    find_refs,
    is_abbreviation,
    laws_for_index,
    match_law_files,
    name_variants,
    normalize_sgb,
    split_year,
    stem,
    strip_tags,
)

LAWS = {
    "bgb": {"jurabk": "BGB", "names": ["Bürgerliches Gesetzbuch"]},
    "bgbeg": {"jurabk": "BGBEG", "names": ["Einführungsgesetz zum Bürgerlichen Gesetzbuche"]},
    "gg": {"jurabk": "GG", "names": ["Grundgesetz für die Bundesrepublik Deutschland"]},
    "zpo": {"jurabk": "ZPO", "names": ["Zivilprozessordnung"]},
    "sgb_5": {
        "jurabk": "SGB 5",
        "names": ["Sozialgesetzbuch (SGB) Fünftes Buch (V) - Gesetzliche Krankenversicherung -"],
    },
    "aufenthg_2004": {
        "jurabk": "AufenthG 2004",
        "names": [
            "Gesetz über den Aufenthalt, die Erwerbstätigkeit und die Integration von "
            "Ausländern im Bundesgebiet (Aufenthaltsgesetz - AufenthG)",
            "Aufenthaltsgesetz",
        ],
    },
    "bbg": {"jurabk": "BBG", "names": ["Bundesbeamtengesetz"], "year": 1953},
    "bbg_2009": {"jurabk": "BBG 2009", "names": ["Bundesbeamtengesetz"], "year": 2009},
    "kostv": {"jurabk": "KostV", "names": ["Verordnung"]},
    "frv": {
        "jurabk": "AuslWBGDV 4",
        "names": ["Vierte Durchführungsverordnung zum Bereinigungsgesetz (Frankreich)"],
    },
}


@pytest.fixture(scope="module")
def index():
    return build_index(LAWS)


def targets(text, index):
    return [slug for slug, _ in find_refs(text, index)]


# ── stem ──────────────────────────────────────────────────────────────────────

def test_stem_unifies_declined_adjective():
    assert stem("Bürgerliches") == stem("Bürgerlichen") == stem("Bürgerliche")

def test_stem_unifies_genitive_forms():
    assert stem("Gesetzbuch") == stem("Gesetzbuchs") == stem("Gesetzbuches") == stem("Gesetzbuche")

def test_stem_old_and_new_spelling():
    assert stem("Zivilprozeßordnung") == stem("Zivilprozessordnung")

def test_stem_leaves_short_words_alone():
    assert stem("des") == "des"
    assert stem("über") == "über"


# ── helpers ───────────────────────────────────────────────────────────────────

def test_strip_tags():
    assert strip_tags("<P>§ 1 <B>BGB</B></P>") == "§ 1 BGB"

def test_is_abbreviation_accepts_two_letter():
    assert is_abbreviation("GG")

def test_is_abbreviation_accepts_mixed_case():
    assert is_abbreviation("StGB") and is_abbreviation("BBiG")

def test_is_abbreviation_rejects_plain_word():
    assert not is_abbreviation("Bek")

def test_is_abbreviation_rejects_roman_numeral():
    assert not is_abbreviation("IV")

def test_is_abbreviation_rejects_announcement_ids():
    assert not is_abbreviation("§77Abs3/§54Abs3SGB9Bek")

def test_split_year():
    assert split_year("BBG 2009") == ("BBG", 2009)
    assert split_year("BGB") == ("BGB", 0)

def test_normalize_sgb_ordinal_and_roman():
    assert "SGB 5" in normalize_sgb("§ 31 des Fünften Buches Sozialgesetzbuch")
    assert normalize_sgb("nach SGB XII") == "nach SGB 12"

def test_name_variants_trailing_short_name():
    names = name_variants(LAWS["aufenthg_2004"]["names"][0])
    assert "Aufenthaltsgesetz" in names
    assert "AufenthG" not in names

def test_name_variants_grundgesetz_short_form():
    assert "Grundgesetz" in name_variants("Grundgesetz für die Bundesrepublik Deutschland")

def test_name_variants_ignores_mid_title_parenthetical():
    names = name_variants("Gesetz über bakteriologische (biologische) Waffen")
    assert names == ["Gesetz über bakteriologische Waffen"]


# ── find_refs: the cases the old resolver lost ────────────────────────────────

def test_two_letter_abbreviation(index):
    assert targets("Artikel 3 GG bleibt unberührt", index) == ["gg"]

def test_grundgesetz_genitive(index):
    assert targets("im Sinne des Artikels 116 des Grundgesetzes", index) == ["gg"]

def test_declined_title(index):
    assert targets("§ 126b des Bürgerlichen Gesetzbuchs", index) == ["bgb"]

def test_abbreviation(index):
    assert targets("gemäß § 433 BGB", index) == ["bgb"]

def test_longest_match_prefers_einfuehrungsgesetz(index):
    text = "Artikel 229 des Einführungsgesetzes zum Bürgerlichen Gesetzbuche"
    assert targets(text, index) == ["bgbeg"]

def test_sgb_book_by_ordinal(index):
    assert targets("§ 31 Abs. 4 des Fünften Buches Sozialgesetzbuch", index) == ["sgb_5"]

def test_sgb_book_by_roman_numeral(index):
    assert targets("Leistungen nach dem SGB V", index) == ["sgb_5"]

def test_old_spelling_matches(index):
    assert targets("§ 383 der Zivilprozeßordnung", index) == ["zpo"]

def test_short_name_from_parenthetical(index):
    assert targets("§ 4 des Aufenthaltsgesetzes", index) == ["aufenthg_2004"]

def test_year_versioned_abbreviation_without_year(index):
    assert targets("nach AufenthG zulässig", index) == ["aufenthg_2004"]

def test_bare_abbreviation_means_newest_version(index):
    assert targets("§ 7 BBG", index) == ["bbg_2009"]

def test_title_shared_by_two_versions_means_the_newest(index):
    # BBG (1953) and BBG 2009 are versions of one law: the title means the
    # newest, like the bare abbreviation. (Laws that merely share a name stay
    # unmatched — see the Parteiengesetz test below.)
    assert targets("nach dem Bundesbeamtengesetz", index) == ["bbg_2009"]

def test_abbreviation_is_case_sensitive(index):
    assert targets("das gg ist klein geschrieben", index) == []

def test_generic_single_word_title_is_not_a_key(index):
    assert targets("Diese Verordnung tritt in Kraft", index) == []

def test_mid_title_parenthetical_is_not_a_key(index):
    assert targets("der Botschafter in Frankreich", index) == []

def test_roman_numeral_alone_is_not_a_reference(index):
    assert targets("Anlage V Regel 11", index) == []

def test_several_refs_in_order(index):
    text = "§ 1 BGB, Artikel 1 GG und § 2 der Zivilprozessordnung"
    assert targets(text, index) == ["bgb", "gg", "zpo"]

def test_matched_text_is_returned(index):
    assert find_refs("§ 1 des Bürgerlichen Gesetzbuchs gilt", index) == [
        ("bgb", "Bürgerlichen Gesetzbuchs")
    ]


# ── extract_law_refs ──────────────────────────────────────────────────────────

def test_extract_counts_and_spans(index):
    refs = extract_law_refs("zpo", ["§ 1 BGB und § 2 BGB", "des Bürgerlichen Gesetzbuchs"], index)
    assert refs == [{
        "source_slug": "zpo",
        "target_slug": "bgb",
        "count": 3,
        "spans": ["BGB", "Bürgerlichen Gesetzbuchs"],
    }]

def test_extract_skips_self_reference(index):
    assert extract_law_refs("bgb", ["§ 1 BGB"], index) == []

def test_extract_does_not_match_across_norms(index):
    assert extract_law_refs("zpo", ["des Bürgerlichen", "Gesetzbuchs"], index) == []

def test_extract_ignores_empty_norms(index):
    assert extract_law_refs("zpo", ["", None], index) == []


# ── stage glue ────────────────────────────────────────────────────────────────

SLUG_TABLE = {
    "bgb": {"jurabk": "BGB", "langue": "Bürgerliches Gesetzbuch",
            "ausfertigung_datum": "1896-08-18"},
    "zpo": {"jurabk": "ZPO", "langue": "Zivilprozessordnung", "ausfertigung_datum": None},
    "nojur": {"jurabk": None, "langue": "Testgesetz ohne Abkürzung"},
}

def test_laws_for_index_shapes_input():
    laws = laws_for_index(SLUG_TABLE, {"bgb": {"title": "BGB-Kurztitel"}})
    assert laws["bgb"] == {
        "jurabk": "BGB",
        "abbrs": [None],
        "names": ["Bürgerliches Gesetzbuch", None, "BGB-Kurztitel"],
        "year": 1896,
    }
    assert laws["zpo"]["year"] == 0

def test_build_index_tolerates_missing_fields():
    idx = build_index(laws_for_index(SLUG_TABLE, {}))
    assert [s for s, _ in find_refs("das Testgesetz ohne Abkürzung", idx)] == ["nojur"]

def test_edges_have_schema_and_count():
    refs = [{"source_slug": "zpo", "target_slug": "bgb", "count": 4, "spans": ["BGB"]}]
    edges, _, stats = build_edges_and_resolver(refs, SLUG_TABLE, "de-bund")
    assert edges == [{
        "source": "de-bund/ZPO", "target": "de-bund/BGB", "type": "explicit",
        "weight": 1.0, "count": 4, "valid_from": None, "valid_to": None,
    }]
    assert stats["unique_edges"] == 1 and stats["mentions"] == 4

def test_edges_fall_back_to_slug_without_jurabk():
    refs = [{"source_slug": "nojur", "target_slug": "bgb", "count": 1, "spans": []}]
    edges, _, _ = build_edges_and_resolver(refs, SLUG_TABLE, "de-bund")
    assert edges[0]["source"] == "de-bund/nojur"

def test_edges_deduplicated_and_no_self_loops():
    refs = [
        {"source_slug": "zpo", "target_slug": "bgb", "count": 1, "spans": []},
        {"source_slug": "zpo", "target_slug": "bgb", "count": 1, "spans": []},
        {"source_slug": "bgb", "target_slug": "bgb", "count": 1, "spans": []},
    ]
    edges, _, _ = build_edges_and_resolver(refs, SLUG_TABLE, "de-bund")
    assert len(edges) == 1

def test_resolver_maps_lowercased_span():
    refs = [{"source_slug": "zpo", "target_slug": "bgb", "count": 1,
             "spans": ["Bürgerlichen Gesetzbuchs"]}]
    _, resolver, _ = build_edges_and_resolver(refs, SLUG_TABLE, "de-bund")
    assert resolver == {"bürgerlichen gesetzbuchs": "de-bund/BGB"}

def test_resolver_drops_span_with_two_targets():
    refs = [
        {"source_slug": "zpo", "target_slug": "bgb", "count": 1, "spans": ["Gesetzbuch"]},
        {"source_slug": "bgb", "target_slug": "zpo", "count": 1, "spans": ["Gesetzbuch"]},
    ]
    _, resolver, _ = build_edges_and_resolver(refs, SLUG_TABLE, "de-bund")
    assert resolver == {}

def test_output_is_deterministic():
    refs = [
        {"source_slug": "zpo", "target_slug": "bgb", "count": 1, "spans": ["BGB"]},
        {"source_slug": "bgb", "target_slug": "zpo", "count": 2, "spans": ["ZPO"]},
    ]
    assert build_edges_and_resolver(refs, SLUG_TABLE, "de-bund") == \
        build_edges_and_resolver(list(reversed(refs)), SLUG_TABLE, "de-bund")


# ── short title and official abbreviation from the GII header ────────────────

GII_TABLE = {
    "aufenthg_2004": {
        "jurabk": "AufenthG 2004",
        "amtabk": "AufenthG",
        "langue": "Gesetz über den Aufenthalt, die Erwerbstätigkeit und die Integration "
                  "von Ausländern im Bundesgebiet",
        "kurzue": "Aufenthaltsgesetz",
        "ausfertigung_datum": "2004-07-30",
    },
    "kwg": {"jurabk": "KredWG", "amtabk": "KWG", "langue": "Gesetz über das Kreditwesen",
            "kurzue": "Kreditwesengesetz", "ausfertigung_datum": "1961-07-10"},
    "zpo": {"jurabk": "ZPO", "langue": "Zivilprozessordnung"},
}

def test_kurzue_is_matched():
    idx = build_index(laws_for_index(GII_TABLE, {}))
    assert [s for s, _ in find_refs("nach § 4 des Aufenthaltsgesetzes", idx)] == ["aufenthg_2004"]

def test_amtabk_is_matched_when_it_differs_from_jurabk():
    idx = build_index(laws_for_index(GII_TABLE, {}))
    assert [s for s, _ in find_refs("§ 1 KWG und § 2 KredWG", idx)] == ["kwg", "kwg"]

def test_missing_kurzue_and_amtabk_are_fine():
    idx = build_index(laws_for_index(GII_TABLE, {}))
    assert [s for s, _ in find_refs("§ 3 ZPO", idx)] == ["zpo"]


# ── a title that starts with an authority, not with the law's name ───────────

# Real kurzue of bmvg-arbschganwv. Reading the part before the dash as the name
# made 254 laws that merely mention the ministry "cite" this regulation.
BMVG_KURZUE = "Bundesministerium der Verteidigung -\nArbeitsschutzgesetzanwendungsverordnung"

def test_authority_before_a_dash_is_not_a_law_name():
    assert name_variants(BMVG_KURZUE) == [
        "Bundesministerium der Verteidigung - Arbeitsschutzgesetzanwendungsverordnung"
    ]

def test_mentioning_the_ministry_is_not_a_reference():
    idx = build_index({"bmvg-arbschganwv": {"jurabk": "BMVg-ArbSchGAnwV", "names": [BMVG_KURZUE]}})
    assert find_refs("Das Bundesministerium der Verteidigung wird ermächtigt", idx) == []

def test_law_name_before_a_dash_is_still_the_name():
    title = "Sozialgesetzbuch (SGB) Sechstes Buch (VI) - Gesetzliche Rentenversicherung -"
    assert name_variants(title) == ["Sozialgesetzbuch Sechstes Buch"]
    # genitive in the head ("Vertrages") must not hide that it is a name
    assert name_variants("Vereinbarung zur Auslegung des Vertrages - Einigungsvertrag") == [
        "Vereinbarung zur Auslegung des Vertrages"
    ]


# ── a name several laws carry: the law's own title beats a parenthetical ─────

# Real headers. The implementing regulation names the law it implements in a
# trailing parenthetical; that must not make "Vereinsgesetz" ambiguous.
VEREIN = {
    "vereinsg": {"jurabk": "VereinsG", "names": [
        "Gesetz zur Regelung des öffentlichen Vereinsrechts", "Vereinsgesetz"]},
    "vereinsgdv": {"jurabk": "VereinsGDV", "names": [
        "Verordnung zur Durchführung des Gesetzes zur Regelung des öffentlichen\nVereinsrechts (Vereinsgesetz)"]},
}

def test_own_short_title_beats_another_laws_parenthetical():
    idx = build_index(VEREIN)
    assert [s for s, _ in find_refs("nach § 3 des Vereinsgesetzes", idx)] == ["vereinsg"]

def test_two_laws_with_the_same_own_short_title_stay_ambiguous():
    # PartG (1967) and PartG DDR (1990) both carry the short title "Parteiengesetz"
    idx = build_index({
        "partg": {"jurabk": "PartG", "names": ["Gesetz über die politischen Parteien", "Parteiengesetz"]},
        "partg_ddr": {"jurabk": "PartG DDR", "names": [
            "Gesetz über Parteien und andere politische Vereinigungen", "Parteiengesetz"]},
    })
    assert find_refs("nach dem Parteiengesetz", idx) == []

def test_name_only_in_parentheticals_of_several_laws_stays_ambiguous():
    idx = build_index({
        "a": {"jurabk": "FinVermStVtr", "names": ["Staatsvertrag über die Aufteilung (Finanzvermögen-Staatsvertrag)"]},
        "b": {"jurabk": "FinVermStVtrG", "names": ["Gesetz zu dem Staatsvertrag (Finanzvermögen-Staatsvertrag)"]},
    })
    assert find_refs("nach dem Finanzvermögen-Staatsvertrag", idx) == []


# ── versions of one law that share a name: the newest is meant ───────────────

def test_newest_version_of_a_law_gets_the_shared_name():
    # real case: both are titled "Allgemeines Eisenbahngesetz"
    idx = build_index({
        "aeg": {"jurabk": "AEG", "names": ["Allgemeines Eisenbahngesetz"], "year": 1951},
        "aeg_1994": {"jurabk": "AEG 1994", "names": ["Allgemeines Eisenbahngesetz"]},
    })
    assert [s for s, _ in find_refs("nach § 5 des Allgemeinen Eisenbahngesetzes", idx)] == ["aeg_1994"]

def test_yearly_announcements_are_not_versions_of_one_law():
    title = "Bekanntmachung zur Fortschreibung der Höhe der Mindestvergütung nach dem Berufsbildungsgesetz"
    idx = build_index({
        "bek_2026": {"jurabk": "BBiMindVergFBek 2026", "names": [title]},
        "bek_2027": {"jurabk": "BBiMindVergFBek 2027", "names": [title]},
    })
    assert find_refs("die " + title, idx) == []

def test_same_year_versions_stay_ambiguous():
    idx = build_index({
        "a": {"jurabk": "XyzG", "names": ["Beispielverwaltungsgesetz"], "year": 2001},
        "b": {"jurabk": "XyzG 2001", "names": ["Beispielverwaltungsgesetz"]},
    })
    assert find_refs("nach dem Beispielverwaltungsgesetz", idx) == []


# ── stage 07 on several cores ────────────────────────────────────────────────

def _write_laws(tmp_path):
    laws = {
        "zpo": ["Nach § 1 des Bürgerlichen Gesetzbuchs und Artikel 3 des Grundgesetzes."],
        "bgb": ["Die Zivilprozessordnung bleibt unberührt.", "<P>§ 2 ZPO, § 5 SGB V</P>"],
        "gg": ["Kein Verweis."],
    }
    paths = []
    for slug, norms in laws.items():
        path = tmp_path / f"{slug}.json"
        path.write_text(json.dumps({"norms": [{"text_xml": t} for t in norms]}), encoding="utf-8")
        paths.append(path)
    broken = tmp_path / "kaputt.json"
    broken.write_text("{ not json", encoding="utf-8")
    return sorted(paths + [broken], key=lambda p: p.name)


def test_match_law_files_reports_unreadable_files_and_goes_on(tmp_path, index):
    refs, unreadable = match_law_files(_write_laws(tmp_path), index)
    assert [name for name, _ in unreadable] == ["kaputt.json"]
    assert {(r["source_slug"], r["target_slug"]) for r in refs} == {
        ("bgb", "zpo"), ("bgb", "sgb_5"), ("zpo", "bgb"), ("zpo", "gg"),
    }


def test_match_law_files_gives_the_same_on_several_cores(tmp_path, index):
    paths = _write_laws(tmp_path)
    assert match_law_files(paths, index, workers=2) == match_law_files(paths, index, workers=1)
