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

test("wires full asset preloader, per-slide Web Audio crossfade, Slide 12 auto-alternation, and no synthetic theme", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "public", "wrapped.html"), "utf8");
  assert.ok(html.includes('id="wrapped-preloader"'), "must render preloader until all media is ready");
  assert.ok(!html.includes('id="btn-sound"'), "must not show sound toggle button in header");
  assert.ok(wrappedSource.includes("preloadAllAssets"), "must preload all images, audio, and videos before opening");
  assert.ok(!wrappedSource.includes("wrapped-theme.m4a"), "synthetic background theme must be removed");
  assert.ok(wrappedSource.includes("SLIDE_AUDIO_MANIFEST_URL") && wrappedSource.includes("startSlideTrack"), "must wire per-slide soundtrack preloader and player");
  assert.ok(wrappedSource.includes("createMediaElementSource") && wrappedSource.includes("linearRampToValueAtTime"), "must use Web Audio GainNode smooth fade-in/fade-out");
  assert.ok(wrappedSource.includes("startMiniReelAt") && wrappedSource.includes("activeMiniSequence"), "Slide 12 must auto-alternate between the two Reels");
  assert.ok(!wrappedSource.includes("со звуком"), "must not emphasize sound in CTA copy");
  assert.ok(!wrappedSource.includes("js-reel-sound") && !wrappedSource.includes("mini-play-btn"), "must not render sound buttons on Reels");
  assert.ok(wrappedSource.includes("avgViewsPerReel"), "must show average views per Reel");
  assert.ok(wrappedSource.includes("redactedTopLikes"), "Slide 13 must honestly show Top-1 / Top-2");
  assert.ok(wrappedSource.includes("В описании публикаций ты написала"), "Slide 7 must use exact requested caption heading");
  assert.ok(wrappedSource.includes("Места 2–5 в описаниях"), "Slide 7 must accurately label ranks 2-5 for 4 runner-up emojis");
  assert.ok(!wrappedSource.includes("Локации:"), "Slide 9 must not place unrelated locations inside favorite weekday card");
  assert.ok(wrappedSource.includes("скрыт отделом антикрынжа"), "Slide 13 must use exact requested redacted label");
  assert.ok(!wrappedSource.includes("оставили за кадром"), "Slide 13 must omit bottom footnote");
  const initBlock = wrappedSource.slice(wrappedSource.indexOf("async function init()"));
  assert.ok(
    !initBlock.includes("await ctx.resume()"),
    "init() must never unconditionally await AudioContext.resume() before a user gesture"
  );
  assert.ok(wrappedSource.includes("Одна безумная идея спустя год..."), "Slide 1 must use updated intro copy");
  assert.ok(wrappedSource.includes("лайков на публикацию"), "Slide 6 must say 'на публикацию' instead of 'на пост'");
  assert.ok(
    html.includes('id="btn-enter-wrapped"'),
    "preloader must offer a clean start button when browser blocks pre-gesture audio so Slide 1 plays its track immediately"
  );
});
