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

  function drawCoverImage(ctx, img, x, y, w, h, radius) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.clip();
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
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

  function fmtWatchTime(sec) {
    const mins = Math.round((Number(sec) || 0) / 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
  }

  const MONTH_NAMES = [
    "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
    "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
  ];

  async function renderStoryPoster(canvas, data) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Editorial Dark-Plum & Hot-Pink Studio Backdrop (adult, luxury creator report)
    const baseGrad = ctx.createLinearGradient(0, 0, W, H);
    baseGrad.addColorStop(0, "#120818");
    baseGrad.addColorStop(0.5, "#1f0e27");
    baseGrad.addColorStop(1, "#120718");
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    const orb1 = ctx.createRadialGradient(900, 220, 40, 900, 220, 620);
    orb1.addColorStop(0, "rgba(239, 88, 167, 0.42)");
    orb1.addColorStop(0.55, "rgba(201, 55, 134, 0.14)");
    orb1.addColorStop(1, "rgba(201, 55, 134, 0)");
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, W, H);

    const orb2 = ctx.createRadialGradient(160, 1620, 40, 160, 1620, 640);
    orb2.addColorStop(0, "rgba(170, 60, 218, 0.30)");
    orb2.addColorStop(0.6, "rgba(239, 88, 167, 0.10)");
    orb2.addColorStop(1, "rgba(170, 60, 218, 0)");
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, W, H);

    // 2. Crisp Stacked Editorial Frame (echoing references/ in dark-luxe pink)
    const fx = 68;
    const fy = 128;
    const fw = 932;
    const fh = 1648;
    const fr = 48;

    // Offset pink back-outline (+18, -18)
    roundRectPath(ctx, fx + 18, fy - 18, fw, fh, fr);
    ctx.fillStyle = "rgba(244, 144, 199, 0.08)";
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(244, 144, 199, 0.72)";
    ctx.stroke();

    // Main dark-glass card
    roundRectPath(ctx, fx, fy, fw, fh, fr);
    const cardGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
    cardGrad.addColorStop(0, "#1c0e24");
    cardGrad.addColorStop(1, "#14091b");
    ctx.fillStyle = cardGrad;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#f490c7";
    ctx.stroke();

    // Top window chrome bar
    const barY = fy + 92;
    ctx.beginPath();
    ctx.moveTo(fx, barY);
    ctx.lineTo(fx + fw, barY);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(244, 144, 199, 0.35)";
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f5a7d1";
    ctx.font = '800 22px "Onest", sans-serif';
    ctx.fillText(`CHALLENGE WRAPPED · ${data.profile.year}`, fx + 44, fy + 47);

    // 3 minimalist window dots
    const dotXs = [fx + fw - 134, fx + fw - 90, fx + fw - 46];
    dotXs.forEach((cx, i) => {
      ctx.beginPath();
      ctx.arc(cx, fy + 47, 15, 0, Math.PI * 2);
      ctx.fillStyle = i === 1 ? "transparent" : "rgba(239, 88, 167, 0.28)";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#f490c7";
      ctx.stroke();
    });

    // 3. Profile Header Row
    const [avatarImg, hitCoverImg] = await Promise.all([
      loadImg(data.profile.avatar),
      loadImg(data.hallOfFame?.absoluteHit?.cover),
    ]);

    const padX = fx + 52;
    const contentW = fw - 104;
    const profY = barY + 84;
    const avR = 48;

    // Avatar ring
    const ring = ctx.createLinearGradient(padX, profY - avR, padX + avR * 2, profY + avR);
    ring.addColorStop(0, "#ff9ed3");
    ring.addColorStop(1, "#c93786");
    ctx.beginPath();
    ctx.arc(padX + avR, profY, avR + 5, 0, Math.PI * 2);
    ctx.fillStyle = ring;
    ctx.fill();

    if (avatarImg) {
      drawCoverImage(ctx, avatarImg, padX, profY - avR, avR * 2, avR * 2, avR);
    } else {
      ctx.beginPath();
      ctx.arc(padX + avR, profY, avR, 0, Math.PI * 2);
      ctx.fillStyle = "#ef58a7";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.font = '900 42px "Onest", sans-serif';
      ctx.fillText(data.profile.username.slice(0, 1).toUpperCase(), padX + avR, profY + 2);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = '800 36px "Onest", sans-serif';
    ctx.fillText(`@${data.profile.username}`, padX + avR * 2 + 24, profY - 14);

    ctx.fillStyle = "#c8b2c7";
    ctx.font = '500 22px "Onest", sans-serif';
    ctx.fillText("ДНЕВНИК ТАНЦОРА · БЕЛГРАД", padX + avR * 2 + 24, profY + 24);

    // 4. Monumental Goal Block (300 / 300 + Followers Growth)
    const goalY = profY + 112;
    ctx.fillStyle = "#f490c7";
    ctx.font = '800 22px "Onest", sans-serif';
    ctx.fillText("ГОДОВОЙ ЧЕЛЛЕНДЖ ВЫПОЛНЕН", padX, goalY);

    ctx.fillStyle = "#ffffff";
    ctx.font = '900 104px "Onest", sans-serif';
    ctx.fillText(`${data.profile.headlinePosts} / ${data.profile.goalPosts}`, padX, goalY + 86);

    ctx.fillStyle = "#c8b2c7";
    ctx.font = '500 25px "Onest", sans-serif';
    ctx.fillText(
      `публикаций · ${data.totals.reelsCount} Reels и ${data.totals.carouselsCount} каруселей`,
      padX,
      goalY + 160
    );

    if (data.profile.followersGrowth > 0) {
      const pillW = 304;
      const pillH = 82;
      const pillX = fx + fw - 52 - pillW;
      const pillY = goalY + 40;
      roundRectPath(ctx, pillX, pillY, pillW, pillH, 22);
      ctx.fillStyle = "rgba(239, 88, 167, 0.16)";
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = "#f490c7";
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#ff97cf";
      ctx.font = '900 34px "Onest", sans-serif';
      ctx.fillText(`+${fmtInt(data.profile.followersGrowth)}`, pillX + pillW / 2, pillY + 30);
      ctx.fillStyle = "#e6d4e6";
      ctx.font = '600 17px "Onest", sans-serif';
      ctx.fillText(
        `подписчиков (${fmtInt(data.profile.startFollowers)} → ${fmtInt(data.profile.currentFollowers)})`,
        pillX + pillW / 2,
        pillY + 60
      );
    }

    // 5. Signature Pink Reach Banner (5 249 676 Views + Likes/Comments/Watch Time)
    const reachY = goalY + 236;
    const reachH = 264;
    roundRectPath(ctx, padX, reachY, contentW, reachH, 32);
    const pinkCard = ctx.createLinearGradient(padX, reachY, padX + contentW, reachY + reachH);
    pinkCard.addColorStop(0, "#f56cb6");
    pinkCard.addColorStop(1, "#c73584");
    ctx.fillStyle = pinkCard;
    ctx.fill();

    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.font = '800 22px "Onest", sans-serif';
    ctx.fillText("СУММАРНЫЕ ПРОСМОТРЫ ЗА 2026 ГОД", padX + 40, reachY + 48);

    ctx.fillStyle = "#ffffff";
    ctx.font = '900 104px "Onest", sans-serif';
    ctx.fillText(fmtInt(data.totals.views), padX + 40, reachY + 122);

    // Divider inside reach banner
    ctx.beginPath();
    ctx.moveTo(padX + 40, reachY + 186);
    ctx.lineTo(padX + contentW - 40, reachY + 186);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.stroke();

    const subStats = [
      `${fmtInt(data.totals.likes)} лайков`,
      `${fmtInt(data.totals.comments)} комментариев`,
      `${fmtWatchTime(data.totals.videoDurationSec)} видео`,
    ];
    ctx.font = '700 25px "Onest", sans-serif';
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.fillText(subStats[0], padX + 40, reachY + 226);
    ctx.textAlign = "center";
    ctx.fillText(subStats[1], padX + contentW / 2, reachY + 226);
    ctx.textAlign = "right";
    ctx.fillText(subStats[2], padX + contentW - 40, reachY + 226);

    // 6. 2x2 Meaningful Milestones & Discipline Grid
    const gridY = reachY + reachH + 34;
    const gap = 22;
    const tileW = (contentW - gap) / 2;
    const tileH = 176;
    const peakMonthName = MONTH_NAMES[data.rhythm.peakMonthIndex] || "Ноябрь";
    const peakMonthCount = data.rhythm.byMonth[data.rhythm.peakMonthIndex] || 0;

    const tiles = [
      {
        eyebrow: "ВИРУСНЫЙ КЛУБ",
        big: `${data.viral.over10k} рилсов 10K+`,
        sub: `${data.viral.over100k} пробили 100K+ · ${data.viral.over1m} миллионник`,
      },
      {
        eyebrow: "ЖЕЛЕЗНАЯ ДИСЦИПЛИНА",
        big: `${data.records.bestStreakDays} дней подряд`,
        sub: `лучший стрик · ${data.records.uniquePostingDays} активных дней`,
      },
      {
        eyebrow: "РЕКОРД ЗА ОДИН ДЕНЬ",
        big: `${data.records.maxPostsInDay} публикаций`,
        sub: "18 октября · в день миллионника",
      },
      {
        eyebrow: "ПИК ПРОДУКТИВНОСТИ",
        big: `${peakMonthName} · ${peakMonthCount}`,
        sub: `${data.rhythm.nightPostsCount} ночных поста (23:00–02:00)`,
      },
    ];

    tiles.forEach((tile, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const tx = padX + col * (tileW + gap);
      const ty = gridY + row * (tileH + gap);

      roundRectPath(ctx, tx, ty, tileW, tileH, 26);
      ctx.fillStyle = "rgba(255, 249, 243, 0.055)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(244, 144, 199, 0.28)";
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = "#f490c7";
      ctx.font = '800 18px "Onest", sans-serif';
      ctx.fillText(tile.eyebrow, tx + 28, ty + 42);

      ctx.fillStyle = "#ffffff";
      ctx.font = '900 40px "Onest", sans-serif';
      ctx.fillText(tile.big, tx + 28, ty + 96);

      ctx.fillStyle = "#c8b2c7";
      ctx.font = '500 19px "Onest", sans-serif';
      ctx.fillText(tile.sub, tx + 28, ty + 140);
    });

    // 7. Featured #1 Million-View Reel Card Strip (with real cover!)
    const hitY = gridY + tileH * 2 + gap + 34;
    const hitH = 228;
    roundRectPath(ctx, padX, hitY, contentW, hitH, 30);
    ctx.fillStyle = "rgba(255, 249, 243, 0.08)";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(244, 144, 199, 0.44)";
    ctx.stroke();

    const thumbW = 136;
    const thumbH = 180;
    const thumbX = padX + 26;
    const thumbY = hitY + (hitH - thumbH) / 2;
    if (hitCoverImg) {
      drawCoverImage(ctx, hitCoverImg, thumbX, thumbY, thumbW, thumbH, 18);
    } else {
      roundRectPath(ctx, thumbX, thumbY, thumbW, thumbH, 18);
      ctx.fillStyle = "#2f1738";
      ctx.fill();
    }
    roundRectPath(ctx, thumbX, thumbY, thumbW, thumbH, 18);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.stroke();

    const hitTextX = thumbX + thumbW + 30;
    const hit = data.hallOfFame.absoluteHit;
    ctx.textAlign = "left";
    ctx.fillStyle = "#ff97cf";
    ctx.font = '800 20px "Onest", sans-serif';
    ctx.fillText("АБСОЛЮТНЫЙ ХИТ ГОДА · #1 ПО ПРОСМОТРАМ И ЛАЙКАМ", hitTextX, hitY + 56);

    ctx.fillStyle = "#ffffff";
    ctx.font = '900 54px "Onest", sans-serif';
    ctx.fillText(`${fmtCompact(hit.views)} просм.`, hitTextX, hitY + 116);

    ctx.fillStyle = "#e6d4e6";
    ctx.font = '700 26px "Onest", sans-serif';
    ctx.fillText(
      `${fmtCompact(hit.likes)} лайков  ·  ${fmtInt(hit.comments)} комментариев  ·  18 октября`,
      hitTextX,
      hitY + 174
    );

    // 8. Clean Editorial Footer
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(250, 208, 230, 0.85)";
    ctx.font = '700 25px "Onest", sans-serif';
    ctx.fillText("marta-challenge.onrender.com", W / 2, H - 82);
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
