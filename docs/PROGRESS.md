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

- Branch `feat/spore-cloud`, Code gepusht, **`/data` geändert und uncommittet**
  (siehe unten). Grün am 23.12.: pytest 351, `ruff check .`. Web zuletzt grün
  in Runde 3 des Audits, seither nicht prüfbar (siehe nächster Schritt).
- Pipeline ab Stufe 04 mit GPU: rund 5 min, dazu der Download. Reproduzierbar je
  Plattform (ADR 013/014).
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
2026-12-23. **Rest des Audits auf Tobis Rechner** (`docs/audit-2026-12-23-branch.md`,
Runde 4): `matplotlib` raus, `uv.lock` erneuert, Titel vollständig (B-13),
FNA-Ausgabe 2025 (T-08, ADR 002). Zwei volle Läufe ohne Download, `validate` grün.

## Next concrete step
- **Tobi entscheidet über `/data`:** Der neue Stand hat 149 Gesetze mehr mit
  Code und vollständige Titel, aber die Karte ist neu angeordnet. Ansehen
  (`pnpm dev`), dann committen oder `git restore data`; `edges-slim.json` passt zu
  beiden Ständen.
- **Web prüfen:** pnpm nimmt das Lockfile erst ab 24.12., 04:28 Uhr (Mindestalter
  von `magic-string`). Dann `pnpm install`, `build`, `lint`, `test`, danach B-15.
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
4. Danach Stufe 6 (lokale Physik), dann Stufe 7 (live; die wöchentliche
   Aktualisierung ist seit 14.09. aus, was sie braucht: B-01).

Nicht von mir aus ansprechen: den Merge nach `main` samt PR #1 (nur auf Tobis
Wort) und die Lieblingswerte der Regler (kommen irgendwann über „Werte
kopieren", dann als Standard in `web/src/tuning.ts` eintragen).

## Open questions / parked thoughts
- Die Regler heißen nach dem Licht-Look („Lichter", „Schein"); jeder Look
  deutet sie um. Eigene Namen oder Regler je Look, falls die neuen bleiben.
- Die Farbe eines Gesetzes ohne Code ist eine Schätzung (~4 von 5 richtig);
  die Karte nennt dort weiter kein Rechtsgebiet.
- FNA-Abdeckung 56,1 % mit FNA 2025 (ADR 002): 2.703 Gesetze ohne Code; im
  committeten `/data` noch 53,6 % und 2.852. Seitenzahl und Kopfzeile im
  Titel sind behoben, der unscharfe Abgleich fehlt weiter.
- Textfenster zeigt keine Abbildungen und PDF-Anlagen (stecken im `xml.zip`,
  Stufe 02 entpackt nur das XML); die GII-`<fussnoten>` liest der Parser nicht.
- Mehrdeutige Namen: rund 125 Verweise fehlen weiter (ADR 011); Verweise auf
  eine alte Fassung landen bei der gleichnamigen Nachfolgerin.
- Nicht gemessen: Layout unter Linux (CI) gegen Windows (ADR 013).
- Kleinkram: bei gewähltem Gesetz zeigen zwei Läufe leicht verschiedene
  Namens-Labels (WebGL-Bild gleich, Ursache offen); Stufe 09 fragt bei jedem
  Lauf den Hugging-Face-Hub (`HF_HUB_OFFLINE=1`).
