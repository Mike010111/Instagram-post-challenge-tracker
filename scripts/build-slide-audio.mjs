#!/usr/bin/env node
/**
 * Builds trimmed, lightweight AAC (.m4a) per-slide soundtrack clips for 2026 Wrapped
 * from local audio files placed in ./music-raw/ and writes public/wrapped-assets/audio/manifest.json.
 *
 * Usage:
 *   node scripts/build-slide-audio.mjs
 *
 * Place your local Noize MC audio files (.mp3 / .m4a / .wav / .flac / .ogg) into ./music-raw/
 * named by slide number (e.g. 01.mp3 .. 09.mp3, 13.mp3 .. 15.mp3) or song name keyword.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RAW_DIR = path.join(ROOT, "music-raw");
const OUT_DIR = path.join(ROOT, "public", "wrapped-assets", "audio");
const MANIFEST_PATH = path.join(OUT_DIR, "manifest.json");

export const SLIDE_TRACK_SPECS = [
  { slide: 1, slug: "slide-01-grabli", keywords: ["01", "грабли", "grabli"], start: "00:00:30", end: "00:01:30" },
  { slide: 2, slug: "slide-02-yes-future", keywords: ["02", "yes future", "yes_future", "yes-future"], start: "00:00:52", end: "00:01:20" },
  { slide: 3, slug: "slide-03-detka-poslushai", keywords: ["03", "детка", "detka"], start: "00:00:00", end: "00:00:26" },
  { slide: 4, slug: "slide-04-ustroi-destroi", keywords: ["04", "дестрой", "destroy", "destroi"], start: "00:00:52", end: "00:01:21" },
  { slide: 5, slug: "slide-05-nam-ne-ponyat", keywords: ["05", "нам не понять", "nam ne ponyat", "ponyat"], start: "00:00:20", end: "00:01:46" },
  { slide: 6, slug: "slide-06-plus-minus-0", keywords: ["06", "+-0", "±0", "плюс минус", "plus"], start: "00:01:20", end: "00:01:43" },
  { slide: 7, slug: "slide-07-kakaya-zhalost", keywords: ["07", "жалость", "zhalost"], start: "00:00:09", end: "00:01:02" },
  { slide: 8, slug: "slide-08-govoryashie-golovy", keywords: ["08", "говорящие", "головы", "golovy"], start: "00:00:20", end: "00:01:20" },
  { slide: 9, slug: "slide-09-shkolotoi", keywords: ["09", "школотой", "shkolot"], start: "00:01:03", end: "00:01:44" },
  { slide: 13, slug: "slide-13-obshaga", keywords: ["13", "общага", "obshaga"], start: "00:00:00", end: "00:00:33" },
  { slide: 14, slug: "slide-14-make-some-noize", keywords: ["14", "make some noize", "make_some", "make-some"], start: "00:00:20", end: "00:00:41" },
  { slide: 15, slug: "slide-15-sam", keywords: ["15", "сам", "sam"], start: null, end: null },
];

function findFfmpeg() {
  if (process.env.FFMPEG_BIN && fs.existsSync(process.env.FFMPEG_BIN)) {
    return process.env.FFMPEG_BIN;
  }
  return "ffmpeg";
}

function findInputForSpec(files, spec) {
  for (const kw of spec.keywords) {
    const lowerKw = kw.toLowerCase();
    const hit = files.find((f) => f.toLowerCase().includes(lowerKw));
    if (hit) return path.join(RAW_DIR, hit);
  }
  return null;
}

function main() {
  if (!fs.existsSync(RAW_DIR)) {
    fs.mkdirSync(RAW_DIR, { recursive: true });
    console.log(`Created ${RAW_DIR}. Drop your 12 local audio files there and rerun.`);
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rawFiles = fs
    .readdirSync(RAW_DIR)
    .filter((f) => /\.(mp3|m4a|wav|flac|ogg|aac)$/i.test(f));

  const ffmpegBin = findFfmpeg();
  const tracks = {};

  for (const spec of SLIDE_TRACK_SPECS) {
    const inputPath = findInputForSpec(rawFiles, spec);
    if (!inputPath) {
      console.warn(`[SKIP] Slide ${spec.slide} (${spec.slug}): no matching file in music-raw/`);
      continue;
    }

    const outFile = `${spec.slug}.m4a`;
    const outPath = path.join(OUT_DIR, outFile);
    const args = ["-y"];
    if (spec.start) args.push("-ss", spec.start);
    if (spec.end) args.push("-to", spec.end);
    args.push(
      "-i", inputPath,
      "-vn",
      "-c:a", "aac",
      "-b:a", "112k",
      "-ac", "2",
      "-ar", "44100",
      "-movflags", "+faststart",
      outPath
    );

    execFileSync(ffmpegBin, args, { stdio: "inherit" });
    tracks[String(spec.slide)] = `/wrapped-assets/audio/${outFile}`;
    console.log(`[OK] Slide ${spec.slide} -> ${outFile}`);
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ tracks }, null, 2) + "\n", "utf8");
  console.log(`Wrote ${MANIFEST_PATH} with ${Object.keys(tracks).length} tracks.`);
}

main();
