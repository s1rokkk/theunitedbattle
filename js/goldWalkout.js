// Особая сценическая анимация (Gold Walkout) при получении золотой карточки
import { sound } from './audio.js';

let rafId = null;
let timeouts = [];

function clearTimers() {
  timeouts.forEach((t) => clearTimeout(t));
  timeouts = [];
}

function stopParticles() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function startGoldParticles(canvas) {
  stopParticles();
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const colors = ['#fef08a', '#facc15', '#f59e0b', '#ffffff', '#fde68a'];
  const particles = Array.from({ length: 110 }, () => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2.5 + Math.random() * 7.5;
    return {
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      size: 3 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      alpha: 1,
      color: colors[Math.floor(Math.random() * colors.length)],
    };
  });

  const tick = () => {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    let alive = 0;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.14; // gravity
      p.vx *= 0.99;
      p.rot += p.vrot;
      p.alpha -= 0.008;

      if (p.alpha > 0.02) {
        alive++;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
        ctx.restore();
      }
    }

    if (alive > 0) {
      rafId = requestAnimationFrame(tick);
    } else {
      stopParticles();
    }
  };

  rafId = requestAnimationFrame(tick);
}

export function playGoldWalkout(card, renderCardHtml) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('goldWalkoutOverlay');
    const canvas = document.getElementById('goldParticlesCanvas');
    const teaser = document.getElementById('walkoutTeaser');
    const teaserFlag = document.getElementById('walkoutTeaserFlag');
    const teaserMeta = document.getElementById('walkoutTeaserMeta');
    const teaserOvr = document.getElementById('walkoutTeaserOvr');
    const holder = document.getElementById('walkoutCardHolder');
    const closeBtn = document.getElementById('walkoutCloseBtn');

    clearTimers();
    stopParticles();

    teaserFlag.innerHTML = `<img src="https://flagcdn.com/w160/${card.iso}.png" alt="${card.countryRu}" />`;
    teaserMeta.textContent = `Сезон ${card.season} · ${card.countryRu}`;
    teaserOvr.textContent = `${card.ovr} OVR`;

    teaser.classList.remove('is-hidden');
    holder.classList.add('is-hidden');
    closeBtn.classList.add('is-hidden');
    overlay.classList.remove('is-hidden');

    sound.playGoldWalkout();
    startGoldParticles(canvas);

    // Этап 2: Появление 3D-золотой карточки
    timeouts.push(
      setTimeout(() => {
        teaser.classList.add('is-hidden');
        holder.innerHTML = renderCardHtml(card, { ownedCount: 1, showQty: false });
        holder.classList.remove('is-hidden');
        closeBtn.classList.remove('is-hidden');
        startGoldParticles(canvas);
      }, 1350)
    );

    const finish = () => {
      clearTimers();
      stopParticles();
      overlay.classList.add('is-hidden');
      closeBtn.removeEventListener('click', finish);
      resolve();
    };

    closeBtn.addEventListener('click', finish);
  });
}
