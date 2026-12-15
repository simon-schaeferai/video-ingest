#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   analyze-gemini.mjs — NATIVES Video-Verständnis via Gemini (Bild + Ton + Ablauf
   in EINEM Call). Schickt die YouTube-URL direkt an Gemini → Markdown im
   Video-Ordner. Kein Frame-Sampling, keine lokale Download-/ffmpeg-Pipeline nötig.

   Auth: FAL_KEY aus env, ./.env oder <skill>/.env. Nie loggen.
   Modell: FAL_VIDEO_MODEL (default google/gemini-3.8-flash — video-fähig).
   Usage: node scripts/analyze-gemini.mjs "<youtube-url>" [--profile wissen|content|script-anatomy] [--outdir <pfad>] [--force]

   Profil (default wissen):
     wissen  → understanding.md: Inhalt lernen (Kernaussage, alle Tipps mit [mm:ss],
               Was/Warum/Zitat, Werkzeuge/Befehle/Links/Zahlen, offene Stellen,
               getrennt davon die Einordnung des Modells).
     content → content-analyse.md: Video als Content-Vorbild (Hook, Struktur,
               Visuals, Kernaussagen, Hebel zum Nachbauen).
   Ordner: <YYYY-MM-DD>-<kanal>-<titel>/ (Upload-Datum) mit metadata.json, siehe
     video-meta.mjs. Jede Ausgabe beginnt mit dem Metadaten-Kopf (Titel als H1).
   Existiert die Zieldatei schon, wird sie wiederverwendet (kein bezahlter Call);
     --force analysiert neu.
   --profile script-anatomy → statt understanding.md entstehen
     transcript-verbatim.md (wortwörtlich, [mm:ss]/Zeile) + script-anatomy.md
     (Delivery-Statistik, Hook-Delivery, Übergangsphrasen, CTA, Rhetorik-Moves).
   --outdir <pfad> → Output-Basis umleiten (Script hängt den Video-Ordner selbst an);
     default: $VIDEO_INGEST_ANALYSIS_DIR bzw. ./output/video-ingest.
   SCRIPT_ANATOMY_LONGFORM=1 → bei langen Videos nur die ersten 8 und letzten 2 Minuten
     wörtlich transkribieren (sonst sprengt das Verbatim das Output-Limit); die Anatomie
     läuft weiter übers ganze Video.
   ═══════════════════════════════════════════════════════════════════════════ */

import { writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseCliArgs, SCRIPT_ANATOMY_PROMPT, LONGFORM_ADDON, splitScriptAnatomy, renderTranscriptMd, renderAnatomyMd,
  PROFILE_PROMPTS, PROFILE_FILES, PROFILE_NOTES, renderHeader, cleanMarkdown } from './profiles.mjs';
import { falVideoRouter, falVideoModel, loadEnvValue, analysisDir } from './fal-router.mjs';
import { fetchVideoMeta, resolveVideoDir } from './video-meta.mjs';

const CWD = process.cwd();

async function loadKey() {
  return loadEnvValue(['GEMINI_API_KEY', 'GOOGLE_API_KEY']);
}

const args = parseCliArgs(process.argv.slice(2));
const { positional, outdir, force } = args;
const URL_ = positional[0];
if (!URL_) { console.error('Usage: analyze-gemini.mjs "<youtube-url>" [--profile wissen|content|script-anatomy] [--outdir <pfad>] [--force]'); process.exit(2); }
if (args.profile === 'edit-anatomy') { console.error('Profil edit-anatomy gibt es nur für lokale Dateien → analyze-file-gemini.mjs <datei> --profile edit-anatomy'); process.exit(2); }
const profile = args.profile || 'wissen';
const IS_ANATOMY = profile === 'script-anatomy';
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

// Metadaten (anonym per yt-dlp, sonst oEmbed) und findbarer Ordner, vorhandener wird wiederverwendet.
const outBase = outdir ? resolve(CWD, outdir) : analysisDir();
const { dir: out, meta } = await resolveVideoDir(outBase, await fetchVideoMeta(URL_));
const rel = (p) => p.replace(CWD + '/', '');
const targets = IS_ANATOMY ? ['transcript-verbatim.md', 'script-anatomy.md'] : [PROFILE_FILES[profile]];
// Wiederverwenden nur, wenn die Datei schon im aktuellen Format dieses Profils vorliegt
// (ein understanding.md aus der Zeit vor den Profilen wird neu erzeugt).
const current = (f) => existsSync(join(out, f)) && (IS_ANATOMY || readFileSync(join(out, f), 'utf8').slice(0, 1500).includes(`- **Profil:** ${profile}\n`));
if (!force && targets.every(current)) {
  console.log(`↩︎ vorhanden, kein neuer Call (--force analysiert neu) → ${targets.map((f) => rel(join(out, f))).join(' + ')}`);
  process.exit(0);
}

// Über 60 Minuten lehnt der Router ab (Fal 400, getestet 19.08.2026): vorher abbrechen statt warten.
if (meta.duration_s > 3600) {
  console.error(`✗ Video ist ${Math.round(meta.duration_s / 60)} Minuten lang, Weg B schafft höchstens 60. Video vorher teilen (Weg C mit --outdir je Teil) oder Weg A nutzen.`);
  process.exit(1);
}

const PROVIDER = (process.env.VIDEO_INGEST_PROVIDER || 'fal').toLowerCase();
const promptText = IS_ANATOMY ? SCRIPT_ANATOMY_PROMPT + (process.env.SCRIPT_ANATOMY_LONGFORM === '1' ? LONGFORM_ADDON : '') : PROFILE_PROMPTS[profile];
// wissen listet jeden Tipp einzeln auf und braucht mehr Platz als der frühere Kurzüberblick.
const MAX_TOKENS = profile === 'wissen' ? 16384 : 8192;
const TEMP = IS_ANATOMY ? 0.2 : 0.3;
const LABEL = PROVIDER === 'fal' ? `Fal · ${falVideoModel()}` : `Gemini ${MODEL}`;
let text = '';

if (PROVIDER === 'fal') {
  // Standard: Fals OpenRouter-Video-Router — ein FAL_KEY reicht für alles.
  try {
    text = await falVideoRouter(promptText, { videoUrls: [URL_], maxTokens: MAX_TOKENS, temperature: TEMP });
  } catch (e) {
    console.error(`Fal-Router fehlgeschlagen (${e.status ?? '?'}): ${e.message}`);
    process.exit(1);
  }
} else {
  // Fallback: direkter Gemini-Key (VIDEO_INGEST_PROVIDER=gemini).
  const KEY = await loadKey();
  if (!KEY) { console.error('GEMINI_API_KEY fehlt → in .env eintragen.'); process.exit(1); }
  const body = {
    contents: [{ parts: [{ fileData: { fileUri: URL_ } }, { text: promptText }] }],
    generationConfig: { temperature: TEMP, maxOutputTokens: MAX_TOKENS },
  };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) { console.error(`Gemini ${res.status} (Modell ${MODEL}): ${(await res.text()).slice(0, 400)}`); process.exit(1); }
  const data = await res.json();
  text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
}
// Fal/OpenRouter hängt gelegentlich ein Konversations-Vorwort + ```markdown-Zaun an → entschälen.
if (PROVIDER === 'fal') {
  text = text
    .replace(/^\s*(Absolut|Sure|Klar|Hier ist|Here is|Certainly|Of course|Gerne)[^\n]*\n+/i, '')
    .replace(/^```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
}
if (!text) { console.error('Leere Antwort vom Provider.'); process.exit(1); }

if (IS_ANATOMY) {
  let sections;
  try { sections = splitScriptAnatomy(text); }
  catch (e) { console.error(e.message + '\n' + text.slice(0, 300)); process.exit(1); }
  await writeFile(join(out, 'transcript-verbatim.md'), renderTranscriptMd(meta.id, URL_, sections.transcript, meta, LABEL), 'utf8');
  await writeFile(join(out, 'script-anatomy.md'), renderAnatomyMd(meta.id, URL_, sections.anatomy, LABEL, meta), 'utf8');
  console.log(`✅ Script-Anatomie → ${rel(join(out, 'transcript-verbatim.md'))} + ${rel(join(out, 'script-anatomy.md'))}  (${text.length} Zeichen, ${LABEL})`);
} else {
  const file = join(out, PROFILE_FILES[profile]);
  await writeFile(file, renderHeader(meta, { profile, model: LABEL, note: PROFILE_NOTES[profile] }) + cleanMarkdown(text) + '\n', 'utf8');
  console.log(`✅ Analyse (${profile}, ${LABEL}) → ${rel(file)}  (${text.length} Zeichen)`);
}
