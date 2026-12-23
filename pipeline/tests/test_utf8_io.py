"""Guard against platform-dependent text encoding in the pipeline.

Path.read_text() / write_text() without `encoding=` use the locale encoding.
On Linux that is UTF-8; on Windows it is cp1252, where stage 07 silently
skipped every law whose text contained a byte cp1252 cannot decode.
"""
import re
from pathlib import Path

PIPELINE = Path(__file__).parent.parent
SOURCES = [*PIPELINE.glob("rules/*.smk"), *PIPELINE.glob("src/*.py"), PIPELINE / "Snakefile"]


def _calls_without_encoding(text: str) -> list[str]:
    """Return every read_text(...) / write_text(...) call lacking `encoding=`."""
    missing = []
    for match in re.finditer(r"\.(?:read|write)_text\(", text):
        depth, pos = 1, match.end()
        while depth and pos < len(text):
            depth += {"(": 1, ")": -1}.get(text[pos], 0)
            pos += 1
        call = text[match.start():pos]
        if "encoding=" not in call:
            missing.append(call.splitlines()[0])
    return missing


def test_checker_finds_a_missing_encoding():
    assert _calls_without_encoding('Path(p).read_text()') == [".read_text()"]
    assert _calls_without_encoding('p.write_text(\n    data,\n    encoding="utf-8",\n)') == []


def test_all_text_io_names_utf8():
    offenders = {
        str(path.relative_to(PIPELINE)): calls
        for path in SOURCES
        if (calls := _calls_without_encoding(path.read_text(encoding="utf-8")))
    }
    assert offenders == {}
