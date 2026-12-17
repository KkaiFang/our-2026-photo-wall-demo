/* Homepage atmosphere. Bundled CC0 fireworks recordings; no runtime third-party requests. */
(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const settingsDialog = document.querySelector('#musicDialog');
    if (!settingsDialog) return;
    const key = 'memory-fireworks-settings';
    let preferences = { enabled: true, sound: false };
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      for (const name of ['enabled', 'sound']) {
        if (typeof saved?.[name] === 'boolean') preferences[name] = saved[name];
      }
    } catch { /* Private browsing can deny storage. */ }
    const section = document.createElement('section');
    section.className = 'fireworks-settings';
    section.setAttribute('aria-label', '烟花氛围设置');
    section.innerHTML = '<h3>烟花氛围 · A LITTLE CELEBRATION</h3>' +
      '<label class="fireworks-option"><span>烟花粒子<small>在主页的夜空中，偶尔绽放一场烟花</small></span><input id="fireworksEnabled" type="checkbox" role="switch" aria-label="烟花粒子"></label>' +
      '<label class="fireworks-option"><span>烟花声音<small>真实烟花爆响与余韵，与背景音乐独立控制</small></span><input id="fireworksSound" type="checkbox" role="switch" aria-label="烟花声音"></label>' +
      '<p class="fireworks-hint">烟花默认开启，声音默认关闭；可手动开启音效。打开窗口或进入放映时，烟花和音效会自动暂停。</p>';
    settingsDialog.append(section);
    const enabledInput = section.querySelector('#fireworksEnabled');
    const soundInput = section.querySelector('#fireworksSound');
    enabledInput.checked = preferences.enabled;
    soundInput.checked = preferences.sound;
    const canvas = document.createElement('canvas');
    canvas.className = 'fireworks-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { section.hidden = true; canvas.remove(); return; }
    let width = 0, height = 0, raf = 0, lastTime = 0, active = false;
    const rockets = [], sparks = [];
    // Eight independent lanes keep several blooms visible instead of one isolated burst.
    const launchSlots = Array.from({ length: 8 }, () => 0);
    const colors = ['255,205,131', '255,162,163', '153,226,224', '206,181,255'];
    const random = (min, max) => min + Math.random() * (max - min);
    const blocked = () => document.hidden || !!document.querySelector('dialog[open]');
    let audioContext, master, recordingsPromise, activated = false, soundSequence = 0;
    const recordings = [];
    const voices = new Set();
    const canSound = () => active && preferences.sound && activated && !blocked();

    function stopSounds() {
      for (const voice of [...voices]) voice.stop();
    }
    async function syncSound() {
      canvas.dataset.sound = !preferences.enabled || !preferences.sound ? 'off' :
        blocked() ? 'paused' : activated ? recordings.length ? 'ready' : 'loading' : 'waiting';
      if (!canSound()) {
        stopSounds();
        if (audioContext?.state === 'running') await audioContext.suspend().catch(() => {});
        return;
      }
      try {
        if (!audioContext) {
          const Audio = window.AudioContext || window.webkitAudioContext;
          if (!Audio) { canvas.dataset.sound = 'unavailable'; return; }
          audioContext = new Audio();
          master = audioContext.createGain();
          master.gain.value = 1.6;
          const limiter = audioContext.createDynamicsCompressor();
          limiter.threshold.value = -6;
          limiter.knee.value = 6;
          limiter.ratio.value = 20;
          limiter.attack.value = .003;
          limiter.release.value = .15;
          master.connect(limiter);
          // Attenuate after limiting so the final effects output is half of the previous one-third level.
          const effectsVolume = audioContext.createGain();
          effectsVolume.gain.value = 1 / 6;
          limiter.connect(effectsVolume);
          effectsVolume.connect(audioContext.destination);
        }
        if (audioContext.state === 'suspended') await audioContext.resume();
        if (!recordingsPromise) {
          recordingsPromise = Promise.allSettled([1, 2, 3].map(async index => {
            const response = await fetch('./audio/firework-burst-' + index + '.mp3');
            if (!response.ok) throw new Error('Firework audio unavailable');
            const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
            recordings.push(buffer);
          }));
        }
        await recordingsPromise;
        // A modal or a toggle may have changed while the browser resumed audio.
        if (!canSound()) {
          stopSounds();
          await audioContext.suspend();
        } else {
          canvas.dataset.sound = recordings.length ? 'ready' : 'unavailable';
        }
      } catch { canvas.dataset.sound = 'waiting'; }
    }
    function playSound(kind, x) {
      if (kind !== 'burst' || !recordings.length || !canSound() || audioContext?.state !== 'running' || voices.size >= 16) return;
      const now = audioContext.currentTime;
      const gain = audioContext.createGain();
      const source = audioContext.createBufferSource();
      source.buffer = recordings[soundSequence++ % recordings.length];
      const nodes = [source, gain];
      const duration = source.buffer.duration;
      source.connect(gain);
      gain.gain.value = random(.75, .95);
      if (audioContext.createStereoPanner) {
        const pan = audioContext.createStereoPanner();
        pan.pan.value = (x / width - .5) * 1.3;
        gain.connect(pan);
        pan.connect(master);
        nodes.push(pan);
      } else gain.connect(master);
      const voice = { stop() { try { source.stop(); } catch {} cleanup(); } };
      function cleanup() {
        voices.delete(voice);
        for (const node of nodes) node.disconnect();
      }
      source.onended = cleanup;
      voices.add(voice);
      source.start(now);
      source.stop(now + duration + .05);
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
    function launch(slot) {
      const lane = [0, 4, 2, 6, 1, 5, 3, 7][slot];
      const x = width * (.08 + lane * .12 + random(-.025, .025));
      const rocket = { slot, x, y: height * .86, startY: height * .86,
        target: height * random(.12, .48), age: 0, life: random(.55, .8), sparkLife: random(1.8, 2.2),
        color: colors[Math.floor(Math.random() * colors.length)] };
      rockets.push(rocket);
      return (rocket.life + rocket.sparkLife) * 1000;
    }
    function burst(rocket) {
      playSound('burst', rocket.x);
      const count = width < 600 ? 56 : 82;
      const maxSparks = width < 600 ? 720 : 1050;
      for (let i = 0; i < count && sparks.length < maxSparks; i++) {
        const angle = Math.PI * 2 * i / count + random(-.04, .04);
        const speed = random(35, width < 600 ? 130 : 180);
        sparks.push({ slot: rocket.slot, x: rocket.x, y: rocket.y, vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed, age: 0, life: rocket.sparkLife * random(.9, 1), color: rocket.color });
      }
    }
    function frame(time) {
      if (!active) return;
      const dt = Math.min((time - lastTime) / 1000 || 0, .04);
      lastTime = time;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      for (let slot = 0; slot < launchSlots.length; slot++) {
        launchSlots[slot] -= dt * 1000;
        if (launchSlots[slot] <= 0) launchSlots[slot] = launch(slot);
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.age += dt;
        const previousY = r.y;
        r.y = r.startY + (r.target - r.startY) * (1 - (1 - Math.min(r.age / r.life, 1)) ** 2);
        ctx.strokeStyle = 'rgba(' + r.color + ',.7)';
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x, Math.min(previousY + 14, r.startY)); ctx.stroke();
        if (r.age >= r.life) { burst(r); rockets.splice(i, 1); }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.age += dt;
        if (p.age >= p.life) { sparks.splice(i, 1); continue; }
        const oldX = p.x, oldY = p.y;
        const drag = Math.exp(-.7 * dt);
        p.vx *= drag; p.vy = p.vy * drag + 30 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        const fade = (1 - p.age / p.life) ** 1.4;
        ctx.strokeStyle = 'rgba(' + p.color + ',' + fade * .85 + ')';
        ctx.lineWidth = 1.25;
        ctx.beginPath(); ctx.moveTo(oldX - p.vx * .025, oldY - p.vy * .025); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.fillStyle = 'rgba(' + p.color + ',' + fade + ')';
        ctx.fillRect(p.x, p.y, 1.5, 1.5);
      }
      raf = requestAnimationFrame(frame);
    }
    function refresh() {
      soundInput.disabled = !preferences.enabled;
      const shouldRun = preferences.enabled && !blocked();
      canvas.hidden = !shouldRun;
      canvas.dataset.state = shouldRun ? 'running' : preferences.enabled ? 'paused' : 'off';
      if (shouldRun !== active) {
        active = shouldRun;
        if (active) {
          lastTime = performance.now();
          for (let slot = 0; slot < launchSlots.length; slot++) launchSlots[slot] = 200 + slot * 90;
          raf = requestAnimationFrame(frame);
        } else {
          cancelAnimationFrame(raf);
          rockets.length = 0; sparks.length = 0;
          ctx.clearRect(0, 0, width, height);
        }
      }
      void syncSound();
    }
    for (const [input, name] of [[enabledInput, 'enabled'], [soundInput, 'sound']]) {
      input.addEventListener('change', () => {
        preferences[name] = input.checked;
        try { localStorage.setItem(key, JSON.stringify(preferences)); } catch {}
        refresh();
      });
    }
    function activate() { activated = true; void syncSound(); }
    document.addEventListener('pointerdown', activate, { passive: true });
    document.addEventListener('keydown', activate);
    document.addEventListener('visibilitychange', refresh);
    // Observe only dialog state; settings text and canvas updates must not retrigger this.
    new MutationObserver(refresh).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    window.addEventListener('resize', resize, { passive: true });
    resize();
    refresh();
  });
})();
