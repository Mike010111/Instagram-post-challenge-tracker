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

  const BG_AUDIO_URL = "/wrapped-assets/audio/wrapped-theme.m4a";
  const BG_TARGET_VOL = 0.34;
  const REEL_TARGET_VOL = 0.92;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasGsap = typeof window.gsap !== "undefined";

  const appEl = document.getElementById("wrapped-app");
  const preloaderEl = document.getElementById("wrapped-preloader");
  const preloaderFillEl = document.getElementById("preloader-fill");
  const preloaderPctEl = document.getElementById("preloader-pct");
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
  let bgAudioRawBuffer = null;
  let bgAudioBlobUrl = null;
  const videoCache = new Map(); // videoPath -> { videoEl, blobUrl, gainNode, sourceConnected, pauseTimer }

  // --- Web Audio API Sample-Accurate Crossfade Engine (Yandex Music Wrapped style) ---
  let audioCtx = null;
  let bgGainNode = null;
  let bgSourceNode = null;
  let bgAudioStarted = false;
  let audioUnlocked = false;
  let bgFallbackAudio = null;
  let activeReelEntry = null;
  let activeMiniCardMedia = null;

  function ensureAudioContext() {
    if (audioCtx) return audioCtx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();
    bgGainNode = audioCtx.createGain();
    bgGainNode.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    bgGainNode.connect(audioCtx.destination);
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
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      src.connect(gain);
      gain.connect(ctx.destination);
      entry.gainNode = gain;
      entry.sourceConnected = true;
    } catch {
      entry.sourceConnected = false;
    }
  }

  async function startBgMusicGraph(initialTargetVol = BG_TARGET_VOL) {
    const ctx = ensureAudioContext();
    if (ctx && bgAudioRawBuffer) {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      if (!bgAudioStarted) {
        bgAudioStarted = true;
        try {
          const decoded = await ctx.decodeAudioData(bgAudioRawBuffer.slice(0));
          const src = ctx.createBufferSource();
          src.buffer = decoded;
          src.loop = true;
          src.connect(bgGainNode);
          src.start(0);
          bgSourceNode = src;
        } catch {
          bgAudioStarted = false;
        }
      }
      if (bgAudioStarted) {
        rampGain(bgGainNode, initialTargetVol, 0.9);
        return;
      }
    }

    // Fallback if Web Audio API decode unavailable
    if (bgAudioBlobUrl) {
      if (!bgFallbackAudio) {
        bgFallbackAudio = new Audio(bgAudioBlobUrl);
        bgFallbackAudio.loop = true;
        bgFallbackAudio.volume = 0;
      }
      if (bgFallbackAudio.paused) {
        bgFallbackAudio.play().catch(() => {});
      }
      if (hasGsap) {
        window.gsap.to(bgFallbackAudio, { volume: initialTargetVol, duration: 0.9, ease: "power2.inOut" });
      } else {
        bgFallbackAudio.volume = initialTargetVol;
      }
    }
  }

  function duckBgMusic(durationSec = 0.85) {
    if (audioCtx && bgGainNode && bgAudioStarted) {
      rampGain(bgGainNode, 0.0001, durationSec);
    } else if (bgFallbackAudio) {
      if (hasGsap) {
        window.gsap.to(bgFallbackAudio, { volume: 0, duration: durationSec, ease: "power2.out" });
      } else {
        bgFallbackAudio.volume = 0;
      }
    }
  }

  function restoreBgMusic(durationSec = 0.95) {
    if (!audioUnlocked) return;
    if (audioCtx && bgGainNode && bgAudioStarted) {
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      rampGain(bgGainNode, BG_TARGET_VOL, durationSec);
    } else if (bgFallbackAudio) {
      if (bgFallbackAudio.paused) bgFallbackAudio.play().catch(() => {});
      if (hasGsap) {
        window.gsap.to(bgFallbackAudio, { volume: BG_TARGET_VOL, duration: durationSec, ease: "power2.inOut" });
      } else {
        bgFallbackAudio.volume = BG_TARGET_VOL;
      }
    }
  }

  function stopActiveReel(shouldRestoreBg = true) {
    if (activeMiniCardMedia) {
      activeMiniCardMedia.classList.remove("is-playing");
      activeMiniCardMedia = null;
    }

    const entry = activeReelEntry;
    activeReelEntry = null;

    if (entry) {
      if (entry.pauseTimer) {
        clearTimeout(entry.pauseTimer);
        entry.pauseTimer = null;
      }
      if (entry.gainNode && audioCtx) {
        rampGain(entry.gainNode, 0.0001, 0.45);
        entry.pauseTimer = setTimeout(() => {
          try {
            entry.videoEl.pause();
          } catch {}
          entry.pauseTimer = null;
        }, 470);
      } else {
        try {
          entry.videoEl.pause();
        } catch {}
      }
    }

    if (shouldRestoreBg) {
      restoreBgMusic(0.95);
    }
  }

  function playReelWithCrossfade(videoPath, miniMediaEl = null) {
    const entry = videoCache.get(videoPath);
    if (!entry) return;

    // Fade out any other playing reel without bringing bg music back
    if (activeReelEntry && activeReelEntry !== entry) {
      stopActiveReel(false);
    }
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
    try {
      entry.videoEl.currentTime = 0;
    } catch {}

    if (audioUnlocked) {
      // Yandex Music Wrapped crossfade: call play() synchronously inside gesture stack
      duckBgMusic(0.85);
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
            rampGain(entry.gainNode, REEL_TARGET_VOL, 1.0);
          }
        }).catch(() => {
          // Graceful muted fallback if browser blocked unmuted autoplay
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

  function unlockAudioOnFirstGesture(nextSlideHasAutoplayVideo) {
    if (audioUnlocked) {
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      return;
    }
    audioUnlocked = true;
    const initialBgVol = nextSlideHasAutoplayVideo ? 0.0001 : BG_TARGET_VOL;
    startBgMusicGraph(initialBgVol);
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
      });
    } catch {
      // Non-fatal: slide falls back to local cover image
    }
  }

  async function preloadAudioTrack() {
    try {
      const res = await fetch(BG_AUDIO_URL);
      if (!res.ok) return;
      const arrayBuf = await res.arrayBuffer();
      bgAudioRawBuffer = arrayBuf;
      bgAudioBlobUrl = URL.createObjectURL(new Blob([arrayBuf], { type: "audio/mp4" }));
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

    const totalTasks = images.length + videos.length + 1;
    let completed = 0;
    const tick = () => {
      completed += 1;
      setPreloaderProgress(completed / Math.max(1, totalTasks));
    };

    const tasks = [
      preloadAudioTrack().finally(tick),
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
            Итоги челленджа «${p.goalPosts} единиц контента». Спасибо за этот невероятный год, ${esc(p.ownerName)}!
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
            <span class="stat-pill"><strong>${t.reelsCount}</strong> Reels · <strong>${t.carouselsCount}</strong> каруселей</span>
            ${
              p.followersGrowth > 0
                ? `<span class="stat-pill stat-pill--accent"><strong>+${fmtInt(p.followersGrowth)}</strong> подписчиков (${fmtInt(p.startFollowers)} → ${fmtInt(p.currentFollowers)})</span>`
                : ""
            }
          </div>
          <p class="compare-note" data-stagger>
            В среднем новая публикация выходила каждые ${t.avgHoursBetweenPosts} ${pluralRu(t.avgHoursBetweenPosts, "час", "часа", "часов")} весь ${p.year} год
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
            Это больше, чем ${belgradeMulti} населения Белграда — почти вся Сербия посмотрела твои ролики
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
            Нажми на любую обложку, чтобы пересмотреть топовые ролики года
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
            ${fmtInt(t.videoDurationSec)} секунд танца, жизни и юмора — целый полнометражный фильм про твой год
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
            <span class="stat-pill">В среднем <strong>~${fmtInt(t.avgLikesPerPost)}</strong> лайков на пост</span>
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
          <span class="stat-pill" data-stagger>${fmtDateRu(rec.bestStreakStart)} — ${fmtDateRu(rec.bestStreakEnd)} · всего ${rec.uniquePostingDays} активных дней</span>
          <div class="peak-day-card" data-stagger>
            <div class="peak-day-card__top">
              <span class="peak-day-card__num">Рекорд: ${rec.maxPostsInDay} ${pluralRu(rec.maxPostsInDay, "пост", "поста", "постов")} за день</span>
              <span class="peak-day-card__date">${fmtDateRu(rec.maxPostsDate)}</span>
            </div>
            <p class="peak-day-card__story">
              ${
                rec.maxDayHadMillionReel
                  ? `И именно в этот легендарный день вышел твой главный рилс-миллионник на ${fmtCompact(hof.absoluteHit.views)} просмотров!`
                  : `Самый продуктивный день твоего челленджа за весь ${p.year} год!`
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
            Ноябрь (${r.byMonth[10]}) и декабрь (${r.byMonth[11]}) — ${sprintPosts} из ${p.goalPosts} публикаций за финальные 2 месяца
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
            Нажми на любой ролик, чтобы посмотреть его прямо здесь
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
            Самые верные комментаторы твоего ${p.year} года — кликай, чтобы заглянуть в профиль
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
        unlockAudioOnFirstGesture(Boolean(slides[idx]?.heroVideoPath));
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
        unlockAudioOnFirstGesture(false);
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
        playReelWithCrossfade(slideDef.heroVideoPath, null);
      }
    }

    // Slide 12: Mount both preloaded mini <video> nodes; click directly on video to toggle playback
    if (Array.isArray(slideDef.miniVideoPaths)) {
      slideDef.miniVideoPaths.forEach((vPath, idx) => {
        if (!vPath) return;
        const mount = stageEl.querySelector(`.js-mini-video-mount[data-mini-idx="${idx}"]`);
        const mediaWrap = stageEl.querySelector(`.js-mini-media[data-mini-idx="${idx}"]`);
        const entry = videoCache.get(vPath);
        if (mount && entry) {
          if (entry.pauseTimer) {
            clearTimeout(entry.pauseTimer);
            entry.pauseTimer = null;
          }
          entry.videoEl.pause();
          try {
            entry.videoEl.currentTime = 0;
          } catch {}
          mount.innerHTML = "";
          mount.appendChild(entry.videoEl);
        }
        if (mediaWrap) {
          const toggleMini = (e) => {
            e.stopPropagation();
            unlockAudioOnFirstGesture(true);
            const curEntry = videoCache.get(vPath);
            if (!curEntry) return;
            if (activeReelEntry === curEntry && !curEntry.videoEl.paused) {
              stopActiveReel(true);
            } else {
              playReelWithCrossfade(vPath, mediaWrap);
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
    // Detach any mounted cached <video> cleanly before replacing innerHTML so it survives in videoCache!
    stopActiveReel(!slide.heroVideoPath);
    for (const entry of videoCache.values()) {
      if (entry.videoEl.parentNode) {
        entry.videoEl.parentNode.removeChild(entry.videoEl);
      }
    }

    document.body.setAttribute("data-theme", slide.theme);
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
    unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
    goTo(target);
  });

  nextBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const target = Math.min(slides.length - 1, currentIndex + 1);
    unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
    goTo(target);
  });

  stageShell.addEventListener("click", (e) => {
    if (e.target.closest("a, button, .interactive, .progress-seg")) return;
    const rect = stageShell.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const target = relX < 0.32 ? Math.max(0, currentIndex - 1) : Math.min(slides.length - 1, currentIndex + 1);
    unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
    goTo(target);
  });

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
        unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
        goTo(target);
      }
    },
    { passive: true }
  );

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const target = Math.min(slides.length - 1, currentIndex + 1);
      unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
      goTo(target);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const target = Math.max(0, currentIndex - 1);
      unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
      goTo(target);
    } else if (e.key === " " || e.key === "Enter") {
      if (document.activeElement && document.activeElement.closest("a, button, .interactive")) return;
      e.preventDefault();
      const target = Math.min(slides.length - 1, currentIndex + 1);
      unlockAudioOnFirstGesture(Boolean(slides[target]?.heroVideoPath));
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
    stopActiveReel(false);
    if (bgSourceNode) {
      try {
        bgSourceNode.stop();
      } catch {}
    }
    if (bgFallbackAudio) {
      try {
        bgFallbackAudio.pause();
      } catch {}
    }
  });

  // --- Boot: Preload ALL images, soundtrack, and all 4 videos BEFORE opening Wrapped ---
  async function init() {
    try {
      const res = await fetch("/data/wrapped-2026.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      wrappedData = await res.json();

      await preloadAllAssets(wrappedData);

      slides = createSlides(wrappedData);
      renderProgressBar();
      goTo(parseInitialSlide(), true);

      if (appEl) appEl.classList.remove("is-loading");
      if (preloaderEl) preloaderEl.classList.add("is-hidden");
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
