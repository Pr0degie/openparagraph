"""Every rule must list the src modules it imports as inputs.

Snakemake does not look into imported modules. A rule that imports
src/ref_matcher.py without declaring it stays "up to date" after the matcher
changes, and the pipeline silently ships old output (this happened: after the
`kurzue` fix, `snakemake bundle` said "Nothing to be done").
"""
import re
from pathlib import Path

import pytest

PIPELINE = Path(__file__).resolve().parent.parent
RULE_RE = re.compile(r"^rule (\w+):\n(.*?)(?=^rule |\Z)", re.M | re.S)
IMPORT_RE = re.compile(r"^\s*from (?:src)?\.(\w+) import", re.M)
CODE_RE = re.compile(r"code=code\(([^)]*)\)")


def _src_imports(module: str, seen: set[str] | None = None) -> set[str]:
    """`module` plus every src module it imports, directly or not."""
    seen = set() if seen is None else seen
    if module in seen:
        return seen
    seen.add(module)
    text = (PIPELINE / "src" / f"{module}.py").read_text(encoding="utf-8")
    for imported in IMPORT_RE.findall(text):
        _src_imports(imported, seen)
    return seen


def _rules() -> list[tuple[str, str]]:
    found = []
    for path in sorted((PIPELINE / "rules").glob("*.smk")):
        found += RULE_RE.findall(path.read_text(encoding="utf-8"))
    return found


@pytest.mark.parametrize("name, body", _rules(), ids=[name for name, _ in _rules()])
def test_rule_declares_the_modules_it_imports(name, body):
    declared = set(re.findall(r'"(\w+)"', " ".join(CODE_RE.findall(body))))
    needed: set[str] = set()
    for module in re.findall(r"^\s*from src\.(\w+) import", body, re.M):
        needed |= _src_imports(module)
    assert needed, f"{name}: imports nothing from src — is the pattern still right?"
    assert needed <= declared, f"{name}: add {sorted(needed - declared)} to code(...)"
    for module in declared:
        assert (PIPELINE / "src" / f"{module}.py").exists(), f"{name}: src/{module}.py does not exist"
