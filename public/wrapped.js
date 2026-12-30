(function () {
  const MONTHS_GEN = [
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
  ];
  const MONTHS_NOM = [
    "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
    "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
  ];
  const MONTHS_SHORT = ["Я", "Ф", "М", "А", "М", "И", "И", "А", "С", "О", "Н", "Д"];

  const SLIDE_AUDIO_MANIFEST_URL = "/wrapped-assets/audio/manifest.json";
  const SLIDE_AUDIO_TARGET_VOL = 0.62;
  const REEL_TARGET_VOL = 0.92;
  const FADE_IN_SEC = 1.05;
  const FADE_OUT_SEC = 0.95;
  const THEME_COLORS = {
    pink: "#e452a2",
    berry: "#b52974",
    blush: "#ef8ec4",
    peony: "#d54292",
    plum: "#180b1f",
  };

  const safariTopShim = document.getElementById("safari-top-shim");
  const safariBottomShim = document.getElementById("safari-bottom-shim");

  function syncThemeSurface(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.body.setAttribute("data-theme", theme);
    const solid = THEME_COLORS[theme];
    if (solid) {
      document.documentElement.style.backgroundColor = solid;
      document.body.style.backgroundColor = solid;
      if (safariTopShim) safariTopShim.style.backgroundColor = solid;
      if (safariBottomShim) safariBottomShim.style.backgroundColor = solid;
      // Recreate theme-color for iOS 15–18 Safari & Chrome while shims + root bg drive iOS 26 Liquid Glass
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = solid;
      document.head.appendChild(meta);
    }
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasGsap = typeof window.gsap !== "undefined";

  const appEl = document.getElementById("wrapped-app");
  const preloaderEl = document.getElementById("wrapped-preloader");
  const preloaderTitleEl = document.getElementById("preloader-title");
  const preloaderTrackEl = document.getElementById("preloader-track");
  const preloaderFillEl = document.getElementById("preloader-fill");
  const preloaderPctEl = document.getElementById("preloader-pct");
  const enterBtn = document.getElementById("btn-enter-wrapped");
  const stageEl = document.getElementById("slide-stage");
  const stageShell = document.getElementById("stage-shell");
  const progressBarEl = document.getElementById("progress-bar");
  const counterEl = document.getElementById("slide-counter");
  const prevBtn = document.getElementById("btn-prev");
  const nextBtn = document.getElementById("btn-next");
  const hintEl = document.getElementById("mobile-hint-text");

  let wrappedData = null;
  let slides = [];
  let currentIndex = 0;
  let hasRendered = false;
  let activeTl = null;
  let floatTween = null;
  let confettiTimer = null;
  let confettiRafId = null;

  // --- Preloaded Media Registry (100% ready in RAM before Slide 1 opens) ---
  let slideAudioManifest = {}; // slideNum (1..15) -> audioUrl
  const slideAudioRawMap = new Map(); // slideNum -> ArrayBuffer
  const slideAudioDecodedMap = new Map(); // slideNum -> AudioBuffer
  const slideAudioDecodePending = new Map(); // slideNum -> Promise<AudioBuffer|null>
  const videoCache = new Map(); // videoPath -> { videoEl, blobUrl, gainNode, sourceConnected, pauseTimer, onEnded, onTimeUpdate }
  // Keep detached <video> elements connected off-screen so WebKit/Safari finishes smooth Web Audio fade-outs cleanly
  const videoHoldingPen = document.createElement("div");
  videoHoldingPen.setAttribute("aria-hidden", "true");
  videoHoldingPen.style.cssText =
    "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;left:-9999px;top:-9999px;";
  document.body.appendChild(videoHoldingPen);

  // --- Web Audio API Sample-Accurate Per-Slide & Reels Crossfade Engine ---
  let audioCtx = null;
  let audioUnlocked = false;
  let slideAudioSessionId = 0;
  let activeSlideTrack = null; // { slideNum, src, gain, loopTimer, stopTimer }
  let activeReelEntry = null;
  let activeMiniCardMedia = null;
  let activeMiniSequence = null; // { paths: string[], mediaEls: HTMLElement[], currentIdx: number }

  function ensureAudioContext() {
    if (audioCtx) return audioCtx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
    return audioCtx;
  }

  function rampGain(gainNode, target, durationSec) {
    if (!audioCtx || !gainNode) return;
    const now = audioCtx.currentTime;
    const safeTarget = Math.max(0.0001, Math.min(1, target));
    const current = Math.max(0.0001, gainNode.gain.value);
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(current, now);
    gainNode.gain.linearRampToValueAtTime(safeTarget, now + Math.max(0.05, durationSec));
  }

  function attachVideoToAudioGraph(entry) {
    if (!entry || entry.sourceConnected) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const src = ctx.createMediaElementSource(entry.videoEl);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      src.connect(gain);
      gain.connect(ctx.destination);
      entry.gainNode = gain;
      entry.sourceConnected = true;
    } catch {
      entry.sourceConnected = false;
    }
  }

  function stopActiveSlideTrack(fadeSec = FADE_OUT_SEC) {
    slideAudioSessionId += 1;
    const cur = activeSlideTrack;
    activeSlideTrack = null;
    if (!cur) return;

    if (cur.loopTimer) {
      clearTimeout(cur.loopTimer);
      cur.loopTimer = null;
    }
    if (cur.stopTimer) {
      clearTimeout(cur.stopTimer);
      cur.stopTimer = null;
    }

    if (audioCtx && cur.gain) {
      rampGain(cur.gain, 0.0001, fadeSec);
      cur.stopTimer = setTimeout(() => {
        try {
          cur.src.stop();
        } catch {}
        try {
          cur.src.disconnect();
          cur.gain.disconnect();
        } catch {}
      }, Math.round(fadeSec * 1000) + 60);
    } else {
      try {
        cur.src.stop();
      } catch {}
    }
  }

  function getDecodedSlideBuffer(slideNum) {
    if (slideAudioDecodedMap.has(slideNum)) {
      return Promise.resolve(slideAudioDecodedMap.get(slideNum));
    }
    if (slideAudioDecodePending.has(slideNum)) {
      return slideAudioDecodePending.get(slideNum);
    }
    const raw = slideAudioRawMap.get(slideNum);
    const ctx = ensureAudioContext();
    if (!raw || !ctx) return Promise.resolve(null);

    const promise = ctx
      .decodeAudioData(raw.slice(0))
      .then((decoded) => {
        slideAudioDecodedMap.set(slideNum, decoded);
        slideAudioDecodePending.delete(slideNum);
        return decoded;
      })
      .catch(() => {
        slideAudioDecodePending.delete(slideNum);
        return null;
      });
    slideAudioDecodePending.set(slideNum, promise);
    return promise;
  }

  function warmDecodeNeighbors(centerSlideNum) {
    const targets = [centerSlideNum, centerSlideNum + 1, centerSlideNum + 2, centerSlideNum - 1];
    for (const s of targets) {
      if (slideAudioRawMap.has(s) && !slideAudioDecodedMap.has(s)) {
        getDecodedSlideBuffer(s);
      }
    }
    // Keep decoded PCM memory light on mobile by evicting buffers far from current slide
    for (const cachedSlide of [...slideAudioDecodedMap.keys()]) {
      if (Math.abs(cachedSlide - centerSlideNum) > 4 && cachedSlide !== 1) {
        slideAudioDecodedMap.delete(cachedSlide);
      }
    }
  }

  function launchBufferLoop(ctx, buffer, slideNum, mySession) {
    const launchIteration = () => {
      if (mySession !== slideAudioSessionId) return;
      const now = ctx.currentTime;
      // 30ms lookahead + gain.value = 0 BEFORE connect() prevents any 1-quantum 100%-volume burst on first play
      const startAt = now + 0.03;
      const dur = Math.max(0.5, buffer.duration);
      const fadeIn = Math.min(FADE_IN_SEC, dur * 0.25);
      const fadeOut = Math.min(FADE_OUT_SEC, dur * 0.25);

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0, now);
      gain.gain.setValueAtTime(0, startAt);
      gain.gain.linearRampToValueAtTime(SLIDE_AUDIO_TARGET_VOL, startAt + fadeIn);

      const fadeOutStart = Math.max(startAt + fadeIn + 0.05, startAt + dur - fadeOut);
      gain.gain.setValueAtTime(SLIDE_AUDIO_TARGET_VOL, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0.0001, startAt + dur);

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(startAt, 0);

      const nextDelayMs = Math.max(250, Math.round((dur - 0.14) * 1000));
      const trackObj = { slideNum, src, gain, loopTimer: null, stopTimer: null };
      activeSlideTrack = trackObj;

      trackObj.loopTimer = setTimeout(() => {
        if (mySession !== slideAudioSessionId) return;
        const prevSrc = src;
        const prevGain = gain;
        setTimeout(() => {
          try {
            prevSrc.stop();
          } catch {}
          try {
            prevSrc.disconnect();
            prevGain.disconnect();
          } catch {}
        }, 220);
        launchIteration();
      }, nextDelayMs);
    };

    launchIteration();
  }

  async function startSlideTrack(slideNum) {
    stopActiveSlideTrack(FADE_OUT_SEC);
    warmDecodeNeighbors(slideNum);
    if (!audioUnlocked || !slideAudioRawMap.has(slideNum)) return;

    const mySession = slideAudioSessionId;
    const ctx = ensureAudioContext();
    if (!ctx) return;

    // Fast synchronous path when already decoded and AudioContext is running (0ms latency)
    const cached = slideAudioDecodedMap.get(slideNum);
    if (cached && ctx.state === "running") {
      launchBufferLoop(ctx, cached, slideNum, mySession);
      return;
    }

    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    if (mySession !== slideAudioSessionId) return;

    const buffer = cached || (await getDecodedSlideBuffer(slideNum));
    if (!buffer || mySession !== slideAudioSessionId) return;
    launchBufferLoop(ctx, buffer, slideNum, mySession);
  }

  function detachReelListeners(entry) {
    if (!entry) return;
    if (entry.onEnded) {
      entry.videoEl.removeEventListener("ended", entry.onEnded);
      entry.onEnded = null;
    }
    if (entry.onTimeUpdate) {
      entry.videoEl.removeEventListener("timeupdate", entry.onTimeUpdate);
      entry.onTimeUpdate = null;
    }
  }

  function stopActiveReel(fadeSec = 0.65) {
    if (activeMiniCardMedia) {
      activeMiniCardMedia.classList.remove("is-playing");
      activeMiniCardMedia = null;
    }

    const entry = activeReelEntry;
    activeReelEntry = null;

    if (entry) {
      detachReelListeners(entry);
      if (entry.pauseTimer) {
        clearTimeout(entry.pauseTimer);
        entry.pauseTimer = null;
      }
      if (entry.gainNode && audioCtx) {
        rampGain(entry.gainNode, 0.0001, fadeSec);
        entry.pauseTimer = setTimeout(() => {
          try {
            entry.videoEl.pause();
          } catch {}
          entry.pauseTimer = null;
        }, Math.round(fadeSec * 1000) + 30);
      } else {
        try {
          entry.videoEl.pause();
        } catch {}
      }
    }
  }

  function playReelWithCrossfade(videoPath, miniMediaEl = null, options = {}) {
    const entry = videoCache.get(videoPath);
    if (!entry) return;

    const { loop = true, onComplete = null } = options;

    // Smoothly fade out any slide music or other playing reel
    stopActiveSlideTrack(FADE_OUT_SEC);
    if (activeReelEntry && activeReelEntry !== entry) {
      stopActiveReel(0.55);
    }
    detachReelListeners(entry);
    if (entry.pauseTimer) {
      clearTimeout(entry.pauseTimer);
      entry.pauseTimer = null;
    }

    activeReelEntry = entry;
    if (miniMediaEl) {
      if (activeMiniCardMedia && activeMiniCardMedia !== miniMediaEl) {
        activeMiniCardMedia.classList.remove("is-playing");
      }
      activeMiniCardMedia = miniMediaEl;
      miniMediaEl.classList.add("is-playing");
    }

    const ctx = ensureAudioContext();
    if (ctx && ctx.state === "suspended" && audioUnlocked) {
      ctx.resume().catch(() => {});
    }

    attachVideoToAudioGraph(entry);
    entry.videoEl.loop = Boolean(loop);
    try {
      entry.videoEl.currentTime = 0;
    } catch {}

    // Smooth fade-out right before clip ends / loops, and fresh fade-in when loop wraps
    let isFadingOutEdge = false;
    entry.onTimeUpdate = () => {
      if (activeReelEntry !== entry || !entry.gainNode || !audioCtx || !audioUnlocked) return;
      const dur = entry.videoEl.duration;
      const t = entry.videoEl.currentTime;
      if (!Number.isFinite(dur) || dur <= 1.2) return;
      const remaining = dur - t;
      if (remaining <= 0.65 && !isFadingOutEdge) {
        isFadingOutEdge = true;
        rampGain(entry.gainNode, 0.0001, Math.max(0.2, remaining));
      } else if (loop && t < 0.35 && isFadingOutEdge) {
        isFadingOutEdge = false;
        rampGain(entry.gainNode, REEL_TARGET_VOL, 0.85);
      }
    };
    entry.videoEl.addEventListener("timeupdate", entry.onTimeUpdate);

    if (!loop && typeof onComplete === "function") {
      entry.onEnded = () => {
        if (activeReelEntry !== entry) return;
        detachReelListeners(entry);
        if (activeMiniCardMedia === miniMediaEl && miniMediaEl) {
          miniMediaEl.classList.remove("is-playing");
          activeMiniCardMedia = null;
        }
        activeReelEntry = null;
        onComplete();
      };
      entry.videoEl.addEventListener("ended", entry.onEnded);
    }

    if (audioUnlocked) {
      entry.videoEl.muted = false;
      entry.videoEl.volume = 1;
      if (entry.gainNode && audioCtx) {
        entry.gainNode.gain.cancelScheduledValues(audioCtx.currentTime);
        entry.gainNode.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      }
      const p = entry.videoEl.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (activeReelEntry === entry && entry.gainNode && audioCtx) {
            rampGain(entry.gainNode, REEL_TARGET_VOL, 0.95);
          }
        }).catch(() => {
          entry.videoEl.muted = true;
          entry.videoEl.play().catch(() => {});
        });
      }
    } else {
      // Direct URL arrival before first user gesture: autoplay visually immediately
      entry.videoEl.muted = true;
      entry.videoEl.play().catch(() => {});
    }
  }

  function startMiniReelAt(idx) {
    if (!activeMiniSequence) return;
    const { paths, mediaEls } = activeMiniSequence;
    const safeIdx = idx % paths.length;
    const vPath = paths[safeIdx];
    const mediaEl = mediaEls[safeIdx];
    if (!vPath || !mediaEl) return;
    activeMiniSequence.currentIdx = safeIdx;
    playReelWithCrossfade(vPath, mediaEl, {
      loop: false,
      onComplete: () => {
        if (!activeMiniSequence) return;
        const nextIdx = (safeIdx + 1) % paths.length;
        startMiniReelAt(nextIdx);
      },
    });
  }

  function unlockAudioOnFirstGesture(willNavigate = true) {
    if (audioUnlocked) {
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      return;
    }
    audioUnlocked = true;
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    // If the gesture did not change slides (e.g. first tap/move on Slide 1), fade in current slide immediately
    if (!willNavigate && hasRendered) {
      const slide = slides[currentIndex];
      if (slide?.heroVideoPath) {
        playReelWithCrossfade(slide.heroVideoPath, null, { loop: true });
      } else if (Array.isArray(slide?.miniVideoPaths) && activeMiniSequence) {
        startMiniReelAt(activeMiniSequence.currentIdx || 0);
      } else {
        startSlideTrack(currentIndex + 1);
      }
    }
  }

  // --- Full Asset Preloader (Images + Soundtrack + All 4 MP4 Videos into RAM) ---
  function setPreloaderProgress(ratio) {
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    if (preloaderFillEl) preloaderFillEl.style.width = `${pct}%`;
    if (preloaderPctEl) preloaderPctEl.textContent = `${pct}%`;
  }

  function collectAllAssetUrls(data) {
    const images = new Set([
      "/wrapped-assets/art/cover-trophy.png",
      "/wrapped-assets/art/watchtime-camera.png",
      "/wrapped-assets/art/love-hearts.png",
    ]);
    const videos = new Set();

    const walk = (v) => {
      if (typeof v === "string") {
        if (v.startsWith("/wrapped-assets/") && /\.(jpg|jpeg|png|webp)$/i.test(v)) {
          images.add(v);
        } else if (v.startsWith("/wrapped-assets/videos/") && /\.mp4$/i.test(v)) {
          videos.add(v);
        }
      } else if (v && typeof v === "object") {
        Object.values(v).forEach(walk);
      }
    };
    walk(data);
    return { images: [...images], videos: [...videos] };
  }

  function preloadImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (typeof img.decode === "function") {
          img.decode().catch(() => {}).finally(resolve);
        } else {
          resolve();
        }
      };
      img.onerror = resolve;
      img.src = url;
    });
  }

  async function preloadVideoIntoCache(videoPath, coverPath) {
    try {
      const res = await fetch(videoPath);
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);

      const videoEl = document.createElement("video");
      videoEl.className = "reel-video";
      videoEl.src = blobUrl;
      if (coverPath) videoEl.poster = coverPath;
      videoEl.playsInline = true;
      videoEl.setAttribute("playsinline", "");
      videoEl.setAttribute("webkit-playsinline", "");
      videoEl.loop = true;
      videoEl.preload = "auto";
      videoEl.load();

      await new Promise((resolve) => {
        if (videoEl.readyState >= 2) return resolve();
        const done = () => {
          videoEl.removeEventListener("loadeddata", done);
          videoEl.removeEventListener("canplay", done);
          videoEl.removeEventListener("error", done);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, 2500);
        videoEl.addEventListener("loadeddata", done);
        videoEl.addEventListener("canplay", done);
        videoEl.addEventListener("error", done);
      });

      videoCache.set(videoPath, {
        videoEl,
        blobUrl,
        gainNode: null,
        sourceConnected: false,
        pauseTimer: null,
        onEnded: null,
        onTimeUpdate: null,
      });
    } catch {
      // Non-fatal: slide falls back to local cover image
    }
  }

  async function fetchSlideAudioManifest() {
    try {
      const res = await fetch(SLIDE_AUDIO_MANIFEST_URL);
      if (!res.ok) return {};
      const json = await res.json();
      return json && typeof json.tracks === "object" ? json.tracks : {};
    } catch {
      return {};
    }
  }

  async function preloadSlideTrack(slideNum, url) {
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const arrayBuf = await res.arrayBuffer();
      slideAudioRawMap.set(Number(slideNum), arrayBuf);
    } catch {
      // Non-fatal
    }
  }

  async function preloadAllAssets(data) {
    const { images, videos } = collectAllAssetUrls(data);
    const coverByVideo = new Map();
    const registerCover = (item) => {
      if (item?.video && item?.cover) coverByVideo.set(item.video, item.cover);
    };
    registerCover(data.hallOfFame?.absoluteHit);
    registerCover(data.hallOfFame?.mostDiscussed);
    for (const r of data.hallOfFame?.runnersUp || []) registerCover(r);

    slideAudioManifest = await fetchSlideAudioManifest();
    const audioEntries = Object.entries(slideAudioManifest).filter(([, url]) => typeof url === "string" && url);

    const totalTasks = images.length + videos.length + audioEntries.length;
    let completed = 0;
    const tick = () => {
      completed += 1;
      setPreloaderProgress(completed / Math.max(1, totalTasks));
    };

    const tasks = [
      ...audioEntries.map(([slideNum, url]) => preloadSlideTrack(slideNum, url).finally(tick)),
      ...images.map((u) => preloadImage(u).finally(tick)),
      ...videos.map((v) => preloadVideoIntoCache(v, coverByVideo.get(v)).finally(tick)),
    ];

    await Promise.all(tasks);
    setPreloaderProgress(1);
  }

  // --- Formatting Helpers ---
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtInt(n) {
    return new Intl.NumberFormat("ru-RU").format(Math.round(Number(n) || 0));
  }

  function fmtCompact(n) {
    const val = Number(n) || 0;
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2).replace(/\.00$/, "")}M`;
    if (val >= 10_000) return `${(val / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    return fmtInt(val);
  }

  function fmtDateRu(dateKey) {
    if (!dateKey) return "";
    const [, m, d] = dateKey.split("-").map(Number);
    if (!m || !d) return dateKey;
    return `${d} ${MONTHS_GEN[m - 1]}`;
  }

  function fmtIsoDateRu(isoStr) {
    if (!isoStr) return "";
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return "";
    return new Intl.DateTimeFormat("ru-RU", {
      timeZone: "Europe/Belgrade",
      day: "numeric",
      month: "long",
    }).format(dt);
  }

  function fmtWatchTime(sec) {
    const totalMin = Math.round((Number(sec) || 0) / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
  }

  function fmtSecShort(sec) {
    const s = Number(sec) || 0;
    if (s >= 60) {
      const m = Math.floor(s / 60);
      const r = Math.round(s % 60);
      return `${m} мин ${String(r).padStart(2, "0")} с`;
    }
    return `${s} сек`;
  }

  function renderAvatarHtml(avatarPath, username, wrapClass = "avatar-circle") {
    const initial = esc((username || "M").slice(0, 1).toUpperCase());
    if (!avatarPath) {
      return `<span class="${wrapClass}" aria-hidden="true">${initial}</span>`;
    }
    return `<span class="${wrapClass}"><img src="${esc(avatarPath)}" alt="@${esc(username)}" loading="eager" onerror="this.parentNode.textContent='${initial}'" /></span>`;
  }

  function pluralRu(n, one, few, many) {
    const abs = Math.abs(Math.round(Number(n) || 0)) % 100;
    const mod10 = abs % 10;
    if (abs >= 11 && abs <= 19) return many;
    if (mod10 === 1) return one;
    if (mod10 >= 2 && mod10 <= 4) return few;
    return many;
  }

  function windowShell(chapter, innerHtml, bodyClass = "") {
    return `
      <div class="window-stack">
        <div class="window-back" aria-hidden="true"></div>
        <article class="retro-window">
          <div class="win-bar">
            <span class="win-chapter">${esc(chapter)}</span>
            <div class="win-controls" aria-hidden="true">
              <span class="win-dot">
                <svg viewBox="0 0 12 12" fill="none"><path d="M6 2.5V9.5M2.5 6H9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
              </span>
              <span class="win-dot win-dot--minus">
                <svg viewBox="0 0 12 12" fill="none"><path d="M2.5 6H9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
              </span>
              <span class="win-dot">
                <svg viewBox="0 0 12 12" fill="none"><path d="M3 3L9 9M9 3L3 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
              </span>
            </div>
          </div>
          <div class="win-body ${bodyClass}">
            ${innerHtml}
          </div>
        </article>
      </div>
    `;
  }

  // --- Celebratory Pink Confetti (Slides 2 & 15) ---
  function stopConfetti() {
    if (confettiTimer !== null) {
      clearTimeout(confettiTimer);
      confettiTimer = null;
    }
    if (confettiRafId !== null) {
      cancelAnimationFrame(confettiRafId);
      confettiRafId = null;
    }
    const canvas = document.getElementById("confetti-canvas");
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function launchConfetti() {
    if (reducedMotion) return;
    stopConfetti();
    const canvas = document.getElementById("confetti-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#ff9bd1", "#ef58a7", "#fff9f3", "#c93786", "#ffd5ea", "#241222"];
    const pieces = Array.from({ length: 68 }, () => ({
      x: window.innerWidth * (0.2 + Math.random() * 0.6),
      y: window.innerHeight * 0.35 + (Math.random() - 0.5) * 60,
      vx: (Math.random() - 0.5) * 11,
      vy: -5 - Math.random() * 9,
      w: 6 + Math.random() * 7,
      h: 4 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.22,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 1,
    }));

    let frame = 0;
    function tick() {
      frame += 1;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = false;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28;
        p.vx *= 0.985;
        p.rot += p.vrot;
        if (frame > 52) p.life -= 0.025;
        if (p.life > 0 && p.y < window.innerHeight + 30) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }
      if (alive && frame < 110) {
        confettiRafId = requestAnimationFrame(tick);
      } else {
        confettiRafId = null;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    }
    confettiRafId = requestAnimationFrame(tick);
  }

  // --- Build All 15 Slides ---
  function createSlides(d) {
    const p = d.profile;
    const t = d.totals;
    const v = d.viral;
    const rec = d.records;
    const r = d.rhythm;
    const hof = d.hallOfFame;
    const com = d.community;

    const topEmoji = r.topEmojis[0] || { emoji: "😅", count: 0 };
    const restEmojis = r.topEmojis.slice(1);
    const bookPages = Math.max(1, Math.round(t.captionWords / 220));
    const belgradeMulti = (t.views / 1_680_000).toFixed(1).replace(/\.0$/, "");
    const sprintPosts = (r.byMonth[10] || 0) + (r.byMonth[11] || 0);
    const sprintPct = p.goalPosts > 0 ? Math.round((sprintPosts / p.goalPosts) * 100) : 0;
    const peakWeekdayPct = p.goalPosts > 0 ? Math.round((r.peakWeekdayCount / p.goalPosts) * 100) : 0;
    const maxMonthVal = Math.max(...r.byMonth, 1);
    const peakMonthName = MONTHS_NOM[r.peakMonthIndex] || "Ноябрь";
    const peakMonthCount = r.byMonth[r.peakMonthIndex] || 0;
    const avgViewsPerReel = t.avgViewsPerReel || (t.reelsCount > 0 ? Math.round(t.views / t.reelsCount) : 0);

    return [
      // 1. Cover
      {
        theme: "pink",
        chapter: "01 / 15 · СТАРТ",
        html: `
          <div class="cover-hero-stack" data-stagger>
            <div class="cover-avatar-wrap">
              ${renderAvatarHtml(p.avatar, p.username, "cover-avatar")}
            </div>
            <img class="art-sticker art-sticker--sm js-float" src="/wrapped-assets/art/cover-trophy.png" alt="" />
          </div>
          <span class="handle-tag" data-stagger>@${esc(p.username)}</span>
          <h1 class="hero-num hero-num--cover" data-stagger>${p.year}<br />Wrapped!</h1>
          <p class="compare-note" data-stagger>
            Итоги челленджа «${p.goalPosts}&nbsp;единиц контента». Одна безумная идея спустя год...
          </p>
          <button class="start-pill interactive js-next-slide" type="button" data-stagger>
            <span>Открыть итоги</span>
            <span aria-hidden="true">→</span>
          </button>
        `,
      },

      // 2. Goal 300 / 300 + Followers
      {
        theme: "pink",
        chapter: "02 / 15 · ЧЕЛЛЕНДЖ ЗАКРЫТ",
        confetti: true,
        html: `
          <p class="lead-line" data-stagger>Цель года выполнена</p>
          <p class="hero-num" data-count-to="${p.headlinePosts}" data-count-mode="int">0</p>
          <p class="sub-line" data-stagger>единиц контента из ${p.goalPosts}</p>
          <div class="pill-row" data-stagger>
            <span class="stat-pill"><strong>${t.reelsCount}</strong>&nbsp;Reels · <strong>${t.carouselsCount}</strong>&nbsp;каруселей</span>
            ${
              p.followersGrowth > 0
                ? `<span class="stat-pill stat-pill--accent"><strong>+${fmtInt(p.followersGrowth)}</strong>&nbsp;подписчиков (${fmtInt(p.startFollowers)}&nbsp;→&nbsp;${fmtInt(p.currentFollowers)})</span>`
                : ""
            }
          </div>
          <p class="compare-note" data-stagger>
            В&nbsp;среднем новая публикация выходила каждые ${t.avgHoursBetweenPosts}&nbsp;${pluralRu(t.avgHoursBetweenPosts, "час", "часа", "часов")} весь ${p.year}&nbsp;год
          </p>
        `,
      },

      // 3. Total Views
      {
        theme: "berry",
        chapter: "03 / 15 · ОХВАТЫ",
        html: `
          <p class="lead-line" data-stagger>Твой контент собрал</p>
          <p class="hero-num" data-count-to="${t.views}" data-count-mode="millions">0</p>
          <p class="sub-line" data-stagger>просмотров за ${p.year} год</p>
          <div class="pill-row" data-stagger>
            <span class="stat-pill">Точно: <strong>${fmtInt(t.views)}</strong></span>
          </div>
          <p class="compare-note" data-stagger>
            Это больше, чем ${belgradeMulti}&nbsp;населения Белграда&nbsp;— почти вся Сербия посмотрела твои ролики
          </p>
        `,
      },

      // 4. Viral Club (10K+, 100K+, 1M+)
      {
        theme: "berry",
        chapter: "04 / 15 · ВИРУСНЫЙ КЛУБ",
        html: `
          <p class="lead-line" data-stagger>Рилсы, которые залетели</p>
          <div class="viral-tiers" data-stagger>
            <div class="tier-box">
              <span class="tier-num" data-count-to="${v.over10k}" data-count-mode="int">0</span>
              <span class="tier-label">рилсов 10K+</span>
            </div>
            <div class="tier-box">
              <span class="tier-num" data-count-to="${v.over100k}" data-count-mode="int">0</span>
              <span class="tier-label">рилсов 100K+</span>
            </div>
            <div class="tier-box tier-box--crown">
              <span class="tier-num" data-count-to="${v.over1m}" data-count-mode="int">0</span>
              <span class="tier-label">миллионник!</span>
            </div>
          </div>
          <div class="viral-strip" data-stagger>
            ${v.topReelsStrip
              .map(
                (item) => `
              <a class="viral-thumb interactive" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Открыть рилс на ${fmtCompact(item.views)} просмотров">
                <img src="${esc(item.cover)}" alt="Обложка рилса" loading="eager" />
                <span class="viral-thumb__badge"><span class="viral-thumb__play" aria-hidden="true">▶</span>${fmtCompact(item.views)}</span>
              </a>
            `
              )
              .join("")}
          </div>
          <p class="compare-note" data-stagger>
            Нажми на&nbsp;любую обложку, чтобы пересмотреть топовые ролики года
          </p>
        `,
      },

      // 5. Total Watch Time
      {
        theme: "blush",
        chapter: "05 / 15 · ХРОНОМЕТРАЖ",
        html: `
          <img class="art-sticker js-float" src="/wrapped-assets/art/watchtime-camera.png" alt="" data-stagger />
          <p class="lead-line" data-stagger>Если сложить все твои видео</p>
          <p class="hero-num hero-num--md" data-stagger>${fmtWatchTime(t.videoDurationSec)}</p>
          <p class="compare-note" data-stagger>
            ${fmtInt(t.videoDurationSec)}&nbsp;секунд танца, жизни и&nbsp;юмора&nbsp;— целый полнометражный фильм про&nbsp;твой год
          </p>
          <div class="pill-row" data-stagger>
            <span class="stat-pill">Самый короткий: <strong>${fmtSecShort(rec.shortestVideoSec)}</strong></span>
            <span class="stat-pill">Самый длинный: <strong>${fmtSecShort(rec.longestVideoSec)}</strong></span>
          </div>
        `,
      },

      // 6. Audience Love + Average Views per Reel
      {
        theme: "peony",
        chapter: "06 / 15 · ЛЮБОВЬ АУДИТОРИИ",
        html: `
          <img class="art-sticker js-float" src="/wrapped-assets/art/love-hearts.png" alt="" data-stagger />
          <p class="lead-line" data-stagger>Реакции за весь год</p>
          <div class="love-grid" data-stagger>
            <div class="love-box">
              <span class="love-box__num" data-count-to="${t.likes}" data-count-mode="int">0</span>
              <span class="love-box__lbl">лайков ♥</span>
            </div>
            <div class="love-box">
              <span class="love-box__num" data-count-to="${t.comments}" data-count-mode="int">0</span>
              <span class="love-box__lbl">комментариев 💬</span>
            </div>
          </div>
          <div class="pill-row" data-stagger>
            <span class="stat-pill">В среднем <strong>~${fmtInt(avgViewsPerReel)}</strong> просмотров на Reels</span>
            <span class="stat-pill">В среднем <strong>~${fmtInt(t.avgLikesPerPost)}</strong> лайков на публикацию</span>
          </div>
        `,
      },

      // 7. Words, Themes & Clear Top-5 Emojis in Post Captions
      {
        theme: "blush",
        chapter: "07 / 15 · ТЕКСТЫ И ВАЙБ",
        html: `
          <p class="lead-line" data-stagger>В описании публикаций ты написала</p>
          <p class="hero-num hero-num--md" data-count-to="${t.captionWords}" data-count-mode="int">0</p>
          <p class="sub-line" data-stagger>слов (~${bookPages} книжных страниц)</p>
          <div class="emoji-card" data-stagger>
            <div class="emoji-card__top">
              <span class="emoji-big">${esc(topEmoji.emoji)}</span>
              <div class="emoji-meta">
                <strong>#1 · Главный эмодзи в описаниях</strong>
                <span>использовала ${fmtInt(topEmoji.count)} ${pluralRu(topEmoji.count, "раз", "раза", "раз")} за год</span>
              </div>
            </div>
            <div class="emoji-runners">
              <span class="emoji-runners__label">Места 2–5 в описаниях</span>
              <div class="emoji-runners__list">
                ${restEmojis
                  .map(
                    (e, i) =>
                      `<span class="emoji-pill"><span class="emoji-pill__rank">#${i + 2}</span> ${esc(e.emoji)} <strong>${fmtInt(e.count)}</strong></span>`
                  )
                  .join("")}
              </div>
            </div>
          </div>
          <div class="tag-cloud" data-stagger>
            ${r.topHashtags.map((h) => `<span class="hash-pill">#${esc(h.tag)} · ${h.count}</span>`).join("")}
          </div>
        `,
      },

      // 8. Discipline: Streak & Peak Day
      {
        theme: "berry",
        chapter: "08 / 15 · ДИСЦИПЛИНА",
        html: `
          <p class="lead-line" data-stagger>Лучшая серия без перерыва</p>
          <p class="hero-num hero-num--md" data-stagger>${rec.bestStreakDays} ${pluralRu(rec.bestStreakDays, "день", "дня", "дней")} подряд</p>
          <div class="streak-chain" aria-label="${rec.bestStreakDays} дней подряд">
            ${Array.from({ length: rec.bestStreakDays }, (_, i) => `<span class="streak-node js-streak-node">${i + 1}</span>`).join("")}
          </div>
          <span class="stat-pill" data-stagger>${fmtDateRu(rec.bestStreakStart)}&nbsp;— ${fmtDateRu(rec.bestStreakEnd)} · ${rec.uniquePostingDays}&nbsp;активных дней</span>
          <div class="peak-day-card" data-stagger>
            <div class="peak-day-card__top">
              <span class="peak-day-card__num">Рекорд: ${rec.maxPostsInDay}&nbsp;${pluralRu(rec.maxPostsInDay, "пост", "поста", "постов")} за&nbsp;день</span>
              <span class="peak-day-card__date">${fmtDateRu(rec.maxPostsDate)}</span>
            </div>
            <p class="peak-day-card__story">
              ${
                rec.maxDayHadMillionReel
                  ? `И&nbsp;именно в&nbsp;этот легендарный день вышел твой главный рилс-миллионник на&nbsp;${fmtCompact(hof.absoluteHit.views)} просмотров!`
                  : `Самый продуктивный день твоего челленджа за&nbsp;весь ${p.year}&nbsp;год!`
              }
            </p>
          </div>
        `,
      },

      // 9. Tempo, Monthly Chart (Full 300 posts!) & Night Owl
      {
        theme: "peony",
        chapter: "09 / 15 · РИТМ ГОДА",
        html: `
          <p class="lead-line" data-stagger>Финишный рывок — ${sprintPct}% года</p>
          <div class="month-chart" role="img" aria-label="Публикации по месяцам ${p.year} года">
            ${r.byMonth
              .map((val, idx) => {
                const pct = Math.max(12, Math.round((val / maxMonthVal) * 100));
                const isSprint = idx >= 10;
                return `
                  <div class="month-col ${isSprint ? "is-sprint" : ""}">
                    <span class="month-val">${val}</span>
                    <div class="month-bar js-chart-bar" style="height:${pct}%"></div>
                    <span class="month-lbl">${MONTHS_SHORT[idx]}</span>
                  </div>
                `;
              })
              .join("")}
          </div>
          <p class="chart-footnote" data-stagger>
            Ноябрь (${r.byMonth[10]}) и&nbsp;декабрь (${r.byMonth[11]})&nbsp;— ${sprintPosts}&nbsp;из&nbsp;${p.goalPosts} публикаций за&nbsp;финальные 2&nbsp;месяца
          </p>
          <div class="rhythm-grid" data-stagger>
            <div class="rhythm-mini">
              <span class="rhythm-mini__title">Ночная сова</span>
              <span class="rhythm-mini__val">${r.nightPostsCount} ${pluralRu(r.nightPostsCount, "пост", "поста", "постов")} ночью</span>
              <span class="rhythm-mini__sub">пик ${esc(r.peakHourRange)} (Белград)</span>
            </div>
            <div class="rhythm-mini">
              <span class="rhythm-mini__title">Любимый день</span>
              <span class="rhythm-mini__val">${esc(r.peakWeekday)} (${r.peakWeekdayCount})</span>
              <span class="rhythm-mini__sub">${peakWeekdayPct}% всех публикаций года</span>
            </div>
          </div>
        `,
      },

      // 10. Hall of Fame #1: Absolute Hit (Instant Preloaded Autoplay Video + Smooth Crossfade)
      {
        theme: "plum",
        chapter: "10 / 15 · ЗАЛ СЛАВЫ",
        heroVideoPath: hof.absoluteHit.video || null,
        html: `
          <span class="hof-badge" data-stagger>👑 ${esc(hof.absoluteHit.badge)}</span>
          <div class="reel-hero" data-stagger>
            <div class="reel-media-mount js-hero-video-mount">
              <img src="${esc(hof.absoluteHit.cover)}" alt="Обложка главного рилса года" loading="eager" />
            </div>
            <div class="reel-hero__scrim">
              <span class="reel-date-pill">${fmtDateRu(hof.absoluteHit.date)}</span>
              <div class="reel-metrics-overlay">
                <div class="reel-stats-row">
                  <span class="glass-stat">▶ ${fmtCompact(hof.absoluteHit.views)}</span>
                  <span class="glass-stat">♥ ${fmtCompact(hof.absoluteHit.likes)}</span>
                  <span class="glass-stat">💬 ${fmtInt(hof.absoluteHit.comments)}</span>
                </div>
              </div>
            </div>
          </div>
          <a class="ig-link-btn interactive" href="${esc(hof.absoluteHit.url)}" target="_blank" rel="noopener noreferrer" data-stagger>
            Открыть в Instagram ↗
          </a>
        `,
      },

      // 11. Hall of Fame #2: Most Discussed (Instant Preloaded Autoplay Video + Smooth Crossfade)
      {
        theme: "plum",
        chapter: "11 / 15 · ЗАЛ СЛАВЫ",
        heroVideoPath: hof.mostDiscussed.video || null,
        html: `
          <span class="hof-badge" data-stagger>💬 ${esc(hof.mostDiscussed.badge)}</span>
          <div class="reel-hero" data-stagger>
            <div class="reel-media-mount js-hero-video-mount">
              <img src="${esc(hof.mostDiscussed.cover)}" alt="Обложка самого обсуждаемого рилса" loading="eager" />
            </div>
            <div class="reel-hero__scrim">
              <span class="reel-date-pill">${fmtDateRu(hof.mostDiscussed.date)}</span>
              <div class="reel-metrics-overlay">
                ${hof.mostDiscussed.caption ? `<p class="reel-caption">${esc(hof.mostDiscussed.caption)}</p>` : ""}
                <div class="reel-stats-row">
                  <span class="glass-stat">💬 ${fmtInt(hof.mostDiscussed.comments)}</span>
                  <span class="glass-stat">▶ ${fmtCompact(hof.mostDiscussed.views)}</span>
                  <span class="glass-stat">♥ ${fmtCompact(hof.mostDiscussed.likes)}</span>
                </div>
              </div>
            </div>
          </div>
          <a class="ig-link-btn interactive" href="${esc(hof.mostDiscussed.url)}" target="_blank" rel="noopener noreferrer" data-stagger>
            Открыть в Instagram ↗
          </a>
        `,
      },

      // 12. Hall of Fame #3: Clear Rankings (#3 views, #2 comments), Tap Video to Toggle Playback, IG Links Below
      {
        theme: "plum",
        chapter: "12 / 15 · ЗАЛ СЛАВЫ",
        miniVideoPaths: hof.runnersUp.map((r) => r.video || null),
        html: `
          <p class="lead-line" data-stagger>Ещё два громких хита года</p>
          <div class="reel-duo" data-stagger>
            ${hof.runnersUp
              .map(
                (item, idx) => `
              <div class="reel-mini-card">
                <div class="reel-mini-card__media interactive js-mini-media" data-mini-idx="${idx}" role="button" tabindex="0" aria-label="Воспроизвести или поставить на паузу ролик ${idx + 1}">
                  <div class="reel-media-mount js-mini-video-mount" data-mini-idx="${idx}">
                    <img src="${esc(item.cover)}" alt="Обложка хита" loading="eager" />
                  </div>
                  <span class="mini-play-glyph" aria-hidden="true">
                    <span class="mini-play-glyph__circle">
                      <svg viewBox="0 0 16 16" fill="currentColor"><path d="M4.5 2.8L13.2 8L4.5 13.2V2.8Z"/></svg>
                    </span>
                  </span>
                  <span class="reel-mini-card__badge">▶ ${fmtCompact(item.views)} · 💬 ${fmtInt(item.comments)}</span>
                </div>
                <span class="reel-mini-card__title">${esc(item.badge)}</span>
                <a class="ig-link-btn ig-link-btn--sm interactive" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Открыть в Instagram ↗</a>
              </div>
            `
              )
              .join("")}
          </div>
          <p class="compare-note" data-stagger>
            Нажми на&nbsp;ролик, чтобы поставить на&nbsp;паузу или&nbsp;переключить
          </p>
        `,
      },

      // 13. Most-Liked Comment of the Year (Clean Top-1 / Top-2 hierarchy)
      {
        theme: "plum",
        chapter: "13 / 15 · КОММЕНТАРИЙ ГОДА",
        html: `
          <p class="lead-line" data-stagger>Самый залайканный комментарий</p>
          ${
            com.redactedTopLikes
              ? `
            <div class="censored-strip" data-stagger>
              <div class="censored-strip__left">
                <span class="censored-strip__rank">Топ-1</span>
                <span class="censored-strip__likes">${fmtInt(com.redactedTopLikes)} лайков</span>
              </div>
              <span class="censored-strip__bar">скрыт отделом антикрынжа</span>
            </div>
          `
              : ""
          }
          ${
            com.topComment
              ? `
            <div class="ig-comment-shell" data-stagger>
              <div class="ig-comment-header">
                <span>Комментарии</span>
                <span class="ig-comment-header__pill">Топ-2 · ${fmtInt(com.topComment.likesCount)} лайков</span>
              </div>
              <div class="ig-comment-row">
                <div class="ig-avatar-ring">
                  <div class="ig-avatar-inner">
                    ${
                      com.topComment.avatar
                        ? `<img src="${esc(com.topComment.avatar)}" alt="@${esc(com.topComment.username)}" onerror="this.parentNode.textContent='${esc(com.topComment.username.slice(0, 1).toUpperCase())}'" />`
                        : esc(com.topComment.username.slice(0, 1).toUpperCase())
                    }
                  </div>
                </div>
                <div class="ig-comment-body">
                  <div class="ig-comment-meta">
                    <a class="ig-username interactive" href="https://www.instagram.com/${esc(com.topComment.username)}/" target="_blank" rel="noopener noreferrer">${esc(com.topComment.username)}</a>
                    <span class="ig-time">${fmtIsoDateRu(com.topComment.timestamp)}</span>
                  </div>
                  <p class="ig-text">${esc(com.topComment.text)}</p>
                  <div class="ig-actions" aria-hidden="true">
                    <span>Ответить</span>
                    <span>Показать перевод</span>
                  </div>
                </div>
                <div class="ig-like-col" aria-label="${com.topComment.likesCount} лайков">
                  <svg class="ig-heart-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                  </svg>
                  <span class="ig-like-num">${fmtInt(com.topComment.likesCount)}</span>
                </div>
              </div>
              ${
                com.topComment.postUrl
                  ? `
                <a class="ig-post-attach interactive" href="${esc(com.topComment.postUrl)}" target="_blank" rel="noopener noreferrer">
                  <div class="ig-post-attach__left">
                    ${com.topComment.postCover ? `<img class="ig-post-attach__thumb" src="${esc(com.topComment.postCover)}" alt="Пост" />` : ""}
                    <div class="ig-post-attach__info">
                      <span class="ig-post-attach__lbl">К публикации</span>
                      <span class="ig-post-attach__date">${fmtDateRu(com.topComment.postDate)}</span>
                    </div>
                  </div>
                  <span class="ig-post-attach__open">Открыть ↗</span>
                </a>
              `
                  : ""
              }
            </div>
          `
              : `<p class="compare-note">Комментарии ещё собираются</p>`
          }
        `,
      },

      // 14. Top-5 Commenters
      {
        theme: "blush",
        chapter: "14 / 15 · ГЛАВНЫЕ ФАНАТЫ",
        html: `
          <p class="lead-line" data-stagger>Кто чаще всех был рядом</p>
          <div class="fans-list">
            ${com.topCommenters
              .map((fan, idx) => {
                const maxC = com.topCommenters[0]?.count || 1;
                const widthPct = Math.max(14, Math.round((fan.count / maxC) * 100));
                return `
                <a class="fan-row ${idx === 0 ? "fan-row--first" : ""} interactive" href="${esc(fan.profileUrl)}" target="_blank" rel="noopener noreferrer" data-stagger>
                  <span class="fan-rank">${idx === 0 ? "👑" : `#${idx + 1}`}</span>
                  ${renderAvatarHtml(fan.avatar, fan.username, "avatar-circle")}
                  <div class="fan-mid">
                    <span class="fan-name">@${esc(fan.username)}</span>
                    <div class="fan-bar-track"><div class="fan-bar-fill" style="width:${widthPct}%"></div></div>
                  </div>
                  <span class="fan-count">${fmtInt(fan.count)}</span>
                </a>
              `;
              })
              .join("")}
          </div>
          <p class="compare-note" data-stagger>
            Самые верные комментаторы твоего ${p.year}&nbsp;года&nbsp;— кликай, чтобы заглянуть в&nbsp;профиль
          </p>
        `,
      },

      // 15. Final Zero-Scroll Editorial Creator Report Poster
      {
        theme: "plum",
        chapter: "15 / 15 · ИТОГОВЫЙ ПОСТЕР",
        bodyClass: "win-body--compact",
        confetti: true,
        html: `
          <div class="editorial-poster" data-stagger>
            <div class="ep-header">
              <div class="ep-user">
                ${renderAvatarHtml(p.avatar, p.username, "ep-avatar")}
                <div>
                  <strong>@${esc(p.username)}</strong>
                  <span>Дневник танцора · Белград</span>
                </div>
              </div>
              <span class="ep-tag">${p.year} WRAPPED</span>
            </div>

            <div class="ep-hero-row">
              <div class="ep-goal">
                <span class="ep-goal__eyebrow">Челлендж выполнен</span>
                <span class="ep-goal__num">${p.headlinePosts} / ${p.goalPosts}</span>
              </div>
              ${
                p.followersGrowth > 0
                  ? `<div class="ep-growth">
                       <strong>+${fmtInt(p.followersGrowth)}</strong>
                       <span>подписчиков за год</span>
                     </div>`
                  : ""
              }
            </div>

            <div class="ep-reach-banner">
              <div class="ep-reach-main">
                <strong>${fmtInt(t.views)}</strong>
                <span>просмотров</span>
              </div>
              <div class="ep-reach-sub">
                <span>${fmtInt(t.likes)} лайков</span>
                <span>${fmtInt(t.comments)} комм.</span>
                <span>${fmtWatchTime(t.videoDurationSec)} видео</span>
              </div>
            </div>

            <div class="ep-metrics-grid">
              <div class="ep-metric-tile">
                <strong>${v.over10k} рилсов 10K+</strong>
                <span>из них ${v.over100k} пробили 100K+</span>
              </div>
              <div class="ep-metric-tile">
                <strong>Стрик ${rec.bestStreakDays} дней</strong>
                <span>рекорд дня: ${rec.maxPostsInDay} постов</span>
              </div>
              <div class="ep-metric-tile">
                <strong>${peakMonthName} · ${peakMonthCount}</strong>
                <span>пиковый месяц года</span>
              </div>
              <div class="ep-metric-tile">
                <strong>${t.reelsCount} Reels</strong>
                <span>и ${t.carouselsCount} каруселей за год</span>
              </div>
            </div>

            <div class="ep-hit-strip">
              <img class="ep-hit-thumb" src="${esc(hof.absoluteHit.cover)}" alt="Главный хит года" />
              <div class="ep-hit-info">
                <span class="ep-hit-tag">Абсолютный хит года</span>
                <strong>${fmtCompact(hof.absoluteHit.views)} просмотров · ${fmtCompact(hof.absoluteHit.likes)} лайков</strong>
                <span>${fmtDateRu(hof.absoluteHit.date)} · #1 по просмотрам и лайкам</span>
              </div>
            </div>
          </div>

          <div class="final-actions" data-stagger>
            <button id="btn-download-png" class="download-btn interactive" type="button">
              <span>Скачать постер для Stories (PNG)</span>
            </button>
            <div class="final-sub-actions">
              <button id="btn-restart" class="secondary-btn interactive" type="button">↺ Смотреть заново</button>
              <a class="secondary-btn interactive" href="/">← На трекер</a>
            </div>
          </div>
        `,
      },
    ];
  }

  // --- GSAP 3 Choreography ---
  function animateSlide(slideEl, slideDef, direction) {
    if (activeTl) {
      activeTl.kill();
      activeTl = null;
    }
    if (floatTween) {
      floatTween.kill();
      floatTween = null;
    }
    stopConfetti();

    const counters = slideEl.querySelectorAll("[data-count-to]");
    const setFinalCounter = (el) => {
      const target = Number(el.dataset.countTo) || 0;
      const mode = el.dataset.countMode;
      el.textContent = mode === "millions" ? `${fmtCompact(target)}+` : fmtInt(target);
    };

    if (reducedMotion || !hasGsap) {
      counters.forEach(setFinalCounter);
      return;
    }

    const win = slideEl.querySelector(".window-stack");
    const staggers = slideEl.querySelectorAll("[data-stagger]");
    const chartBars = slideEl.querySelectorAll(".js-chart-bar");
    const streakNodes = slideEl.querySelectorAll(".js-streak-node");
    const floaters = slideEl.querySelectorAll(".js-float");

    const tl = window.gsap.timeline();
    activeTl = tl;

    if (win) {
      tl.fromTo(
        win,
        { opacity: 0, x: direction >= 0 ? 28 : -28, scale: 0.96 },
        { opacity: 1, x: 0, scale: 1, duration: 0.44, ease: "power3.out" },
        0
      );
    }

    if (staggers.length > 0) {
      tl.fromTo(
        staggers,
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.4, stagger: 0.065, ease: "power2.out" },
        0.08
      );
    }

    counters.forEach((el) => {
      const target = Number(el.dataset.countTo) || 0;
      const mode = el.dataset.countMode;
      const obj = { val: 0 };
      tl.to(
        obj,
        {
          val: target,
          duration: 1.05,
          ease: "power2.out",
          onUpdate: () => {
            el.textContent =
              mode === "millions"
                ? `${fmtCompact(obj.val)}+`
                : fmtInt(obj.val);
          },
          onComplete: () => setFinalCounter(el),
        },
        0.14
      );
    });

    if (chartBars.length > 0) {
      tl.fromTo(
        chartBars,
        { scaleY: 0 },
        { scaleY: 1, duration: 0.55, stagger: 0.032, ease: "back.out(1.35)" },
        0.16
      );
    }

    if (streakNodes.length > 0) {
      tl.fromTo(
        streakNodes,
        { scale: 0, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.34, stagger: 0.04, ease: "back.out(1.8)" },
        0.18
      );
    }

    if (floaters.length > 0) {
      floatTween = window.gsap.to(floaters, {
        y: -6,
        duration: 2.2,
        delay: 0.55,
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut",
      });
    }

    if (slideDef.confetti) {
      confettiTimer = setTimeout(launchConfetti, 220);
    }
  }

  // --- Progress Bar & Navigation ---
  function renderProgressBar() {
    progressBarEl.innerHTML = slides
      .map(
        (_, i) => `
      <button class="progress-seg interactive" type="button" role="tab" aria-label="Слайд ${i + 1}" data-slide-idx="${i}">
        <span class="progress-seg__track"><span class="progress-seg__fill"></span></span>
      </button>
    `
      )
      .join("");

    progressBarEl.addEventListener("click", (e) => {
      const seg = e.target.closest(".progress-seg");
      if (!seg) return;
      const idx = Number(seg.dataset.slideIdx);
      if (Number.isInteger(idx)) {
        unlockAudioOnFirstGesture(true);
        goTo(idx);
      }
    });
  }

  function updateChrome() {
    const segs = progressBarEl.querySelectorAll(".progress-seg");
    segs.forEach((seg, i) => {
      seg.classList.toggle("is-done", i < currentIndex);
      seg.classList.toggle("is-active", i === currentIndex);
      seg.setAttribute("aria-selected", String(i === currentIndex));
    });
    counterEl.textContent = `${currentIndex + 1} / ${slides.length}`;
    prevBtn.disabled = currentIndex === 0;
    nextBtn.disabled = currentIndex === slides.length - 1;
    if (hintEl) {
      hintEl.textContent =
        currentIndex === slides.length - 1
          ? "Скачай итоговый постер для Stories или вернись к трекеру"
          : "Тапни справа или свайпни, чтобы листать →";
    }
  }

  function bindSlideInteractive(slideDef) {
    // Slide 1 start button
    const startNext = stageEl.querySelector(".js-next-slide");
    if (startNext) {
      startNext.addEventListener("click", (e) => {
        e.stopPropagation();
        unlockAudioOnFirstGesture(true);
        goTo(currentIndex + 1);
      });
    }

    // Slides 10-11: Mount preloaded cached <video> node instantly & crossfade audio
    if (slideDef.heroVideoPath) {
      const mount = stageEl.querySelector(".js-hero-video-mount");
      const entry = videoCache.get(slideDef.heroVideoPath);
      if (mount && entry) {
        mount.innerHTML = "";
        mount.appendChild(entry.videoEl);
        playReelWithCrossfade(slideDef.heroVideoPath, null, { loop: true });
      }
    } else if (Array.isArray(slideDef.miniVideoPaths)) {
      // Slide 12: Mount both preloaded mini <video> nodes, auto-alternate Reel 1 -> Reel 2 -> Reel 1,
      // while allowing manual click to pause or immediately switch (stopping the other reel)
      const paths = [];
      const mediaEls = [];
      slideDef.miniVideoPaths.forEach((vPath, idx) => {
        if (!vPath) return;
        const mount = stageEl.querySelector(`.js-mini-video-mount[data-mini-idx="${idx}"]`);
        const mediaWrap = stageEl.querySelector(`.js-mini-media[data-mini-idx="${idx}"]`);
        const entry = videoCache.get(vPath);
        if (mount && entry) {
          detachReelListeners(entry);
          if (entry.pauseTimer) {
            clearTimeout(entry.pauseTimer);
            entry.pauseTimer = null;
          }
          entry.videoEl.pause();
          entry.videoEl.loop = false;
          try {
            entry.videoEl.currentTime = 0;
          } catch {}
          mount.innerHTML = "";
          mount.appendChild(entry.videoEl);
        }
        paths[idx] = vPath;
        mediaEls[idx] = mediaWrap;
        if (mediaWrap) {
          const toggleMini = (e) => {
            e.stopPropagation();
            unlockAudioOnFirstGesture(true);
            const curEntry = videoCache.get(vPath);
            if (!curEntry) return;
            if (activeReelEntry === curEntry && !curEntry.videoEl.paused) {
              // Pause currently playing reel cleanly
              stopActiveReel(0.5);
            } else {
              // Stop other reel automatically & start this one, continuing alternation when done
              startMiniReelAt(idx);
            }
          };
          mediaWrap.addEventListener("click", toggleMini);
          mediaWrap.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggleMini(e);
            }
          });
        }
      });

      if (paths.length > 0) {
        activeMiniSequence = { paths, mediaEls, currentIdx: 0 };
        startMiniReelAt(0);
      }
    } else {
      // Music slides (1-9, 13-15): start this slide's looped clip fresh from 0:00 with smooth fade-in
      startSlideTrack(currentIndex + 1);
    }

    // Slide 15 buttons
    const restartBtn = stageEl.querySelector("#btn-restart");
    if (restartBtn) {
      restartBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        goTo(0);
      });
    }

    const dlBtn = stageEl.querySelector("#btn-download-png");
    if (dlBtn) {
      dlBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const originalText = dlBtn.textContent;
        dlBtn.disabled = true;
        dlBtn.textContent = "Готовлю 1080×1920 PNG...";
        try {
          if (!window.WrappedPoster || !wrappedData) {
            throw new Error("WrappedPoster unavailable");
          }
          await window.WrappedPoster.downloadStoryPng(wrappedData);
          dlBtn.textContent = "Сохранено! ✓";
          setTimeout(() => {
            dlBtn.textContent = originalText;
            dlBtn.disabled = false;
          }, 1600);
        } catch (err) {
          console.error("Poster export error:", err);
          dlBtn.textContent = "Не удалось скачать — попробуй ещё раз";
          dlBtn.disabled = false;
        }
      });
    }
  }

  function goTo(index, syncHash = true) {
    if (!slides.length) return;
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    if (hasRendered && clamped === currentIndex) return;
    const direction = clamped >= currentIndex ? 1 : -1;
    currentIndex = clamped;
    hasRendered = true;

    const slide = slides[currentIndex];
    // Smoothly fade out any playing slide music or Reel and detach cached <video> cleanly
    activeMiniSequence = null;
    stopActiveReel(0.65);
    stopActiveSlideTrack(FADE_OUT_SEC);
    for (const entry of videoCache.values()) {
      if (entry.videoEl.parentNode && entry.videoEl.parentNode !== videoHoldingPen) {
        videoHoldingPen.appendChild(entry.videoEl);
      }
    }

    syncThemeSurface(slide.theme);
    stageEl.innerHTML = windowShell(slide.chapter, slide.html, slide.bodyClass || "");
    updateChrome();
    bindSlideInteractive(slide);
    animateSlide(stageEl, slide, direction);

    if (syncHash) {
      const targetHash = `#slide-${currentIndex + 1}`;
      if (window.location.hash !== targetHash) {
        history.replaceState(null, "", targetHash);
      }
    }
  }

  function parseInitialSlide() {
    const m = window.location.hash.match(/^#slide-(\d+)$/);
    if (!m) return 0;
    return Math.max(0, Math.min(slides.length - 1, Number(m[1]) - 1));
  }

  // --- Controls (Strictly Manual + Tap Collision Guard) ---
  prevBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const target = Math.max(0, currentIndex - 1);
    unlockAudioOnFirstGesture(target !== currentIndex);
    goTo(target);
  });

  nextBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const target = Math.min(slides.length - 1, currentIndex + 1);
    unlockAudioOnFirstGesture(target !== currentIndex);
    goTo(target);
  });

  stageShell.addEventListener("click", (e) => {
    if (e.target.closest("a, button, .interactive, .progress-seg")) return;
    const rect = stageShell.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const target = relX < 0.32 ? Math.max(0, currentIndex - 1) : Math.min(slides.length - 1, currentIndex + 1);
    unlockAudioOnFirstGesture(target !== currentIndex);
    goTo(target);
  });

  // Unlock Slide 1 music immediately on first pointer gesture anywhere if user stays on current slide
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (audioUnlocked) return;
      if (e.target.closest(".js-next-slide, #btn-prev, #btn-next, .progress-seg, .js-mini-media")) return;
      unlockAudioOnFirstGesture(false);
    },
    { passive: true, once: true }
  );

  let touchStartX = 0;
  let touchStartY = 0;
  stageShell.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );

  stageShell.addEventListener(
    "touchend",
    (e) => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        const target = dx < 0 ? Math.min(slides.length - 1, currentIndex + 1) : Math.max(0, currentIndex - 1);
        unlockAudioOnFirstGesture(target !== currentIndex);
        goTo(target);
      }
    },
    { passive: true }
  );

  let waitingForPreloaderEnter = false;

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (waitingForPreloaderEnter) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (enterBtn) enterBtn.click();
      }
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const target = Math.min(slides.length - 1, currentIndex + 1);
      unlockAudioOnFirstGesture(target !== currentIndex);
      goTo(target);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const target = Math.max(0, currentIndex - 1);
      unlockAudioOnFirstGesture(target !== currentIndex);
      goTo(target);
    } else if (e.key === " " || e.key === "Enter") {
      if (document.activeElement && document.activeElement.closest("a, button, .interactive")) return;
      e.preventDefault();
      const target = Math.min(slides.length - 1, currentIndex + 1);
      unlockAudioOnFirstGesture(target !== currentIndex);
      goTo(target);
    } else if (e.key === "Escape") {
      window.location.href = "/";
    }
  });

  window.addEventListener("hashchange", () => {
    const idx = parseInitialSlide();
    if (idx !== currentIndex) goTo(idx, false);
  });

  window.addEventListener("pagehide", () => {
    activeMiniSequence = null;
    stopActiveReel(0.15);
    stopActiveSlideTrack(0.15);
  });

  // --- Boot: Preload ALL images, soundtrack, and all 4 videos BEFORE opening Wrapped ---
  async function init() {
    try {
      const res = await fetch("/data/wrapped-2026.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      wrappedData = await res.json();

      await preloadAllAssets(wrappedData);

      slides = createSlides(wrappedData);
      const initialIdx = parseInitialSlide();

      // Kick off warm-decoding for initial slide & neighbors with a short cap so preloader never stalls at 100%
      await Promise.race([
        Promise.all([
          getDecodedSlideBuffer(initialIdx + 1),
          getDecodedSlideBuffer(initialIdx + 2),
        ]),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);

      const hidePreloaderCompletely = () => {
        if (!preloaderEl) return;
        preloaderEl.classList.add("is-hidden");
        // Fully remove fixed preloader from layout tree (display: none) so iOS 26 Safari never samples its pink bg!
        setTimeout(() => {
          preloaderEl.classList.add("is-gone");
        }, 380);
      };

      const revealWrapped = () => {
        waitingForPreloaderEnter = false;
        renderProgressBar();
        goTo(initialIdx, true);
        if (appEl) appEl.classList.remove("is-loading");
        hidePreloaderCompletely();
      };

      // Probe quickly (100ms cap, never blocking forever!) if browser already permits audio playback
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === "suspended") {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 100)),
        ]);
      }

      if ((ctx && ctx.state === "running") || audioUnlocked || !enterBtn) {
        audioUnlocked = true;
        revealWrapped();
      } else {
        // Browser autoplay policy requires a user tap before audio can play:
        // show a clean "Начать →" button inside the preloader so Slide 1 starts WITH its track immediately
        waitingForPreloaderEnter = true;
        if (preloaderTitleEl) preloaderTitleEl.textContent = "Итоги 2026 готовы";
        if (preloaderTrackEl) preloaderTrackEl.hidden = true;
        if (preloaderPctEl) preloaderPctEl.hidden = true;
        enterBtn.hidden = false;

        const handleEnter = (e) => {
          if (e) e.stopPropagation();
          if (!waitingForPreloaderEnter) return;
          audioUnlocked = true;
          const c = ensureAudioContext();
          if (c && c.state === "suspended") {
            c.resume().catch(() => {});
          }
          revealWrapped();
        };

        enterBtn.addEventListener("click", handleEnter, { once: true });
        if (preloaderEl) {
          preloaderEl.addEventListener("click", handleEnter, { once: true });
        }
      }
    } catch (err) {
      console.error("Failed to load wrapped-2026.json:", err);
      if (preloaderEl) preloaderEl.classList.add("is-hidden");
      if (appEl) appEl.classList.remove("is-loading");
      stageEl.innerHTML = windowShell(
        "ОШИБКА",
        `
          <p class="lead-line">Не удалось загрузить итоги</p>
          <p class="compare-note">Проверь подключение и попробуй обновить страницу.</p>
          <a class="start-pill interactive" href="/">Вернуться к трекеру</a>
        `
      );
    }
  }

  init();
})();
