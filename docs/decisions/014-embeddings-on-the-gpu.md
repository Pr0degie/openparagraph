# 014 — Embeddings auf der Grafikkarte, wo eine da ist

**Status:** accepted — löst Punkt 4 von ADR 013 ab
**Date:** 2026-12-09

## Context

ADR 013 ließ die Embeddings auf der CPU, damit Tobis Rechner und die CI
dieselben Zahlen liefern. Nach den übrigen Beschleunigungen waren sie mit gut
zwei Minuten der zweitgrößte Posten eines Laufs. Tobi: „mach Embeddings auf die
Grafikkarte, dann dauert's halt in der CI länger, wen juckt's."

## Decision

Stufe 09 rechnet auf der GPU, wenn der Rechner eine brauchbare hat, sonst auf
der CPU (`embeddings.device: auto`, `pick_device` in `embedder.py`). Unter
Windows kommt PyTorch dafür aus dem CUDA-Index von PyTorch statt von PyPI
(`[tool.uv.sources]` in `pyproject.toml`, ~1,9 GB); PyPIs Windows-Wheel kann nur
CPU. Linux behält das PyPI-Wheel. `torch` ist auf eine Minor-Version begrenzt,
weil der CUDA-Index PyPI hinterherläuft und beide Plattformen sonst auf
verschiedenen Versionen landen.

Gemessen auf dem vollen Bestand (RTX 4070):

- Stufe 09: **15 s statt 124 s**. Ein Lauf ab Stufe 09: 1:56 min.
- GPU gegen CPU: Embeddings weichen um höchstens 2,8·10⁻⁷ ab, die
  Nachbarschafts-Kanten (Stufe 10) sind dieselben 14.260.
- Die Karte verschiebt sich trotzdem leicht, weil die z-Achse aus den
  Embeddings kommt und die Entspannung kleine Unterschiede weiterträgt: im
  Mittel 0,03 Einheiten, höchstens 2,3, bei einem Wolkenradius von ~240. Die
  flache Karte hängt nicht an den Embeddings und bleibt gleich.
- Zwei GPU-Läufe liefern Byte für Byte dasselbe.

## Alternatives considered

- **CPU behalten** (ADR 013) — verworfen auf Tobis Wort: die zwei Minuten bei
  jedem vollen lokalen Lauf wiegen schwerer als bitgleiche Zahlen mit der CI.
- **GPU auch in der CI** — gibt es auf den kostenlosen Runnern nicht.
- **Embedding-Cache je Gesetz** — nicht nötig, solange die GPU da ist; hätte
  dieselbe Rundungsfrage (Lauf mit Cache ≠ Lauf von null).

## Consequences

- Tobis Rechner und die wöchentliche CI erzeugen nicht mehr exakt dieselbe
  Karte — die Abweichung liegt in der Größenordnung oben, sichtbar ist sie
  nicht. Auf *einem* Rechner bleibt jeder Lauf reproduzierbar.
- Wer vergleichen will, stellt `embeddings.device: cpu` ein.
- `uv sync` lädt unter Windows einmalig ~1,9 GB.
- Ohne NVIDIA-Karte ändert sich nichts außer der Paketgröße unter Windows.
