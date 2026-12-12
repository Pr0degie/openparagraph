# PROGRESS

> Where we are and what's next. Read at the start of every session, rewritten
> at the end. Keep it under ~80 lines: `## Last session` is replaced, not
> appended; measurements and reasons live in the ADRs, history in `git log`.
>
> If this file contradicts `git log` or the actual state of `/data` and
> `/pipeline`, trust those.

## Current stage
**Stufe 5 — Kern fertig machen**, dazu der Look aus Stufe 6 (Plan:
`ROADMAP.md`). Die Sporenwolke läuft mit echten Daten (ADR 011–017): 6.153
Gesetze, 24.694 Verweise, Ansichten 2D / 2,5D / 3D, Regler, Gesetzestext im
Fenster neben dem Gesetz (`data/de-bund/laws/`, 198 MB). Kein Gesetz ist grau
(ADR 016). **Fünf Looks** zur Auswahl neben den Ansichten (ADR 017): Licht,
Kugel, Myzel, Mikroskop, Gewebe — die drei neuen in `web/src/looks/`, erst
beim Auswählen geladen.

- Branch `feat/spore-cloud`, alles committet und gepusht; `main` unberührt.
- Grün: `pnpm build`, `pnpm lint`, `pnpm test` (schaltet jeden Look einmal
  ein); pytest 295 und `ruff check .` zuletzt am 12.12. (Pipeline unverändert).
- Voller Pipeline-Lauf rund 5:35 min, reproduzierbar je Plattform (ADR 013/014).
- Von Tobi abgenommen: die Wolke am Desktop (09.12.), die Farben am
  Vergleichsblatt (12.12.), die Richtung der drei Looks an den Entwürfen
  (12.12.: „sieht sehr interessant aus bau mal alles drei"). Offen: die drei
  Looks in der echten Seite, Handy, Textfenster.

Starten:
- Pipeline: `cd pipeline; uv sync; uv run snakemake --cores all bundle` (merkt
  Code-Änderungen selbst, kein `--forcerun`), `uv run pytest`.
- Frontend: `cd web; pnpm install; pnpm dev` (http://localhost:5173, fürs Handy
  die Netzwerk-Adresse, die Vite ausgibt), `pnpm test` nach Shader-Änderungen.

## Last session
2026-12-12, nachts. **Drei organische Looks gebaut (ADR 017).**
- Anlass: die Wolke sah Tobi „viel zu sehr aus wie Planeten und Sterne und
  Lichter". Drei Entwürfe außerhalb des Repos, er wollte alle drei.
- Renderer umgebaut: `cloud.ts` gibt das Bild an einen austauschbaren Look ab
  (`web/src/looks/look.ts`); Licht/Kugel ist der erste (`classic.ts`, im
  Bild unverändert). Neu: `uFocus` für Schärfentiefe, `data-theme` für
  helle Looks, `looks/instances.ts`.
- Myzel (Pilze im Hyphengeflecht, dunkel), Mikroskop (gefärbte Zellen, hell),
  Gewebe (Gesetze verschmelzen, hell) — je von einem eigenen Agenten gebaut,
  jeder mit Auswahl, Jahresfilter, 2D/2,5D, Reglern. Kosten und bekannte
  Schwächen je Look: ADR 017, „Was gebaut wurde".
- Vergleichsblatt aus der echten Seite:
  `C:\Users\tobo2\Desktop\openparagraph-looks-echt.png`.

## Next concrete step
0. **Tobi schaut sich die drei Looks in der echten Seite an** (`pnpm dev`,
   Auswahl oben neben 2D/2,5D/3D) und sagt, was bleibt, was Standard wird und
   was nachzubessern ist. Bekannte Schwächen: Mikroskop und Gewebe sind im
   dichten Kern unruhig; die Namen sind über dem hellen Kern schwach lesbar;
   bei einem Gesetz mit ~550 Verweisen (GG) ist die Auswahl ein Strahlenkranz.
   Nichts davon ist auf einem echten Handy oder in Firefox gelaufen.
1. **Außerdem von Tobi holen** (beides gestellt, unbeantwortet):
   - Farben: soll bei Gesetzen *mit* Code, die in mehrere Gebiete verweisen,
     das eigene Gebiet mit mind. 60 % zählen? Heute gar nicht (ADR 016).
   - Textfenster: wie wirkt es am Bild? Stellschrauben: `#reader` in
     `style.css`, `shiftGoal` in `cloud.ts`, `GAP` in `reader.ts`.
2. Handy: Tobi schaut selbst — flüssig? Infokarte, Textblatt, breite Tabellen?
3. Klickbare Verweise im Gesetzestext, der letzte Baustein von Stufe 5. Die
   Kanten sind bisher Gesetz → Gesetz ohne §-Nummer.
4. Danach Stufe 6 (lokale Physik), dann Stufe 7 (live).

Nicht von mir aus ansprechen: den Merge nach `main` samt PR #1 (nur auf Tobis
Wort) und die Lieblingswerte der Regler (kommen irgendwann über „Werte
kopieren", dann als Standard in `web/src/tuning.ts` eintragen).

## Open questions / parked thoughts
- Die Regler heißen nach dem Licht-Look („Lichter", „Schein"); jeder Look
  deutet sie um. Eigene Namen oder Regler je Look, falls die neuen bleiben.
- `HOME_DISTANCE` steht fest im Gewebe-Shader (cloud.ts gibt es nicht heraus).
- **Auslieferung der Daten:** `vite build` kopiert nur `web/public` nach
  `dist`. Wie `/data` (gut 6.000 Dateien, 198 MB) zum Hoster kommt, steht
  nirgends. Für Stufe 7 (ADR 015).
- Die Farbe eines Gesetzes ohne Code ist eine Schätzung (~4 von 5 richtig);
  die Karte nennt dort weiter kein Rechtsgebiet.
- FNA-Abdeckung 53,6 % (ADR 002): 2.758 Gesetze fehlen in den Einträgen aus dem
  PDF — ob der Parser sie verliert oder das PDF sie nicht hat, ist ungeprüft.
- Stufe 04 schreibt je Gesetz eine `.html` (266 MB in `build/`), die seit
  ADR 015 niemand liest; `norm_id` hat ebenfalls keinen Leser (ADR 004).
- Textfenster zeigt keine Abbildungen und PDF-Anlagen (stecken im `xml.zip`,
  Stufe 02 entpackt nur das XML); die GII-`<fussnoten>` liest der Parser nicht.
- Mehrdeutige Namen: rund 125 Verweise fehlen weiter (ADR 011); Verweise auf
  eine alte Fassung landen bei der gleichnamigen Nachfolgerin.
- Nicht gemessen: Layout unter Linux (CI) gegen Windows (ADR 013); voller Lauf
  mit GPU-Embeddings am Stück (5:35 ist gerechnet).
- Kleinkram: bei gewähltem Gesetz zeigen zwei Läufe leicht verschiedene
  Namens-Labels (WebGL-Bild gleich, Ursache offen); Stufe 09 fragt bei jedem
  Lauf den Hugging-Face-Hub (`HF_HUB_OFFLINE=1`); `web/pnpm.yaml` doppelt
  `pnpm-workspace.yaml`; die Fixtures in `web/public/data` haben keine Texte.
