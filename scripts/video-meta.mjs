#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   video-meta.mjs: Metadaten eines Videos holen und den findbaren Ablageordner
   bestimmen. Genutzt von analyze-gemini.mjs, transcribe-gemini.mjs, ingest.sh
   und export-md.sh, damit alle Wege denselben Ordner pro Video treffen.

   Metadaten: yt-dlp --dump-json --skip-download, IMMER anonym (--no-cookies
   --no-cookies-from-browser). Scheitert yt-dlp, liefert YouTube-oEmbed (anonym,
   ohne Key) wenigstens Titel und Kanal. Ohne beides bleibt nur die Video-ID.

   Ordner: <YYYY-MM-DD>-<kanal-slug>-<titel-slug>/ (Upload-Datum, damit der Name
   stabil bleibt; ohne Upload-Datum das Analysedatum). Die Video-ID steht in
   metadata.json im Ordner. Wiederverwendung: Ein Ordner, der schon zu dieser ID
   gehört (alter Name <id>/ oder neuer Name mit passender metadata.json), wird
   weiterbenutzt und bei Bedarf auf den neuen Namen umbenannt, nie doppelt angelegt.

   CLI (für die Bash-Scripts):
     node video-meta.mjs <url> --base <ordner>   → Zeilen: Ordner, Video-ID, Titel
     node video-meta.mjs --find <id> --base <ordner> → Zeilen: Ordner, Titel (Exit 1, wenn keiner)
   ═══════════════════════════════════════════════════════════════════════════ */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, readdir, mkdir, rename } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const exec = promisify(execFile);

export function youtubeId(url) {
  return (url.match(/[?&]v=([\w-]{6,})/) || url.match(/youtu\.be\/([\w-]{6,})/) || url.match(/\/(?:shorts|live|embed)\/([\w-]{6,})/) || [])[1] || null;
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

// Umlaute ausschreiben, Akzente weg, alles außer a-z0-9 wird zu "-", gekürzt auf max Zeichen.
export function slugify(s, max = 60) {
  const base = String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base.slice(0, max).replace(/-+$/g, '');
}

function isoDate(yyyymmdd) {
  const m = String(yyyymmdd || '').match(/^(\d{4})(\d{2})(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Metadaten zu einer Video-URL. Wirft nie; fehlende Felder bleiben null. */
export async function fetchVideoMeta(url) {
  const meta = { id: youtubeId(url), url, title: null, channel: null, duration_s: null, upload_date: null, meta_source: null };
  try {
    // SICHERHEIT: anonym, nie Account-Cookies oder Login (Account-Sperre).
    const { stdout } = await exec('yt-dlp', ['--no-cookies', '--no-cookies-from-browser', '--no-warnings', '--no-playlist', '--skip-download', '--dump-json', url],
      { timeout: 60000, maxBuffer: 1 << 26 });
    const j = JSON.parse(stdout.split('\n').find((l) => l.trim().startsWith('{')) || '{}');
    Object.assign(meta, {
      id: j.id || meta.id,
      url: j.webpage_url || url,
      title: j.title || null,
      channel: j.channel || j.uploader || null,
      duration_s: Number.isFinite(j.duration) ? Math.round(j.duration) : null,
      upload_date: isoDate(j.upload_date),
      meta_source: 'yt-dlp',
    });
    return meta;
  } catch (e) {
    console.error(`ℹ yt-dlp-Metadaten nicht verfügbar (${String(e.stderr || e.message).split('\n')[0].slice(0, 160)}), versuche oEmbed.`);
  }
  if (meta.id) {
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${meta.id}`)}`);
      if (r.ok) {
        const j = await r.json();
        Object.assign(meta, { title: j.title || null, channel: j.author_name || null, meta_source: 'oembed' });
      }
    } catch {}
  }
  return meta;
}

export function folderName(meta) {
  const date = meta.upload_date || today();
  const parts = [date, slugify(meta.channel, 30), slugify(meta.title, 60)].filter(Boolean);
  if (parts.length === 1) parts.push(slugify(meta.id, 40) || 'video');
  return parts.join('-');
}

async function readMetaJson(dir) {
  try { return JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf8')); } catch { return null; }
}

/** Vorhandenen Ordner zu dieser Video-ID unter base finden (neuer oder alter Name). */
export async function findVideoDir(base, id) {
  if (!id || !existsSync(base)) return null;
  const entries = await readdir(base, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = join(base, e.name);
    const m = await readMetaJson(dir);
    if (m?.id === id) return dir;
  }
  // Alter Name: Ordner heißt nur wie die Video-ID.
  const legacy = join(base, id);
  return existsSync(legacy) ? legacy : null;
}

/**
 * Ordner für dieses Video unter base bestimmen, anlegen und metadata.json schreiben.
 * Gibt { dir, meta } zurück; meta ist mit einer vorhandenen metadata.json zusammengeführt
 * (neue Werte gewinnen, fehlende neue Werte überschreiben vorhandene nicht).
 */
export async function resolveVideoDir(base, fresh) {
  base = resolve(base);
  await mkdir(base, { recursive: true });
  const existing = await findVideoDir(base, fresh.id);
  const old = existing ? (await readMetaJson(existing)) || {} : {};
  const meta = { ...old };
  for (const [k, v] of Object.entries(fresh)) if (v !== null && v !== undefined) meta[k] = v;

  let name = folderName(meta);
  let dir = join(base, name);
  if (existsSync(dir) && dir !== existing) {
    const other = await readMetaJson(dir);
    if (other?.id && other.id !== meta.id) { name = `${name}-${slugify(meta.id, 40)}`; dir = join(base, name); }
  }
  if (existing && existing !== dir) {
    if (!existsSync(dir)) {
      await rename(existing, dir);
      console.error(`ℹ Ordner umbenannt: ${existing.split('/').pop()} → ${name}`);
    } else {
      dir = existing; // Zielname belegt: lieber den alten Ordner weiterbenutzen als zusammenführen
    }
  }
  await mkdir(dir, { recursive: true });
  meta.folder = dir.split('/').pop();
  await writeFile(join(dir, 'metadata.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  return { dir, meta };
}

// CLI: argv[1] über realpath auflösen (Skill liegt hinter einem Symlink).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const base = opt('--base');
  if (!base) { console.error('Usage: video-meta.mjs <url> --base <ordner> | --find <id> --base <ordner>'); process.exit(2); }
  const findId = opt('--find');
  if (findId) {
    const dir = await findVideoDir(resolve(base), findId);
    if (!dir) process.exit(1);
    const m = await readMetaJson(dir);
    console.log(dir);
    console.log(m?.title || '');
  } else {
    const url = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--base');
    if (!url) { console.error('Usage: video-meta.mjs <url> --base <ordner>'); process.exit(2); }
    const { dir, meta } = await resolveVideoDir(base, await fetchVideoMeta(url));
    console.log(dir);
    console.log(meta.id || '');
    console.log(meta.title || '');
  }
}
