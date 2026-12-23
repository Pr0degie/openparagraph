"""Find cross-law references by matching known law names in the text (ADR 011).

Stages 07 + 08 used to run `refex` and then try to map its free-text "book"
field back to a law. That lost most references: two-letter abbreviations
("GG") were dropped, declined names ("des Bürgerlichen Gesetzbuchs") never
matched the title ("Bürgerliches Gesetzbuch"), and Sozialgesetzbuch books
("Fünftes Buch Sozialgesetzbuch") were not resolved at all.

This module turns the problem around. The corpus is closed: every possible
target is a law we already know by abbreviation and title. So we build a
dictionary of those names once and scan each law's text for them:

  * abbreviations ("BGB", "GG", "SGB 5") match case-sensitively, token for token
  * titles and short names match on crudely stemmed tokens, so every declined
    form of a name hits the same key
  * at each position the longest match wins, which is what sends
    "Einführungsgesetz zum Bürgerlichen Gesetzbuche" to BGBEG and not to BGB

Everything here is pure and deterministic; the Snakemake rules only do I/O.
"""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .graph_builder import node_id

# ── tokens and stems ──────────────────────────────────────────────────────────

_TOKEN_RE = re.compile(r"[A-Za-zÄÖÜäöüß]+|\d+")
_TAG_RE = re.compile(r"<[^>]+>")

# Inflection endings, longest first. Deliberately crude: the same function is
# applied to the dictionary and to the text, so it only has to be consistent.
_SUFFIXES = ("es", "en", "er", "em", "e", "s", "n")
_MIN_STEM = 4


def stem(token: str) -> str:
    """Lowercase a word and strip one German inflection ending.

    "Bürgerliches" / "Bürgerlichen" -> "bürgerlich"; "Gesetzbuchs" -> "gesetzbuch".
    Short words ("des", "über") are left alone so they cannot collapse.
    """
    t = token.lower().replace("ß", "ss")
    if len(t) > _MIN_STEM:
        for suffix in _SUFFIXES:
            if t.endswith(suffix) and len(t) - len(suffix) >= _MIN_STEM:
                return t[: -len(suffix)]
    return t


def strip_tags(text_xml: str) -> str:
    """Replace XML/HTML tags with spaces and collapse whitespace."""
    return re.sub(r"\s+", " ", _TAG_RE.sub(" ", text_xml)).strip()


# ── Sozialgesetzbuch books ────────────────────────────────────────────────────
# The books are cited as "Fünftes Buch Sozialgesetzbuch", "SGB V" or "SGB 5".
# All three are rewritten to "SGB 5" before tokenising — in the dictionary and
# in the text alike.

_ORDINALS = {
    "erst": 1, "zweit": 2, "dritt": 3, "viert": 4, "fünft": 5, "sechst": 6,
    "siebt": 7, "siebent": 7, "acht": 8, "neunt": 9, "zehnt": 10, "elft": 11,
    "zwölft": 12, "dreizehnt": 13, "vierzehnt": 14,
}
_ROMAN = {
    "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8,
    "IX": 9, "X": 10, "XI": 11, "XII": 12, "XIII": 13, "XIV": 14,
}
_SGB_ORDINAL_RE = re.compile(
    r"\b(" + "|".join(_ORDINALS) + r")e[sn]?\s+Buch(?:e?s)?\s+(?:des\s+)?Sozialgesetzbuch(?:e?s)?",
    re.IGNORECASE,
)
_SGB_ROMAN_RE = re.compile(
    r"\bSGB\s+(" + "|".join(sorted(_ROMAN, key=len, reverse=True)) + r")\b"
)


def normalize_sgb(text: str) -> str:
    """Rewrite every way of naming an SGB book to the form "SGB <number>"."""
    text = _SGB_ORDINAL_RE.sub(lambda m: f" SGB {_ORDINALS[m.group(1).lower()]} ", text)
    return _SGB_ROMAN_RE.sub(lambda m: f"SGB {_ROMAN[m.group(1)]}", text)


# ── which names are safe to use as keys ───────────────────────────────────────

# A one-word name is only a key if it ends like a law name ...
_LAW_SUFFIXES = (
    "gesetz", "gesetzbuch", "gesetzbuche", "ordnung", "vertrag", "abkommen",
    "übereinkommen", "statut", "satzung", "kodex", "protokoll", "konvention",
    "charta", "pakt",
)
# ... and is not one of the words that end like that but name no specific law.
_GENERIC = frozenset({
    "gesetz", "verordnung", "bekanntmachung", "anordnung", "satzung",
    "geschäftsordnung", "richtlinie", "erlass", "vertrag", "abkommen",
    "übereinkommen", "protokoll", "beschluss", "entscheidung",
    "verwaltungsvorschrift", "durchführungsverordnung", "kostenverordnung",
    "gebührenordnung", "prüfungsordnung", "ausbildungsordnung", "wahlordnung",
    "zuständigkeitsverordnung", "einführungsgesetz", "ausführungsgesetz",
    "durchführungsgesetz", "änderungsgesetz",
})
_GENERIC_STEMS = frozenset(stem(w) for w in _GENERIC)
_MIN_SINGLE_NAME = 9

_YEAR_SUFFIX_RE = re.compile(r"^(.*?)[ _](\d{4})$")
_PAREN_RE = re.compile(r"\(([^()]*)\)")


def is_abbreviation(text: str) -> bool:
    """True for strings usable as a case-sensitive abbreviation key.

    Needs two capitals ("GG", "StGB", "BBiG"), which keeps ordinary words out.
    Bare Roman numerals and § / slash constructions (announcement IDs such as
    "§77Abs3/§54Abs3SGB9Bek") are rejected.
    """
    if any(c in text for c in "§/()"):
        return False
    if text.strip() in _ROMAN:
        return False
    letters = re.sub(r"[^A-Za-zÄÖÜäöüß]", "", text)
    return len(letters) >= 2 and sum(c.isupper() for c in letters) >= 2


def looks_like_law_name(name: str) -> bool:
    """True if any word of `name` ends like a law name (…gesetz, …ordnung, …)."""
    return any(t.lower().endswith(_LAW_SUFFIXES) for t in _TOKEN_RE.findall(name))


def split_year(jurabk: str) -> tuple[str, int]:
    """Split a year-versioned abbreviation: "BBG 2009" -> ("BBG", 2009)."""
    m = _YEAR_SUFFIX_RE.match(jurabk.strip())
    return (m.group(1), int(m.group(2))) if m else (jurabk.strip(), 0)


def name_variants(title: str) -> list[str]:
    """Citable names contained in a formal title.

    "Gesetz über den Aufenthalt … im Bundesgebiet (Aufenthaltsgesetz - AufenthG)"
      -> the title without parentheticals, plus "Aufenthaltsgesetz"
    "Grundgesetz für die Bundesrepublik Deutschland"
      -> also "Grundgesetz"

    Only a *trailing* parenthetical is read as a short name; parentheticals in
    the middle of a title ("bakteriologischer (biologischer) Waffen") are prose.
    Abbreviations inside parentheticals are ignored — `jurabk` is the
    authoritative abbreviation.
    """
    own, mentioned = _split_variants(title)
    return own + mentioned


def _split_variants(title: str) -> tuple[list[str], list[str]]:
    """`name_variants` in two parts: the title itself, and names in its trailing parenthetical.

    The second part is weaker evidence. A parenthetical often names the law
    itself ("… (Aufenthaltsgesetz - AufenthG)"), but just as often another
    one: "Verordnung zur Durchführung des … Vereinsrechts (Vereinsgesetz)".
    """
    title = re.sub(r"\s+", " ", title).strip()
    if not title:
        return [], []
    base = re.sub(r"\s+", " ", _PAREN_RE.sub("", title)).strip(" -–")
    # "Sozialgesetzbuch Sechstes Buch - Gesetzliche Rentenversicherung": the part
    # before the dash is the name. In "Bundesministerium der Verteidigung -
    # Arbeitsschutzgesetzanwendungsverordnung" it is an authority; used as the
    # name, every mention of the ministry would count as a reference. Such a
    # title is only citable as a whole.
    head = re.split(r"\s+-\s+", base)[0].strip()
    # stemmed as well, so "… des Vertrages über …" still counts as a name
    if looks_like_law_name(head) or any(
        stem(t).endswith(_LAW_SUFFIXES) for t in _TOKEN_RE.findall(head)
    ):
        base = head
    names = [base] if base else []

    m = re.match(r"(.+?)\s+für die Bundesrepublik Deutschland$", base)
    if m:
        names.append(m.group(1))

    mentioned: list[str] = []
    tail = re.search(r"\(([^()]*)\)\s*$", title)
    if tail:
        for part in re.split(r"\s+[-–]\s+", tail.group(1)):
            part = part.strip()
            if (
                len(part) >= 8
                and part[0].isupper()
                and not re.search(r"\d", part)
                and looks_like_law_name(part)
            ):
                mentioned.append(part)
    return names, mentioned


def _name_key(name: str) -> tuple[str, ...] | None:
    """Stemmed token key for a title or short name; None if it is too generic."""
    tokens = [stem(t) for t in _TOKEN_RE.findall(normalize_sgb(name))]
    if not tokens:
        return None
    if len(tokens) == 1:
        only = tokens[0]
        if len(only) < _MIN_SINGLE_NAME or only in _GENERIC_STEMS or not looks_like_law_name(name):
            return None
    elif len(tokens) == 2 and all(t in _GENERIC_STEMS or len(t) <= 4 for t in tokens):
        return None
    return tuple(tokens)


# ── index ─────────────────────────────────────────────────────────────────────

Trie = dict  # nested {token: Trie}; a law slug is stored under the key None


class MatcherIndex:
    """Two tries over the known law names: abbreviations and stemmed names."""

    def __init__(self, abbr_trie: Trie, name_trie: Trie, key_count: int, ambiguous: int):
        self.abbr_trie = abbr_trie
        self.name_trie = name_trie
        self.key_count = key_count
        self.ambiguous = ambiguous


# Announcements and decrees come as a new document every year or so under one
# title ("Bekanntmachung zur Fortschreibung …", "Organisationserlass des
# Bundeskanzlers"). They share an abbreviation like versions of a law do, but a
# reference means one particular issue — the newest would be a guess.
_PERIODIC_RE = re.compile(r"^bekanntmachung|erla(ss|ß)(es)?$", re.IGNORECASE)


def _newest_version(
    slugs: list[str], base_of: dict[str, str], year: dict[str, int], name: str
) -> str | None:
    """The newest of `slugs` if they are versions of one law, else None."""
    if len({base_of[s] for s in slugs}) != 1:
        return None
    if any(_PERIODIC_RE.search(token) for token in _TOKEN_RE.findall(name)[:3]):
        return None
    newest = sorted(slugs, key=lambda s: (-year[s], s))
    return newest[0] if year[newest[0]] > year[newest[1]] else None


def build_index(laws: dict[str, dict]) -> MatcherIndex:
    """Build the matcher index from {slug: {"jurabk", "abbrs", "names", "year"}}.

    `names` is every title-like string we have for the law (formal title, short
    title, TOC title); `abbrs` are further abbreviations besides `jurabk`. `year` breaks ties between year-versioned abbreviations: when
    "BBG 1953" and "BBG 2009" both exist, a bare "BBG" means the newer one.

    A key claimed by several laws is dropped unless that tie-break settles it —
    a wrong edge is worse than a missing one. One more case is settled: if
    exactly one law carries a name as its own title or short title and the
    others only mention it in a trailing parenthetical, the name is that
    law's ("Einigungsvertrag" is the treaty, not the declaration annexed to
    it; "Vereinsgesetz" is the law, not its implementing regulation).

    And where the laws sharing a name are versions of one law — same
    abbreviation, different years, like "AEG" (1951) and "AEG 1994" — the name
    means the newest, as a bare abbreviation already does. A reference to the
    old version then lands on the new one; that is the accepted price.
    """
    abbr_claims: dict[tuple[str, ...], set[str]] = defaultdict(set)
    # key -> {slug: True if it is the law's own (short) title, False if only a parenthetical}
    name_claims: dict[tuple[str, ...], dict[str, bool]] = defaultdict(dict)
    name_text: dict[tuple[str, ...], str] = {}
    base_of: dict[str, str] = {}
    year: dict[str, int] = {}

    for slug, meta in laws.items():
        jurabk = (meta.get("jurabk") or "").strip()
        base, jur_year = split_year(jurabk) if jurabk else ("", 0)
        year[slug] = jur_year or int(meta.get("year") or 0)
        base_of[slug] = base or slug

        extra = [a.strip() for a in meta.get("abbrs") or [] if a]
        for abbr in {jurabk, base, *extra, *(split_year(a)[0] for a in extra)}:
            abbr = normalize_sgb(abbr.replace("_", " "))
            if abbr and is_abbreviation(abbr):
                abbr_claims[tuple(_TOKEN_RE.findall(abbr))].add(slug)

        for title in meta.get("names") or []:
            own, mentioned = _split_variants(title or "")
            for name, is_own in [(n, True) for n in own] + [(n, False) for n in mentioned]:
                key = _name_key(name)
                if key:
                    name_claims[key][slug] = name_claims[key].get(slug, False) or is_own
                    name_text.setdefault(key, name)

    abbr_trie: Trie = {}
    name_trie: Trie = {}
    key_count = ambiguous = 0

    def _insert(trie: Trie, key: tuple[str, ...], slug: str) -> None:
        node = trie
        for token in key:
            node = node.setdefault(token, {})
        node[None] = slug

    for key, slugs in abbr_claims.items():
        if len(slugs) == 1:
            _insert(abbr_trie, key, next(iter(slugs)))
            key_count += 1
            continue
        newest = sorted(slugs, key=lambda s: (-year[s], s))
        if year[newest[0]] > year[newest[1]]:
            _insert(abbr_trie, key, newest[0])
            key_count += 1
        else:
            ambiguous += 1

    for key, claims in name_claims.items():
        owners = [slug for slug, is_own in claims.items() if is_own]
        if len(claims) == 1:
            _insert(name_trie, key, next(iter(claims)))
            key_count += 1
        elif len(owners) == 1:
            _insert(name_trie, key, owners[0])
            key_count += 1
        elif newest := _newest_version(owners or list(claims), base_of, year, name_text[key]):
            _insert(name_trie, key, newest)
            key_count += 1
        else:
            ambiguous += 1

    return MatcherIndex(abbr_trie, name_trie, key_count, ambiguous)


# ── matching ──────────────────────────────────────────────────────────────────

def find_refs(text: str, index: MatcherIndex) -> list[tuple[str, str]]:
    """Return [(target_slug, matched_text)] for every law name found in `text`.

    Longest match wins at each position; matches never overlap.
    """
    text = normalize_sgb(text)
    spans = [(m.group(), m.start(), m.end()) for m in _TOKEN_RE.finditer(text)]
    raw = [s[0] for s in spans]
    stems = [stem(t) for t in raw]
    n = len(spans)

    found: list[tuple[str, str]] = []
    pos = 0
    while pos < n:
        best_end, best_slug = -1, None
        for trie, tokens in ((index.abbr_trie, raw), (index.name_trie, stems)):
            node = trie
            cursor = pos
            while cursor < n:
                node = node.get(tokens[cursor])
                if node is None:
                    break
                cursor += 1
                if None in node and cursor > best_end:
                    best_end, best_slug = cursor, node[None]
        if best_slug is None:
            pos += 1
            continue
        found.append((best_slug, text[spans[pos][1]: spans[best_end - 1][2]]))
        pos = best_end
    return found


_MAX_SPANS_PER_PAIR = 8


def extract_law_refs(source_slug: str, norm_texts: list[str], index: MatcherIndex) -> list[dict]:
    """Aggregate one law's references: one record per (source, target) pair.

    Norms are matched one at a time so a name can never straddle two
    paragraphs. Mentions of the law's own name are not references.
    """
    counts: Counter[str] = Counter()
    spans: dict[str, list[str]] = defaultdict(list)
    for text in norm_texts:
        if not text:
            continue
        for target, matched in find_refs(text, index):
            if target == source_slug:
                continue
            counts[target] += 1
            if matched not in spans[target] and len(spans[target]) < _MAX_SPANS_PER_PAIR:
                spans[target].append(matched)
    return [
        {
            "source_slug": source_slug,
            "target_slug": target,
            "count": counts[target],
            "spans": spans[target],
        }
        for target in sorted(counts)
    ]


# ── stage glue (pure) ─────────────────────────────────────────────────────────

def laws_for_index(slug_table: dict[str, dict], toc: dict[str, dict]) -> dict[str, dict]:
    """Shape stage-01/02 outputs into the input `build_index` expects."""
    laws: dict[str, dict] = {}
    for slug, meta in slug_table.items():
        date = meta.get("ausfertigung_datum") or ""
        laws[slug] = {
            "jurabk": meta.get("jurabk"),
            "abbrs": [meta.get("amtabk")],
            # Most laws are cited by their short title, not the formal one:
            # "Aufenthaltsgesetz", not "Gesetz über den Aufenthalt, die …".
            "names": [meta.get("langue"), meta.get("kurzue"), (toc.get(slug) or {}).get("title")],
            "year": int(date[:4]) if date[:4].isdigit() else 0,
        }
    return laws


def build_edges_and_resolver(
    refs: list[dict],
    slug_table: dict[str, dict],
    jurisdiction: str,
) -> tuple[list[dict], dict[str, str], dict]:
    """Turn stage-07 records into graph edges and the frontend resolver.

    edges:    one {source, target, type, weight, count, valid_from, valid_to}
              per pair. `weight` stays 1.0 so the layout is not skewed by how
              often one law repeats another's name; `count` keeps that number.
    resolver: {matched text, lowercased -> target node id}. A text that points
              at two different laws is left out — no link beats a wrong link.
    """
    def _node_id(slug: str) -> str:
        return node_id((slug_table.get(slug) or {}).get("jurabk"), slug, jurisdiction)

    edges: list[dict] = []
    seen: set[tuple[str, str]] = set()
    span_targets: dict[str, set[str]] = defaultdict(set)
    mentions = 0

    for ref in sorted(refs, key=lambda r: (r["source_slug"], r["target_slug"])):
        source_id = _node_id(ref["source_slug"])
        target_id = _node_id(ref["target_slug"])
        if source_id == target_id or (source_id, target_id) in seen:
            continue
        seen.add((source_id, target_id))
        mentions += ref.get("count", 1)
        edges.append({
            "source": source_id,
            "target": target_id,
            "type": "explicit",
            "weight": 1.0,
            "count": ref.get("count", 1),
            "valid_from": None,
            "valid_to": None,
        })
        for span in ref.get("spans", []):
            span_targets[span.lower().strip()].add(target_id)

    resolver = {
        span: next(iter(targets))
        for span, targets in sorted(span_targets.items())
        if len(targets) == 1
    }
    stats = {
        "unique_edges": len(edges),
        "mentions": mentions,
        "resolver_entries": len(resolver),
        "sources": len({e["source"] for e in edges}),
        "targets": len({e["target"] for e in edges}),
    }
    return edges, resolver, stats


# ── the whole corpus, on several cores ────────────────────────────────────────

_worker_index: MatcherIndex | None = None


def _set_worker_index(index: MatcherIndex) -> None:
    global _worker_index
    _worker_index = index


def _refs_of_law_file(path: str) -> list[dict] | str:
    """Stage 07 for one parsed law; a file that cannot be read comes back as the error text."""
    try:
        law = json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:  # dirty input must not stop the run
        return str(exc)
    texts = [strip_tags(n.get("text_xml") or "") for n in law.get("norms", [])]
    return extract_law_refs(Path(path).stem, texts, _worker_index)


def match_law_files(
    paths: list, index: MatcherIndex, workers: int = 1
) -> tuple[list[dict], list[tuple[str, str]]]:
    """Find the references of every parsed law in `paths`.

    Returns the records in the order of `paths`, whatever the number of
    workers, plus [(file name, error)] for files that could not be read.
    Each worker process gets the index once, when it starts.
    """
    names = [str(p) for p in paths]
    if workers <= 1 or len(names) < 2:
        _set_worker_index(index)
        results = [_refs_of_law_file(name) for name in names]
    else:
        with ProcessPoolExecutor(
            max_workers=workers, initializer=_set_worker_index, initargs=(index,)
        ) as pool:
            results = list(pool.map(_refs_of_law_file, names, chunksize=64))

    refs: list[dict] = []
    unreadable: list[tuple[str, str]] = []
    for name, result in zip(names, results):
        if isinstance(result, str):
            unreadable.append((Path(name).name, result))
        else:
            refs.extend(result)
    return refs, unreadable
