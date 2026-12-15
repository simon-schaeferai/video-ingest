/* ═══════════════════════════════════════════════════════════════════════════
   profiles.mjs — geteilte Mining-Profile für video-ingest.
   Genutzt von analyze-gemini.mjs (YouTube-URL), analyze-file-gemini.mjs
   (lokale Datei) und ingest-instagram.mjs (Orchestrator).

   Profil "wissen" (Standard in analyze-gemini.mjs): Inhalt lernen und anwenden
   (Tutorials, Talks, Best-Practice-Videos). Kernaussage, alle Tipps nummeriert mit
   [mm:ss], Was/Warum/Zitat, Werkzeuge/Befehle/Links/Zahlen, offene Stellen und
   getrennt davon die Einordnung des Modells → understanding.md.

   Profil "content": das Video als Content-Vorbild (Hook, Struktur, Visuals,
   Hebel zum Nachbauen) für Konkurrenz- und Content-Analysen → content-analyse.md.

   Beide Markdown-Profile bekommen den Metadaten-Kopf aus renderHeader() und
   laufen durch cleanMarkdown() (genau eine H1, keine Linien, keine Gedankenstriche).

   analyze-file-gemini.mjs und ingest-instagram.mjs: ohne --profile bleibt das
   JSON-Record-Verhalten für die Reel-Pipeline unverändert.

   Profil "script-anatomy": Verbatim-Transkript (wortwörtlich, [mm:ss] pro
   Sinneinheit) + Script-Anatomie (Delivery-Statistik, Hook-Delivery,
   Übergangsphrasen, CTA-Delivery, Rhetorik-Moves) als zwei Markdown-Dateien:
   transcript-verbatim.md + script-anatomy.md.

   Profil "edit-anatomy" (nur analyze-file-gemini.mjs): Schnitt-Anatomie eines
   Kurzvideos für den 1:1-Nachbau (Schnittliste, Zooms, Captions, Inserts, Sound)
   als Markdown → edit-anatomy.md.
   ═══════════════════════════════════════════════════════════════════════════ */

export const PROFILES = ['wissen', 'content', 'script-anatomy', 'edit-anatomy'];
export const MARKDOWN_PROFILES = ['wissen', 'content'];
// Dateiname je Markdown-Profil. wissen schreibt weiter understanding.md (export-md.sh und
// bestehende Leser erwarten diesen Namen).
export const PROFILE_FILES = { wissen: 'understanding.md', content: 'content-analyse.md' };

/* ── CLI-Args: positional + --profile <name> + --outdir <pfad> + --force ────── */
export function parseCliArgs(argv) {
  const out = { positional: [], profile: null, outdir: null, force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') out.force = true;
    else if (a === '--profile') out.profile = argv[++i] ?? null;
    else if (a.startsWith('--profile=')) out.profile = a.slice('--profile='.length);
    else if (a === '--outdir') out.outdir = argv[++i] ?? null;
    else if (a.startsWith('--outdir=')) out.outdir = a.slice('--outdir='.length);
    else out.positional.push(a);
  }
  if (out.profile && !PROFILES.includes(out.profile)) {
    console.error(`Unbekanntes Profil "${out.profile}" — verfügbar: ${PROFILES.join(', ')}`);
    process.exit(2);
  }
  return out;
}

/* ── script-anatomy: Gemini-Prompt (Text-Antwort mit Markern, KEIN JSON) ───── */
export const TRANSCRIPT_MARKER = '<<<TRANSCRIPT-VERBATIM>>>';
export const ANATOMY_MARKER = '<<<SCRIPT-ANATOMY>>>';

// Longform-Zusatz (env SCRIPT_ANATOMY_LONGFORM=1, nur analyze-gemini.mjs): bei langen
// Videos sprengt das volle Verbatim-Transkript das Output-Limit. Dann wird nur Anfang +
// Ende wörtlich transkribiert, die Anatomie läuft weiter übers GANZE Video.
export const LONGFORM_ADDON = `

WICHTIGE EINSCHRÄNKUNG (Longform-Modus): Das VERBATIM-Transkript umfasst NUR die ersten 8 Minuten UND die letzten 2 Minuten des Videos (dazwischen eine Zeile "[…] Mittelteil ausgelassen (Longform-Modus) […]"). Die SCRIPT-ANATOMIE (Statistik, Übergangsphrasen, Re-Hooks, CTA) analysiert weiterhin das GESAMTE Video. Halte die Gesamtantwort unter 20000 Wörtern.`;

export const SCRIPT_ANATOMY_PROMPT = `Du analysierst dieses Video als Script-Anatomie-Miner für ein Scriptwriting-System. Analyse-Text auf DEUTSCH — aber ALLES Transkribierte und alle wörtlichen Zitate bleiben exakt in der Originalsprache des Sprechers. Erfinde NICHTS.

WICHTIGSTE REGEL — VERBATIM-TREUE:
Transkribiere WÖRTLICH, inklusive Füllwörter wie „ähm", „äh", „halt", „einfach", „also", „like", „you know" — und inklusive Wiederholungen und Selbstkorrekturen („das ist… das war eigentlich…"). Paraphrasiere NICHT, glätte NICHTS, lasse NICHTS weg. Fasse NIEMALS zusammen. Wenn du ein Wort nicht verstehst, schreibe [unverständlich].

Gib deine Antwort EXAKT in dieser Struktur zurück. Die beiden Marker-Zeilen ${TRANSCRIPT_MARKER} und ${ANATOMY_MARKER} müssen unverändert und jeweils allein auf einer Zeile stehen. Vor dem ersten Marker steht nichts.

${TRANSCRIPT_MARKER}
Das komplette gesprochene Transkript, wortwörtlich. EINE Zeile pro gesprochener Sinneinheit/Atemzug (dort umbrechen, wo der Sprecher absetzt oder Luft holt). Jede Zeile beginnt mit dem Timestamp [mm:ss]. Keine Überschriften, keine Kommentare, keine Sprecher-Labels — nur Timestamp-Zeilen.

${ANATOMY_MARKER}
## Delivery-Statistik
- Wörter pro Zeile: min … · Median … · max …
- Geschätzte WPM (Wörter pro Minute): …
- Sprechtempo-Charakteristik: … (gleichmäßig? Sprints mit harten Stopps? wo zieht das Tempo an?)
- Pausen-Stellen: [mm:ss] — wozu die Pause dient (Betonung, Beat-Wechsel, Nachwirken lassen)

## Hook-Delivery
### Sekunde 0-3
- Exakter Wortlaut: „…"
- Satzbau-Analyse: … (Satzart, Wortstellung, was zuerst kommt)
- Stimme/Betonung: … (welche Wörter betont, Tonhöhe, Energie, Tempo)
### Sekunde 0-15
- Exakter Wortlaut: „…"
- Satzbau-Analyse: …
- Stimme/Betonung: …

## Übergangsphrasen-Inventar
- [mm:ss] „wortwörtliche Phrase" — Funktion (z.B. Wechsel zu Schritt 2, Spannungs-Reset, Open Loop)
(ALLE Phrasen auflisten, mit denen der Creator zwischen Beats wechselt — z.B. „Und jetzt kommt's:", „Das Verrückte:", „But here's the thing:")

## CTA-Delivery
- Exakter Wortlaut: „…"
- Position: [mm:ss] (Anfang/Mitte/Ende, vor/nach welchem Beat)
- Framing: … (Befehl? Einladung? Belohnungs-Versprechen? Follow-Gate?)

## Rhetorik-Moves
- Direkte Ansprache: … (wortwörtliche Beispiele)
- Rhetorische Fragen: [mm:ss] „…"
- Zahlen-Nutzung: … (welche Zahlen, wie eingesetzt)
- Satzlängen-Rhythmus: … (z.B. kurz/kurz/lang — mit wortwörtlichem Beispiel)`;

/* ── Antwort in die zwei Sektionen splitten (wirft bei kaputter Struktur) ──── */
export function splitScriptAnatomy(text) {
  const ti = text.indexOf(TRANSCRIPT_MARKER);
  const ai = text.indexOf(ANATOMY_MARKER);
  if (ti === -1 || ai === -1 || ai < ti) {
    throw new Error(`script-anatomy: Marker fehlen in der Gemini-Antwort (erwartet ${TRANSCRIPT_MARKER} … ${ANATOMY_MARKER})`);
  }
  const transcript = text.slice(ti + TRANSCRIPT_MARKER.length, ai).trim();
  const anatomy = text.slice(ai + ANATOMY_MARKER.length).trim();
  if (!transcript) throw new Error('script-anatomy: Transkript-Sektion ist leer');
  if (!anatomy) throw new Error('script-anatomy: Anatomie-Sektion ist leer');
  return { transcript, anatomy };
}

/* ── Metadaten-Kopf: genau eine H1 (Titel), danach die Eckdaten als Liste ─── */
export function formatDuration(sec) {
  if (!Number.isFinite(sec)) return null;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** meta: { id, url, file, title, channel, duration_s, upload_date } (Felder dürfen fehlen). */
export function renderHeader(meta = {}, { profile, model, note } = {}) {
  const v = (x) => (x === null || x === undefined || x === '' ? 'unbekannt' : x);
  const lines = [
    `# ${meta.title || meta.id || 'Unbenanntes Video'}`,
    '',
    `- **Kanal:** ${v(meta.channel)}`,
    `- **Dauer:** ${v(formatDuration(meta.duration_s))}`,
    `- **Upload:** ${v(meta.upload_date)}`,
    meta.file ? `- **Datei:** ${meta.file}` : `- **URL:** ${v(meta.url)}`,
    ...(meta.id && !meta.file ? [`- **Video-ID:** ${meta.id}`] : []),
    `- **Profil:** ${v(profile)}`,
    `- **Modell:** ${v(model)}`,
    `- **Analysiert:** ${new Date().toISOString().slice(0, 10)}`,
  ];
  if (note) lines.push('', `> ${note}`);
  return lines.join('\n') + '\n\n';
}

/* ── Modell-Markdown säubern: Vorwort/Codezaun weg, keine H1, keine Linien, keine Gedankenstriche ── */
export function cleanMarkdown(text) {
  let t = String(text || '')
    .replace(/^\s*(Absolut|Sure|Klar|Hier ist|Here is|Certainly|Of course|Gerne)[^\n]*\n+/i, '')
    .trim();
  // Codezaun um die ganze Antwort entfernen (nur wenn die Antwort damit beginnt)
  if (/^```(?:markdown|md)?\s*\n/i.test(t)) t = t.replace(/^```(?:markdown|md)?\s*\n/i, '').replace(/\n?```\s*$/, '').trim();
  const out = [];
  let inCode = false;
  for (let line of t.split('\n')) {
    if (/^\s*```/.test(line)) { inCode = !inCode; out.push(line); continue; }
    if (inCode) { out.push(line); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) continue;          // horizontale Linie
    if (/^#\s/.test(line)) line = '#' + line;                         // H1 → H2 (die H1 ist der Titel im Kopf)
    line = line
      .replace(/(\d)\s*[–—]\s*(\d)/g, '$1-$2')                           // Spannen: 3–5 → 3-5
      .replace(/\s+[–—]\s+/g, ', ')                                     // Einschub: " – " → ", "
      .replace(/[–—]/g, '-');
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ── Datei-Renderer für script-anatomy (Kopf wie oben, Inhalt unverändert) ─── */
export function renderTranscriptMd(id, source, transcript, meta = null, model = null) {
  const m = meta || (/^https?:/.test(source) ? { id, url: source } : { id, file: source, title: id });
  return renderHeader(m, { profile: 'script-anatomy (Verbatim-Transkript)', model }) + `${transcript}\n`;
}

export function renderAnatomyMd(id, source, anatomy, model, meta = null) {
  const m = meta || (/^https?:/.test(source) ? { id, url: source } : { id, file: source, title: id });
  return renderHeader(m, { profile: 'script-anatomy', model }) + `${anatomy}\n`;
}

/* ── Gemeinsame Formatregeln für die Markdown-Profile wissen und content ───── */
const FORMAT_RULES = `Formatregeln:
- Keine Überschrift der Ebene 1 (#). Nutze genau die Abschnitte unten als Ebene 2 (##), in dieser Reihenfolge und mit genau diesen Titeln. Darunter bei Bedarf Ebene 3 (###).
- Keine horizontalen Linien (---).
- Keine Gedankenstriche (das lange oder mittellange Strichzeichen). Nutze stattdessen Punkt, Komma, Doppelpunkt oder Klammern. Spannen schreibst du mit "bis" oder einem normalen Bindestrich.
- Kein Vorwort, kein Schlusswort, kein Codeblock um die ganze Antwort.
- Ein Abschnitt ohne Inhalt bekommt nur die Zeile „Nichts dazu im Video.“
- Timestamps im Format [mm:ss], ab einer Stunde [h:mm:ss].`;

/* ── wissen: Inhalt lernen und anwenden ────────────────────────────────────── */
export const WISSEN_PROMPT = `Du wertest dieses Video so aus, dass jemand den Inhalt lernen und anwenden kann, ohne es selbst anzusehen (Tutorial, Talk, Best-Practice-Video). Bild und Ton zählen gleich: Was gezeigt wird (Bildschirm, Folien, Code, Einstellungen, Diagramme), gehört genauso dazu wie das Gesagte.

Sprache: Deutsch. Wörtliche Zitate bleiben in der Originalsprache des Sprechers.

Inhaltliche Regeln:
- Erfinde nichts. Was du nicht sicher hörst oder siehst, gehört unter „Offene oder unklare Stellen“.
- Trenne strikt: Die Abschnitte „Kernaussage“, „Tipps und Schritte“, „Werkzeuge, Befehle, Links und Zahlen“ und „Offene oder unklare Stellen“ enthalten ausschließlich, was im Video gesagt oder gezeigt wird. Deine eigene Bewertung, Kontext oder Kritik steht nur in „Einordnung (Modell)“.
- Lieber vollständig als knapp: Nimm jeden konkreten Tipp, Schritt, jede Regel und jede Warnung auf, auch kleine. Fasse nicht mehrere Tipps zu einem zusammen. Allgemeines Gerede ohne konkreten Inhalt lässt du weg.
- Der Timestamp steht an der Stelle, an der der Tipp im Video beginnt.

${FORMAT_RULES}

Abschnitte:

## Kernaussage
Genau zwei Sätze: worum es geht und was die zentrale Botschaft des Sprechers ist.

## Tipps und Schritte
Nummerierte Liste in der Reihenfolge des Videos, jeder Eintrag genau so:
1. **[mm:ss] Kurztitel des Tipps**
   - Was: was genau zu tun oder zu beachten ist, konkret genug zum Nachmachen (Werte, Einstellungen, Reihenfolge, gezeigte Beispiele).
   - Warum: die Begründung laut Sprecher. Nennt er keine, schreibe „Keine Begründung im Video.“
   - Zitat: „kurzes wörtliches Zitat in Originalsprache, höchstens etwa 20 Wörter“

## Werkzeuge, Befehle, Links und Zahlen
Gruppiert unter ### Werkzeuge, ### Befehle und Code, ### Links und Quellen, ### Zahlen und Werte. Jeder Eintrag als Listenpunkt mit [mm:ss] und einem Halbsatz Kontext. Befehle, Code, Dateinamen und Einstellungen exakt wie gezeigt oder gesagt, in \`Backticks\`. Leere Gruppen lässt du weg.

## Offene oder unklare Stellen
Was akustisch oder visuell nicht sicher erkennbar war, was der Sprecher offen lässt oder nur ankündigt, Widersprüche im Video, Verweise auf Inhalte außerhalb des Videos (anderes Video, Kurs, Link in der Beschreibung).

## Einordnung (Modell)
Deine eigene Einschätzung, ausdrücklich nicht aus dem Video: für wen das taugt, welche Voraussetzungen fehlen, was umstritten oder veraltet sein könnte, was du ergänzen würdest. Höchstens fünf Listenpunkte.`;

/* ── content: Video als Content-Vorbild (früherer Standard) ────────────────── */
export const CONTENT_PROMPT = `Du analysierst dieses Video als Content-Vorbild für ein YouTube-Content-System (Bild, Ton und Ablauf zusammen). Antworte auf DEUTSCH, kompakt und strukturiert. Wörtliche Zitate in Originalsprache.

Inhaltliche Regeln:
- Erfinde nichts. Unsicheres kennzeichnest du als unsicher.
- Trenne strikt: Die ersten fünf Abschnitte beschreiben nur, was im Video zu sehen und zu hören ist. Deine Bewertung und Empfehlungen stehen nur im letzten Abschnitt „Hebel zum Nachbauen (Einordnung, Modell)“.
- Grobe Timestamps reichen.

${FORMAT_RULES}

Abschnitte:

## Worum es geht und für wen
Zwei bis drei Sätze Thema, dann die erkennbare Zielgruppe.

## Hook (erste 30 Sekunden)
Gesprochener Inhalt sinngemäß, On-Screen-Text wörtlich, was visuell zu sehen ist, welcher Hook-Mechanismus greift (Curiosity-Gap, Kontrast, Pattern-Interrupt, Versprechen ...).

## Struktur und Kapitel
Kapitel mit groben Timestamps.

## Visuals
Format (Talking-Head, Screen-Recording, Diagramme, B-Roll), Schnitt-Tempo, gezeigte Diagramme, Tabellen und Screenshots mit ihrem INHALT (nicht nur „ein Diagramm“), Branding und Look.

## Kernaussagen
Die inhaltlichen Aussagen des Videos als Liste.

## Hebel zum Nachbauen (Einordnung, Modell)
Die stärksten Thumbnail- und Hook-Hebel und was davon übertragbar ist, konkret fürs Nachbauen.`;

export const PROFILE_PROMPTS = { wissen: WISSEN_PROMPT, content: CONTENT_PROMPT };
export const PROFILE_NOTES = {
  wissen: 'Alle Abschnitte außer „Einordnung (Modell)“ geben nur wieder, was im Video gesagt oder gezeigt wird.',
  content: 'Alle Abschnitte außer „Hebel zum Nachbauen (Einordnung, Modell)“ beschreiben nur, was im Video zu sehen und zu hören ist.',
};

/* ── edit-anatomy: Schnitt-Anatomie für den 1:1-Nachbau eines Kurzvideos (Markdown, nur analyze-file-gemini.mjs) ── */
export const EDIT_ANATOMY_PROMPT = `Du analysierst dieses Kurzvideo (9:16) als Cutter, der den Schnitt 1:1 nachbauen soll. Antworte auf DEUTSCH, Zitate aus dem Video wörtlich in Originalsprache. Erfinde NICHTS: Was du nicht sicher siehst oder hörst, markierst du mit „unsicher“. Zeitangaben immer als Sekunden mit einer Nachkommastelle.

Liefere genau diese Abschnitte:

## 1. Überblick
Länge, Thema in einem Satz, Format (Talking Head, Screen, B-Roll-Anteil in Prozent), Gesamtwirkung in drei Adjektiven.

## 2. Aufnahme und Licht
Kleidung und Farbe, Hintergrund, Lichtrichtung, Lichtfarben (auch farbiges Hintergrundlicht), Kameraabstand, Tiefenschärfe, Farbstimmung (Grading: Kontrast, Sättigung, Hauttöne, Vignette).

## 3. Schnittliste
Tabelle mit einer Zeile je Einstellung: Start | Ende | Bildinhalt | Bildausschnitt (nah/halbnah/weit, Zoomstufe in Prozent) | Übergang zur nächsten Einstellung (harter Schnitt, Zoom-Punch, Whip, Blur …) | Grund für den Schnitt (Satzende, Betonung, Pointe …).
Danach: Anzahl Schnitte, Schnitte pro 10 Sekunden, längste und kürzeste Einstellung.

## 4. Bewegung im Bild
Alle digitalen Zooms, Punch-ins, Shakes, Kamerafahrten, Speed-Ramps mit Zeitpunkt, Stärke in Prozent, Dauer und Kurve (hart, weich, mit Überschwinger).

## 5. Captions
Schrift (Stil beschreiben: Breite, Gewicht, Groß/Klein), Größe relativ zur Bildhöhe, Position, Farben, Kontur/Schatten/Leuchten (genau beschreiben: Stärke, Radius, Farbe), Wörter pro Einblendung, Einblendlogik (ganzer Satzteil, Wort für Wort, Karaoke), Einblend-Animation (Skalierung von/auf in Prozent, Dauer, Überschwinger, Unschärfe, Einrasten der ganzen Zeile), Abgang, welche Wörter farbig hervorgehoben werden und nach welcher Regel, Pausen ohne Caption.

## 6. Inserts, Grafiken, B-Roll
Jede Einblendung mit Zeitraum, Inhalt, Art (Screenshot, UI-Nachbau, Stock, AI-Bild, Emoji, Pfeil, Rahmen, Text-Karte), Position, Animation rein und raus, ob die Captions dabei weiterlaufen.

## 7. Sound
Musik (Stimmung, Tempo, Lautstärke relativ zur Stimme, Wechsel), Soundeffekte mit Zeitpunkt und dem Bild-Ereignis, das sie begleiten (Whoosh, Pop, Riser, Hit, Klick), Stille als Stilmittel.

## 8. Hook und Aufbau
Was passiert in den ersten 3 Sekunden (Bild, Text, Ton), Spannungsbogen, Schluss und Call-to-Action mit Zeitpunkt.

## 9. Das Handwerk dahinter
Die 5 Entscheidungen, die diesen Schnitt am stärksten prägen, jeweils so formuliert, dass ein Cutter sie in Premiere oder After Effects umsetzen kann (konkrete Werte).`;
