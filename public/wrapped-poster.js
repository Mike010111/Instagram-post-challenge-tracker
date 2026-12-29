(function () {
  function loadImg(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function fmtCompact(n) {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace(/\.00$/, "")}M+`;
    if (n >= 10_000) return `${Math.round(n / 1000)}K+`;
    return new Intl.NumberFormat("ru-RU").format(n);
  }

  function fmtWatchTime(sec) {
    const mins = Math.round(sec / 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
  }

  async function renderStoryPoster(canvas, data) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Editorial Pink Gradient Background
    const bg = ctx.createRadialGradient(260, 320, 80, 540, 960, 1280);
    bg.addColorStop(0, "#ff97cf");
    bg.addColorStop(0.5, "#f36cb5");
    bg.addColorStop(1, "#dc4999");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle decorative 4-point sparkles in background
    const drawSparkle = (cx, cy, size, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#fff9f3";
      ctx.beginPath();
      ctx.moveTo(cx, cy - size);
      ctx.quadraticCurveTo(cx + size * 0.16, cy - size * 0.16, cx + size, cy);
      ctx.quadraticCurveTo(cx + size * 0.16, cy + size * 0.16, cx, cy + size);
      ctx.quadraticCurveTo(cx - size * 0.16, cy + size * 0.16, cx - size, cy);
      ctx.quadraticCurveTo(cx - size * 0.16, cy - size * 0.16, cx, cy - size);
      ctx.fill();
      ctx.restore();
    };
    drawSparkle(135, 220, 34, 0.72);
    drawSparkle(945, 270, 26, 0.65);
    drawSparkle(150, 1740, 24, 0.58);
    drawSparkle(930, 1690, 36, 0.7);

    // 2. Retro Browser Window (stacked offset back-frame + warm cream front)
    const wx = 84;
    const wy = 240;
    const ww = 900;
    const wh = 1430;
    const wr = 52;

    // Back offset frame (+22, -22)
    ctx.save();
    roundRectPath(ctx, wx + 22, wy - 22, ww, wh, wr);
    ctx.fillStyle = "rgba(255, 249, 243, 0.18)";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#241222";
    ctx.stroke();
    ctx.restore();

    // Main cream window
    roundRectPath(ctx, wx, wy, ww, wh, wr);
    ctx.fillStyle = "#fff9f3";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#241222";
    ctx.stroke();

    // Window bar divider
    const barY = wy + 96;
    ctx.beginPath();
    ctx.moveTo(wx, barY);
    ctx.lineTo(wx + ww, barY);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = "#241222";
    ctx.stroke();

    // Window bar left chapter label
    ctx.fillStyle = "#6d4765";
    ctx.font = '800 24px "Onest", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("2026 WRAPPED · ИТОГИ ГОДА", wx + 42, wy + 49);

    // Window bar right buttons (+, -, x)
    const btns = [
      { cx: wx + ww - 152, fill: "#fad0e6", sym: "+" },
      { cx: wx + ww - 98, fill: "#fff9f3", sym: "−" },
      { cx: wx + ww - 44, fill: "#fad0e6", sym: "×" },
    ];
    for (const b of btns) {
      ctx.beginPath();
      ctx.arc(b.cx, wy + 49, 21, 0, Math.PI * 2);
      ctx.fillStyle = b.fill;
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#241222";
      ctx.stroke();
      ctx.fillStyle = "#241222";
      ctx.font = '700 24px "Onest", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(b.sym, b.cx, wy + 50);
    }

    // 3. Avatar + Trophy + Handle
    const [avatarImg, trophyImg] = await Promise.all([
      loadImg(data.profile.avatar),
      loadImg("/wrapped-assets/art/cover-trophy.png"),
    ]);

    const centerX = wx + ww / 2;

    if (trophyImg) {
      const th = 172;
      const tw = trophyImg.naturalHeight > 0 ? Math.round(th * (trophyImg.naturalWidth / trophyImg.naturalHeight)) : th;
      ctx.drawImage(trophyImg, wx + ww - tw - 48, barY + 34, tw, th);
    }

    // Circular Avatar with pink ring
    const avY = barY + 136;
    const avR = 76;
    const ringGrad = ctx.createLinearGradient(centerX - avR, avY - avR, centerX + avR, avY + avR);
    ringGrad.addColorStop(0, "#ff9ed3");
    ringGrad.addColorStop(0.5, "#ef58a7");
    ringGrad.addColorStop(1, "#b92d79");
    ctx.beginPath();
    ctx.arc(centerX, avY, avR + 9, 0, Math.PI * 2);
    ctx.fillStyle = ringGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(centerX, avY, avR + 3, 0, Math.PI * 2);
    ctx.fillStyle = "#fff9f3";
    ctx.fill();

    if (avatarImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerX, avY, avR, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatarImg, centerX - avR, avY - avR, avR * 2, avR * 2);
      ctx.restore();
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#c93786";
    ctx.font = '800 32px "Onest", sans-serif';
    ctx.fillText(`@${data.profile.username}`, centerX, avY + 128);

    // 4. Headline 300 / 300
    ctx.fillStyle = "#ef58a7";
    ctx.font = '500 40px "Playfair Display", Georgia, serif';
    ctx.fillText("челлендж 2026 года выполнен", centerX, avY + 206);

    ctx.fillStyle = "#ef58a7";
    ctx.font = '900 162px "Onest", sans-serif';
    ctx.fillText(`${data.profile.headlinePosts} / ${data.profile.goalPosts}`, centerX, avY + 354);

    ctx.fillStyle = "#6d4765";
    ctx.font = 'italic 400 34px "Playfair Display", Georgia, serif';
    ctx.fillText(
      `+${new Intl.NumberFormat("ru-RU").format(data.profile.followersGrowth)} новых подписчиков за год`,
      centerX,
      avY + 450
    );

    // 5. 2x3 Stat Cards Grid
    const topEmoji = data.rhythm.topEmojis[0]?.emoji || "😅";
    const cards = [
      { val: fmtCompact(data.totals.views), lbl: "просмотров" },
      { val: fmtCompact(data.totals.likes), lbl: "лайков" },
      { val: String(data.viral.over100k), lbl: "рилсов 100K+" },
      { val: fmtWatchTime(data.totals.videoDurationSec), lbl: "видео за год" },
      { val: `${data.records.bestStreakDays} дней`, lbl: "лучший стрик" },
      { val: `${topEmoji} × ${data.rhythm.topEmojis[0]?.count || 0}`, lbl: "эмодзи года" },
    ];

    const gridX = wx + 56;
    const gridY = avY + 516;
    const gap = 24;
    const cardW = (ww - 112 - gap) / 2;
    const cardH = 162;

    cards.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = gridX + col * (cardW + gap);
      const y = gridY + row * (cardH + gap);

      roundRectPath(ctx, x, y, cardW, cardH, 28);
      ctx.fillStyle = "#fde7f3";
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#241222";
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#c93786";
      ctx.font = '900 54px "Onest", sans-serif';
      ctx.fillText(c.val, x + cardW / 2, y + 66);

      ctx.fillStyle = "#6d4765";
      ctx.font = '500 26px "Playfair Display", Georgia, serif';
      ctx.fillText(c.lbl, x + cardW / 2, y + 122);
    });

    // 6. Top fan & footer inside window
    const topFan = data.community.topCommenters[0];
    if (topFan) {
      ctx.fillStyle = "#6d4765";
      ctx.font = 'italic 400 28px "Playfair Display", Georgia, serif';
      ctx.fillText(
        `Главный фанат года: @${topFan.username} (${topFan.count} комм.)`,
        centerX,
        wy + wh - 66
      );
    }

    // Bottom external footer
    ctx.fillStyle = "rgba(36, 18, 34, 0.85)";
    ctx.font = '700 26px "Onest", sans-serif';
    ctx.fillText("marta-challenge.onrender.com/wrapped", W / 2, H - 110);
  }

  async function downloadStoryPng(data) {
    const canvas = document.getElementById("poster-canvas");
    if (!canvas) return;
    await renderStoryPoster(canvas, data);

    const fileName = `${data.profile.username}-wrapped-${data.profile.year}.png`;
    await new Promise((resolve) => {
      if (canvas.toBlob) {
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve();
            return;
          }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          resolve();
        }, "image/png");
      } else {
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/png");
        a.download = fileName;
        a.click();
        resolve();
      }
    });
  }

  window.WrappedPoster = {
    renderStoryPoster,
    downloadStoryPng,
  };
})();
