# PROGRESS

> Where we are and what's next. Read at the start of every session, rewritten
> at the end. Keep it under ~80 lines: `## Last session` is replaced, not
> appended; measurements and reasons live in the ADRs, history in `git log`.
>
> If this file contradicts `git log` or the actual state of `/data` and
> `/pipeline`, trust those.

## Current stage
**Stufe 5 — Kern fertig machen** (Plan: `ROADMAP.md`). Die Sporenwolke läuft mit
echten Daten (ADR 011–016): 6.153 Gesetze, 24.694 Verweise, Regler für das
Aussehen, Ansichten 2D / 2,5D / 3D, Licht oder Kugel, Gesetzestext im Fenster
neben dem Licht (`data/de-bund/laws/`, eine Datei je Gesetz, 198 MB).

- Branch `feat/spore-cloud`, alles committet und gepusht; `main` unberührt.
- Grün: pytest 295, `ruff check .`, `pnpm build`, `pnpm lint`, `pnpm test`.
- Voller Pipeline-Lauf rund 5:35 min, reproduzierbar je Plattform (ADR 013/014).
- Von Tobi abgenommen: die Wolke am Desktop (09.12.). Offen: Handy, Textfenster.

Starten:
- Pipeline: `cd pipeline; uv sync; uv run snakemake --cores all bundle` (merkt
  Code-Änderungen selbst, kein `--forcerun`), `uv run pytest`.
- Frontend: `cd web; pnpm install; pnpm dev` (http://localhost:5173, fürs Handy
  die Netzwerk-Adresse, die Vite ausgibt), `pnpm test` nach Shader-Änderungen.

## Last session
2026-12-11/12. **Doku aufgeräumt, dann neue Farben für Gesetze ohne FNA-Code
(ADR 016).**
- Doku: diese Datei von 464 auf ~80 Zeilen (Ritual in `CLAUDE.md` angepasst),
  ROADMAP nach der Vision geordnet, `ARCHITECTURE.md` und `CLAUDE.md` gegen
  Code, Daten und CI korrigiert (`validate` ist leer, keine PR-Prüfung, kein
  Hoster — jetzt Aufgaben in ROADMAP Stufe 7), ADR 001/002/004/005 geprüft und
  mit Nachträgen versehen. Spikes, `beautifulsoup4`, `diff-match-patch` raus.
- Farben: die 2.852 Gesetze ohne Code mischen jetzt die Gebiete, auf die ihre
  Zitate und ihr Text zeigen, stärkstes Gebiet mind. 60 %. Vorher waren 1.481
  grau, jetzt keines. Tobi hat am Vergleichsblatt gewählt („das dritte").
  Neu: `src/text_votes.py`, Regel `text_votes`, `color:` in `config.yaml`.
  Nur `color` in `nodes.json` hat sich geändert; die Karte ist dieselbe.
  Nicht gelaufen: `pnpm test` (Frontend unverändert).

## Next concrete step
1. **Textfenster: Tobi zu Beginn der Sitzung fragen, wie es am Bild wirkt**
   (`pnpm dev`, Gesetz wählen, „Text lesen"). Stellschrauben: Fenstergröße
   (`#reader` in `web/src/style.css`), Versatz des Lichts (`shiftGoal` in
   `cloud.ts`, 0,15 = Licht bei 35 %), Abstand zum Licht (`GAP` in
   `reader.ts`), Höhe des Blatts am Handy (62dvh).
2. Handy: Tobi schaut selbst. Auf einem echten Gerät ist nichts geprüft —
   flüssig mit den Vierecks-Linien? Infokarte, Textblatt, sehr breite Tabellen?
3. Klickbare Verweise im Gesetzestext, der letzte Baustein von Stufe 5. Die
   Kanten sind bisher Gesetz → Gesetz ohne §-Nummer.
4. Danach Stufe 6 (lokale Physik, organischer Look), dann Stufe 7 (live).

Nicht von mir aus ansprechen: den Merge nach `main` samt PR #1 (nur auf Tobis
Wort) und die Lieblingswerte der Regler (kommen irgendwann über „Werte
kopieren", dann als Standard in `web/src/tuning.ts` eintragen).

## Open questions / parked thoughts
- **Auslieferung der Daten:** `vite build` kopiert nur `web/public` (die
  20-Knoten-Fixtures) nach `dist`. Wie `/data` zum Hoster kommt, steht nirgends;
  mit den Texten sind es gut 6.000 Dateien / 198 MB. Für Stufe 7 (ADR 015).
- Textfenster zeigt keine Abbildungen und PDF-Anlagen (3.791 `IMG`, 394 PDFs
  stecken im `xml.zip`, Stufe 02 entpackt nur das XML). Die GII-`<fussnoten>`
  mit Änderungsnachweisen liest der Parser nicht.
- Die Fixtures unter `web/public/data` haben weder `slug` noch Texte; ohne
  Pipeline-Daten erscheint der Knopf „Text lesen" nicht.
- Mehrdeutige Namen: rund 125 Verweise fehlen weiter, weil es kein eindeutiges
  Ziel gibt („Sozialgesetzbuch" ohne Buch 69, Parteiengesetz 24, ADR 011).
  Verweise auf eine alte Fassung landen bei der gleichnamigen Nachfolgerin —
  für den Graphen plausibel, für spätere Diffs nicht.
- Nicht gemessen: ob das Layout unter Linux (CI) dieselbe Karte ergibt wie
  unter Windows (ADR 013), und der volle Lauf mit GPU-Embeddings am Stück
  (5:35 ist gerechnet: 7:23 − 1:49) — beim nächsten vollen Lauf Zeit notieren.
- Stufe 09 fragt bei jedem Lauf den Hugging-Face-Hub nach dem Modell (Warnung),
  obwohl es im Cache liegt. `HF_HUB_OFFLINE=1` würde das abstellen.
- `web/pnpm.yaml` hat denselben Inhalt wie `pnpm-workspace.yaml`; vermutlich
  überflüssig, nicht geprüft.
- Kugel-Darstellung in 2D: alle Kugeln liegen auf einer Tiefe; wo sich zwei
  berühren, gewinnt die Zeichenreihenfolge.
- **Frage an Tobi (gestellt, offen):** Gesetze *mit* Code, die in mehrere
  Gebiete verweisen, werden nur aus den Gebieten ihrer Ziele gemischt, das
  eigene zählt nicht mit (1.679 von 3.301). Auch dort mind. 60 % eigenes Gebiet?
- FNA-Abdeckung 53,6 % (ADR 002). Ein besserer Abgleich brächte nur ~94; 2.758
  Gesetze fehlen in den Einträgen, die der Parser aus dem PDF liest (ADR 016).
- Stufe 04 schreibt je Gesetz eine `.html` (266 MB in `build/`), die seit
  ADR 015 niemand liest; `norm_id` hat ebenfalls keinen Leser (ADR 004).
