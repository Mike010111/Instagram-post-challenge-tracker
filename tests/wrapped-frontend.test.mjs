import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WRAPPED_JS_PATH = path.resolve(__dirname, "..", "public", "wrapped.js");
const wrappedSource = fs.readFileSync(WRAPPED_JS_PATH, "utf8");

test("onerror avatar fallbacks do not call this.remove() before touching this.parentNode", () => {
  assert.ok(
    !wrappedSource.includes("this.remove();this.parentNode"),
    "onerror must not detach img before reading this.parentNode"
  );
  assert.ok(
    wrappedSource.includes("this.parentNode.textContent="),
    "onerror should replace parentNode.textContent safely"
  );
});

test("Slide 1 renders monogram fallback instead of broken img when profile.avatar is null", () => {
  // Ensure Slide 1 does not unconditionally emit <img class="cover-avatar" src="${esc(p.avatar)}"
  assert.ok(
    !wrappedSource.includes('<img class="cover-avatar" src="${esc(p.avatar)}"'),
    "Slide 1 must guard null profile.avatar with monogram fallback"
  );
  assert.ok(
    wrappedSource.includes("renderAvatarHtml(p.avatar, p.username"),
    "Slide 1 should reuse safe avatar/monogram renderer"
  );
});

test("goTo guards same-slide re-renders and cancels pending confetti timers/RAF", () => {
  assert.ok(
    wrappedSource.includes("hasRendered && clamped === currentIndex"),
    "goTo must early-return when already on the target slide after initial render"
  );
  assert.ok(
    wrappedSource.includes("clearTimeout(confettiTimer)") &&
      wrappedSource.includes("cancelAnimationFrame(confettiRafId)"),
    "confetti timers and animation frames must be cancelled on slide change"
  );
});

test("GSAP floatTween delays past stagger entrance to avoid competing y tweens", () => {
  const floatBlock = wrappedSource.slice(
    wrappedSource.indexOf("floatTween = window.gsap.to"),
    wrappedSource.indexOf("floatTween = window.gsap.to") + 240
  );
  assert.ok(
    /delay:\s*0\.[4-9]/.test(floatBlock),
    "floatTween must delay until stagger entrance finishes"
  );
});

test("fmtIsoDateRu formats comment timestamps strictly in Europe/Belgrade timezone", () => {
  // Extract fmtIsoDateRu and verify it formats 2026-03-01T23:30:00.000Z as 2 марта (Belgrade UTC+1)
  assert.ok(
    wrappedSource.includes('timeZone: "Europe/Belgrade"'),
    "fmtIsoDateRu must format in Europe/Belgrade timezone"
  );
  const match = wrappedSource.match(/function fmtIsoDateRu\(isoStr\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(match, "fmtIsoDateRu function should exist");
  const fn = vm.runInNewContext(`(${match[0]})`);
  const formatted = fn("2026-03-01T23:30:00.000Z");
  assert.equal(formatted, "2 марта");
});

test("uses unified Onest typography with zero italic or Playfair Display anywhere in Wrapped", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "public", "wrapped.html"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "..", "public", "wrapped.css"), "utf8");
  const poster = fs.readFileSync(path.resolve(__dirname, "..", "public", "wrapped-poster.js"), "utf8");
  assert.ok(!html.includes("Playfair"), "wrapped.html must not load Playfair Display");
  assert.ok(!css.includes("Playfair"), "wrapped.css must not reference Playfair Display");
  assert.ok(!/font-style:\s*italic/i.test(css), "wrapped.css must not use italic font-style");
  assert.ok(!poster.includes("Playfair") && !poster.includes("italic"), "wrapped-poster.js must use Onest with zero italic");
});

test("wires background music crossfade and live Reels autoplay on Hall of Fame slides", () => {
  assert.ok(wrappedSource.includes("duckBgMusic"), "must smoothly duck background music when Reel plays");
  assert.ok(wrappedSource.includes("startReelWithCrossfade"), "must crossfade Reel audio in");
  assert.ok(wrappedSource.includes("js-hero-reel"), "Hall of Fame slides must render live <video> Reels");
  assert.ok(wrappedSource.includes("redactedTopLikes"), "Slide 13 must honestly reference redacted #1 comment");
});
