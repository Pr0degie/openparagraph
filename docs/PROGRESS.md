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
neben dem Licht (`data/de-bund/laws/`, eine Datei je Gesetz, 198 MB). Kein
Gesetz ist mehr grau: die 2.852 ohne FNA-Code mischen die Gebiete, auf die ihre
Zitate und ihr Text zeigen (ADR 016).

- Branch `feat/spore-cloud`, alles committet und gepusht; `main` unberührt.
- Grün: pytest 295, `ruff check .`, `pnpm build`, `pnpm lint`, `pnpm test`.
- Voller Pipeline-Lauf rund 5:35 min, reproduzierbar je Plattform (ADR 013/014).
- Von Tobi abgenommen: die Wolke am Desktop (09.12.), die neuen Farben am
  Vergleichsblatt (12.12.). Offen: Handy, Textfenster.

Starten:
- Pipeline: `cd pipeline; uv sync; uv run snakemake --cores all bundle` (merkt
  Code-Änderungen selbst, kein `--forcerun`), `uv run pytest`.
- Frontend: `cd web; pnpm install; pnpm dev` (http://localhost:5173, fürs Handy
  die Netzwerk-Adresse, die Vite ausgibt), `pnpm test` nach Shader-Änderungen.

## Last session
2026-12-12. **Drei organische Looks als Prototypen, noch nichts im Repo.**
- Tobi: die Wolke sieht „viel zu sehr aus wie Planeten und Sterne und
  Lichter", er will etwas „richtig krasses organisches lebendiges", premium.
- Gebaut außerhalb des Repos, mit den echten Daten: A Myzel (Pilzgeflecht in
  dunklem Humus), B Mikroskop (durchscheinende Zellen auf hellem Grund),
  C Gewebe (Gesetze verschmelzen zu einem Organismus, Metaballs).
- Liegt auf dem Desktop: `openparagraph-looks.png` (Vergleichsblatt),
  `openparagraph-looks-live.html` (alle Looks live, eine Datei),
  `openparagraph-looks-lab/` (Quellen; `looks/*.js`, Regler je Look im
  `K`-Objekt, `node shot.mjs <look>` macht Bilder ohne Fenster).
- Die Startansicht bleibt gemerkt (3D ist ohnehin Standard) – nichts geändert.

## Next concrete step
0. **Tobi wählt einen Look** (oder eine Mischung). Dann erst: den gewählten in
   den echten Renderer bauen – als weiterer Stil neben Licht/Kugel oder als
   Ersatz, das ist noch zu fragen – mit Auswahl, Jahresregler, Labels, 2D/2,5D.
   Schwachstellen der Prototypen: die Fäden kosten 0,7–1,5 Mio. Eckpunkte je
   Bild (fürs Handy kürzen), nur in Chrome geprüft, Totale bei allen dreien
   schwächer als die Nahsicht. Wird einer gewählt: ADR 017.
1. **Außerdem zwei Dinge von Tobi holen:**
   - Wie wirken die neuen Farben in der echten Wolke, und soll bei Gesetzen
     *mit* Code, die in mehrere Gebiete verweisen, das eigene Gebiet künftig
     mit mind. 60 % zählen? Heute zählt es dort gar nicht (1.679 von 3.301,
     ADR 016). Die Frage ist gestellt und unbeantwortet.
   - Textfenster: wie wirkt es am Bild (`pnpm dev`, Gesetz wählen, „Text
     lesen")? Stellschrauben: `#reader` in `web/src/style.css`, `shiftGoal` in
     `cloud.ts` (0,15 = Licht bei 35 %), `GAP` in `reader.ts`, 62dvh am Handy.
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
- Die Farbe eines Gesetzes ohne Code ist eine Schätzung (stärkstes Gebiet in
  ~4 von 5 Fällen richtig); die Karte nennt dort weiter kein Rechtsgebiet.
- FNA-Abdeckung 53,6 % (ADR 002). Ein besserer Abgleich brächte nur ~94; 2.758
  Gesetze fehlen in den Einträgen, die der Parser aus dem PDF liest. Ob der
  Parser sie verliert oder das PDF (Ausgabe 2023) sie nicht hat: ungeprüft.
- Stufe 04 schreibt je Gesetz eine `.html` (266 MB in `build/`), die seit
  ADR 015 niemand liest; `norm_id` hat ebenfalls keinen Leser (ADR 004).
- Textfenster zeigt keine Abbildungen und PDF-Anlagen (3.791 `IMG`, 394 PDFs
  stecken im `xml.zip`, Stufe 02 entpackt nur das XML). Die GII-`<fussnoten>`
  mit Änderungsnachweisen liest der Parser nicht.
- Mehrdeutige Namen: rund 125 Verweise fehlen weiter (ADR 011). Verweise auf
  eine alte Fassung landen bei der gleichnamigen Nachfolgerin — für den Graphen
  plausibel, für spätere Diffs nicht.
- Nicht gemessen: Layout unter Linux (CI) gegen Windows (ADR 013); voller Lauf
  mit GPU-Embeddings am Stück (5:35 ist gerechnet).
- Kleinkram: bei gewähltem Gesetz zeigen zwei Läufe leicht verschiedene
  Namens-Labels (WebGL-Bild gleich, Ursache offen); Stufe 09 fragt bei jedem
  Lauf den Hugging-Face-Hub (`HF_HUB_OFFLINE=1`); `web/pnpm.yaml` doppelt
  `pnpm-workspace.yaml`; die Fixtures in `web/public/data` haben keine Texte.
