#!/usr/bin/env bash
# export-md.sh — legt Transkript + visuelle Analyse eines ingesteten Videos als
# sauber benannte MD-Dateien im Download-Ordner ab.
#
# Usage: export-md.sh <video-id> [zielordner]   (default: ~/Downloads)
# Quelle: der Video-Ordner unter $VIDEO_INGEST_OUTPUT_DIR/video-ingest/ (default ./output im
#   Arbeitsverzeichnis), gefunden über die Video-ID in metadata.json (oder alter Ordnername <id>/)
#   (transcript.md|txt, visual-analysis.md, understanding.md, content-analyse.md);
#   Analysen zusätzlich unter $VIDEO_INGEST_ANALYSIS_DIR, falls gesetzt
# Schreibt: <slug>-TRANSKRIPT.md + <slug>-VISUELLE-ANALYSE.md (Fallback: <slug>-VERSTAENDNIS.md)
#   + <slug>-CONTENT-ANALYSE.md, falls vorhanden

set -euo pipefail

VID="${1:?Usage: export-md.sh <video-id> [zielordner]}"
DEST="${2:-$HOME/Downloads}"
mkdir -p "$DEST"

OUTROOT="${VIDEO_INGEST_OUTPUT_DIR:-output}"; [[ "$OUTROOT" = /* ]] || OUTROOT="$PWD/$OUTROOT"
# Analysen (Weg B) können separat liegen: $VIDEO_INGEST_ANALYSIS_DIR
ANAROOT="${VIDEO_INGEST_ANALYSIS_DIR:-$OUTROOT/video-ingest}"; [[ "$ANAROOT" = /* ]] || ANAROOT="$PWD/$ANAROOT"

# Ordner über die Video-ID finden (neuer Name mit metadata.json oder alter Name <id>/)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TITLE=""
find_dir(){ node "$SCRIPT_DIR/video-meta.mjs" --find "$VID" --base "$1" 2>/dev/null || true; }
LOCAL="$(find_dir "$OUTROOT/video-ingest" | sed -n 1p)"; [ -n "$LOCAL" ] || LOCAL="$OUTROOT/video-ingest/$VID"
ANA="$(find_dir "$ANAROOT" | sed -n 1p)"; [ -n "$ANA" ] || ANA="$ANAROOT/$VID"
TITLE="$(find_dir "$OUTROOT/video-ingest" | sed -n 2p)"; [ -n "$TITLE" ] || TITLE="$(find_dir "$ANAROOT" | sed -n 2p)"

# Titel ermitteln (für Dateinamen)
[ -z "$TITLE" ] && [ -f "$LOCAL/metadata.txt" ] && TITLE="$(sed -n 's/^title=//p' "$LOCAL/metadata.txt" | head -1)"
[ -z "$TITLE" ] && TITLE="$VID"

# Slug: lowercase, Umlaute → ascii, nicht-alnum → '-' (POSIX-safe via tr), squeeze, trim, max 60
SLUG="$(printf '%s' "$TITLE" \
  | tr '[:upper:]' '[:lower:]' \
  | sed -e 's/ä/ae/g; s/ö/oe/g; s/ü/ue/g; s/ß/ss/g' \
  | tr -c 'a-z0-9' '-' \
  | tr -s '-' \
  | sed -e 's/^-*//; s/-*$//' \
  | cut -c1-60 | sed 's/-*$//')"
[ -z "$SLUG" ] && SLUG="$VID"

WROTE=()

# --- Transkript: bevorzugt transcript.md, sonst transcript.txt (umhüllen) ---
T_DEST="$DEST/$SLUG-TRANSKRIPT.md"
if [ -f "$LOCAL/transcript.md" ]; then
  cp "$LOCAL/transcript.md" "$T_DEST"; WROTE+=("$T_DEST")
elif [ -s "$LOCAL/transcript.txt" ]; then
  { printf '# %s\n\n- **Video-ID:** %s\n- **Inhalt:** Transkript aus Untertiteln (eine Zeile pro Cue zusammengeführt)\n\n' "$TITLE" "$VID";
    cat "$LOCAL/transcript.txt"; printf '\n'; } > "$T_DEST"
  WROTE+=("$T_DEST")
else
  echo "  ⚠ Kein Transkript gefunden ($LOCAL/transcript.md|.txt) — übersprungen." >&2
fi

# --- Visuelle Analyse: bevorzugt visual-analysis.md, sonst understanding.md (Weg B) ---
if [ -f "$LOCAL/visual-analysis.md" ]; then
  V_DEST="$DEST/$SLUG-VISUELLE-ANALYSE.md"
  cp "$LOCAL/visual-analysis.md" "$V_DEST"; WROTE+=("$V_DEST")
elif [ -f "$ANA/understanding.md" ] || [ -f "$LOCAL/understanding.md" ]; then
  V_DEST="$DEST/$SLUG-VERSTAENDNIS.md"
  U="$ANA/understanding.md"; [ -f "$U" ] || U="$LOCAL/understanding.md"
  cp "$U" "$V_DEST"; WROTE+=("$V_DEST")
  echo "  ℹ Keine visual-analysis.md — stattdessen Gemini-Verständnis exportiert." >&2
else
  echo "  ⚠ Keine visuelle Analyse gefunden ($LOCAL/visual-analysis.md, $ANA/understanding.md) — übersprungen." >&2
fi

# --- Content-Analyse (Profil content), falls vorhanden ---
C="$ANA/content-analyse.md"; [ -f "$C" ] || C="$LOCAL/content-analyse.md"
if [ -f "$C" ]; then
  C_DEST="$DEST/$SLUG-CONTENT-ANALYSE.md"
  cp "$C" "$C_DEST"; WROTE+=("$C_DEST")
fi

if [ ${#WROTE[@]} -eq 0 ]; then
  echo "✗ Nichts exportiert — wurde das Video schon ingestet (ingest.sh / analyze-gemini.mjs)?" >&2
  exit 1
fi

echo "✅ Export → $DEST"
for f in "${WROTE[@]}"; do echo "   • $(basename "$f")"; done
