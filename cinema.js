(() => {
  const duration = 6200;
  const android = /Android/i.test(navigator.userAgent);
  const decodedPhotos = new Map();
  let drawVersion = 0, preparing = false, preloadTimer;
  const treatments = ['portrait', 'duet', 'panorama', 'gallery', 'closeup'];
  const chapters = [
    ['01 / THE OPENING', '把时间，', '留给喜欢。', '每一个平凡的瞬间，都值得一场盛大的放映。'],
    ['02 / IN GOOD COMPANY', '有你在场，', '故事才完整。', '那些一起走过的日子，后来都成了光。'],
    ['03 / SOMEWHERE ELSE', '去远方，', '也回到自己。', '让风景经过镜头，让回忆慢慢靠近。'],
    ['04 / LITTLE WONDERS', '散落的日常，', '正在发光。', '一张照片，一次心动，一段不想忘记的时光。'],
    ['05 / THE AFTERGLOW', '这一刻，', '值得被记得。', '镜头会切换，喜欢的瞬间会一直留下。']
  ];
  let dialog, stage, progress, counter, pauseButton, soundButton, note, dots;
  let cleanMode = false, nativeRecordingFullscreen = false;
  let photos = [], audio, index = 0, elapsed = 0, last = 0, frame, paused = false, running = false, startedAudio = false, current, returnFocus;
  function node(tag, className, text) { const element = document.createElement(tag); element.className = className; if (text !== undefined) element.textContent = text; return element; }
  function button(text, label, action, className = '') { const element = node('button', className, text); element.type = 'button'; element.setAttribute('aria-label', label); element.title = label; element.addEventListener('click', action); return element; }
  function photoImage(photo, className) { const img = node('img', className); img.src = photo.src; img.alt = photo.caption || '相册照片'; img.decoding = 'async'; img.draggable = false; img.addEventListener('error', () => { if (!img.dataset.fallback) { img.dataset.fallback = '1'; img.src = './images/memory-01.jpg'; } }); return img; }
  async function decodeImage(image) {
    let timer;
    try { await Promise.race([image.decode(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Photo decode timed out')), 12000); })]); }
    finally { clearTimeout(timer); }
  }
  function decodedPhoto(photo) {
    if (decodedPhotos.has(photo.src)) return decodedPhotos.get(photo.src);
    const task = (async () => {
      const image = new Image(); image.decoding = 'async'; image.src = photo.src;
      try { await decodeImage(image); } catch { image.src = './images/memory-01.jpg'; await decodeImage(image); }
      return image;
    })();
    decodedPhotos.set(photo.src, task);
    // Retain only a small sliding window of original photos.
    if (decodedPhotos.size > 12) decodedPhotos.delete(decodedPhotos.keys().next().value);
    task.catch(() => { if (decodedPhotos.get(photo.src) === task) decodedPhotos.delete(photo.src); });
    return task;
  }
  function shotCount(shotIndex) {
    const treatment = treatments[shotIndex % treatments.length];
    return treatment === 'duet' ? 2 : treatment === 'gallery' ? 5 : treatment === 'portrait' ? 3 : 1;
  }
  async function prepareAndroidShot(shot, shotIndex) {
    const pictures = [...shot.querySelectorAll('.cinema-photo')];
    const decoded = await Promise.all(pictures.map((_, i) => decodedPhoto(photos[(shotIndex + i) % photos.length])));
    pictures.forEach((image, i) => { image.src = decoded[i].src; });
    // Bake the broad atmospheric blur into a tiny bitmap once, rather than
    // filtering a full-screen original under animated text on Android GPUs.
    const canvas = document.createElement('canvas'); canvas.width = 192; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.filter = 'blur(10px) brightness(.22) saturate(.65)';
    ctx.drawImage(decoded[0], -24, -16, 240, 160);
    shot.querySelector('.cinema-ambient').src = canvas.toDataURL('image/jpeg', .7);
    await Promise.all([...shot.querySelectorAll('img')].map(decodeImage));
  }
  function setCleanMode(enabled) {
    cleanMode = enabled; dialog.classList.toggle('cinema-clean', enabled);
    if (enabled) { stage.tabIndex = -1; stage.focus({ preventScroll: true }); }
    else dialog.querySelector('.cinema-close').focus({ preventScroll: true });
  }
  async function toggleRecording() {
    if (cleanMode) {
      setCleanMode(false);
      if (document.fullscreenElement === dialog) await document.exitFullscreen().catch(() => {});
      nativeRecordingFullscreen = false; return;
    }
    setCleanMode(true);
    try {
      if (document.fullscreenElement !== dialog) await dialog.requestFullscreen();
      nativeRecordingFullscreen = cleanMode && document.fullscreenElement === dialog;
    } catch { /* Keep the recording layout when native fullscreen is unavailable. */ }
  }
  function build() {
    dialog = node('dialog', 'cinema'); dialog.setAttribute('aria-label', '光影相册 · 沉浸展示');
    dialog.classList.toggle('cinema-android', android);
    dialog.addEventListener('scroll', () => { if (dialog.scrollTop || dialog.scrollLeft) dialog.scrollTo(0, 0); });
    stage = node('div', 'cinema-stage');
    const atmosphere = node('div', 'cinema-atmosphere'); atmosphere.setAttribute('aria-hidden', 'true');
    const header = node('header', 'cinema-header');
    const brand = node('div', 'cinema-brand'); brand.append(node('span', '', 'M / R'), node('span', '', '光影相册'), node('small', '', 'A FILM BY YOU'));
    const headerActions = node('div', 'cinema-header-actions');
    note = node('span', 'cinema-sound-note', '');
    soundButton = button('♪', '播放背景音乐', toggleSound, 'cinema-icon');
    const full = button('⛶', '纯净全屏录屏（Esc 或双击画面恢复）', toggleRecording, 'cinema-icon');
    headerActions.append(note, soundButton, full, button('×', '退出展示', close, 'cinema-icon cinema-close')); header.append(brand, headerActions);
    const footer = node('div', 'cinema-footer');
    const meta = node('div', 'cinema-meta'); counter = node('span', 'cinema-counter'); meta.append(node('span', 'cinema-live', 'NOW SHOWING'), counter);
    dots = node('div', 'cinema-chapters'); dots.setAttribute('aria-label', '选择镜头');
    const transport = node('div', 'cinema-transport');
    pauseButton = button('Ⅱ', '暂停展示', togglePause, 'cinema-icon');
    transport.append(button('←', '上一个镜头', () => move(-1), 'cinema-icon'), pauseButton, button('→', '下一个镜头', () => move(1), 'cinema-icon'));
    footer.append(meta, dots, transport);
    const track = node('div', 'cinema-progress'); progress = node('div', 'cinema-progress-fill'); track.append(progress);
    const credit = node('span', 'cinema-credit', 'Authored by FK @ 蜡笔小新');
    dialog.append(stage, atmosphere, header, footer, track, credit); document.body.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (cleanMode) void toggleRecording(); else close(); });
    dialog.addEventListener('dblclick', event => { if (cleanMode && !event.target.closest('button')) void toggleRecording(); });
    document.addEventListener('fullscreenchange', () => { if (nativeRecordingFullscreen && document.fullscreenElement !== dialog) { nativeRecordingFullscreen = false; if (cleanMode) setCleanMode(false); } });
    dialog.addEventListener('keydown', event => {
      if (event.key.toLowerCase() === 'f') { event.preventDefault(); void toggleRecording(); }
      if (event.target.closest('button') && event.code === 'Space') return;
      if (event.code === 'Space') { event.preventDefault(); togglePause(); }
      if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
    });
    document.addEventListener('visibilitychange', () => { last = 0; });
  }
  function draw() {
    const version = ++drawVersion, shotIndex = index;
    const treatment = treatments[index % treatments.length]; const chapter = chapters[index % chapters.length];
    const shot = node('section', `cinema-shot shot-${treatment}`); shot.style.setProperty('--shot-duration', `${duration}ms`);
    const primary = photos[index % photos.length];
    const ambient = photoImage(primary, 'cinema-ambient'); ambient.alt = ''; ambient.setAttribute('aria-hidden', 'true'); shot.append(ambient);
    const art = node('div', 'cinema-art');
    const count = shotCount(index);
    for (let i = 0; i < count; i++) {
      const photo = photos[(index + i) % photos.length];
      const figure = node('figure', `cinema-frame frame-${i}`); figure.append(photoImage(photo, 'cinema-photo'));
      if (i === 0 || treatment === 'duet') figure.append(node('figcaption', '', `${String((index + i) % photos.length + 1).padStart(2, '0')} / ${photo.name || 'OUR MEMORIES'}`));
      art.append(figure);
    }
    const copy = node('div', 'cinema-copy');
    const heading = node('h2', ''); heading.append(node('span', '', chapter[1]), node('em', '', chapter[2]));
    copy.append(node('p', 'cinema-kicker', chapter[0]), heading, node('p', 'cinema-caption', primary.caption || chapter[3]), node('span', 'cinema-copy-line'));
    shot.append(art, copy, node('span', 'cinema-watermark', '2026'));
    const present = () => {
    if (version !== drawVersion || !running) return;
    const previous = current; current = shot; preparing = false; elapsed = 0; last = 0;
    // Rapid manual navigation must not accumulate overlapping full-screen layers.
    stage.querySelectorAll('.leaving').forEach(old => old.remove());
    stage.append(shot);
    if (previous) { previous.classList.add('leaving'); setTimeout(() => previous.remove(), android ? 420 : 1250); }
    counter.textContent = `${String(index + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
    dots.replaceChildren(...treatments.map((_, i) => { const dot = button(`${String(i + 1).padStart(2, '0')}`, `${chapters[i][0]}：${chapters[i][1]}${chapters[i][2]}`, () => { index = i; elapsed = 0; last = 0; draw(); }, 'cinema-chapter'); dot.setAttribute('aria-current', String(index % 5 === i)); return dot; }));
    progress.style.transform = 'scaleX(0)';
    clearTimeout(preloadTimer);
    if (android) {
      // Include every photo in the next treatment (the gallery uses five).
      // Decode them after the short entry transition, not at the next cut.
      preloadTimer = setTimeout(async () => {
        const next = (shotIndex + 1) % photos.length;
        for (let i = 0; i < shotCount(next) && version === drawVersion && running; i++) {
          try { await decodedPhoto(photos[(next + i) % photos.length]); } catch {}
        }
      }, 700);
    } else for (let i = 1; i <= 2; i++) { const preload = new Image(); preload.src = photos[(index + i) % photos.length].src; }
    };
    if (android) {
      preparing = true;
      prepareAndroidShot(shot, shotIndex).then(present).catch(() => {
        // A failed decorative canvas must not leave the presentation stuck.
        if (version === drawVersion && running) present();
      });
    } else present();
  }
  function move(direction) { index = (index + direction + photos.length) % photos.length; elapsed = 0; last = 0; draw(); }
  function togglePause() { paused = !paused; dialog.classList.toggle('cinema-paused', paused); pauseButton.textContent = paused ? '▶' : 'Ⅱ'; pauseButton.setAttribute('aria-label', paused ? '继续展示' : '暂停展示'); pauseButton.title = paused ? '继续展示' : '暂停展示'; last = 0; }
  function tick(now) {
    if (!running) return;
    if (!paused && !preparing && !document.hidden) { if (last) elapsed += Math.min(now - last, 100); if (elapsed >= duration) { move(1); } progress.style.transform = `scaleX(${Math.min(elapsed / duration, 1)})`; }
    last = now; frame = requestAnimationFrame(tick);
  }
  function updateSound() {
    const available = !!audio?.getAttribute('src'); const playing = available && !audio.paused;
    soundButton.textContent = playing ? '♫' : '♪'; soundButton.setAttribute('aria-label', playing ? '暂停背景音乐' : '播放背景音乐'); soundButton.setAttribute('aria-pressed', String(playing));
    note.textContent = available ? (playing ? 'SOUND ON' : 'SOUND OFF') : '可在照片墙设置音乐';
  }
  async function toggleSound() { if (!audio?.getAttribute('src')) return; if (audio.paused) { try { await audio.play(); startedAudio = true; } catch {} } else audio.pause(); updateSound(); }
  function close() {
    cleanMode = false; nativeRecordingFullscreen = false; dialog.classList.remove('cinema-clean');
    running = false; drawVersion++; preparing = false; clearTimeout(preloadTimer); decodedPhotos.clear(); cancelAnimationFrame(frame);
    audio?.pause();
    audio?.removeEventListener('play', updateSound); audio?.removeEventListener('pause', updateSound);
    if (document.fullscreenElement === dialog) document.exitFullscreen().catch(() => {});
    dialog.close(); stage.replaceChildren(); current = null; returnFocus?.focus({ preventScroll: true });
  }
  window.MemoryCinema = {
    open(source, soundtrack) {
      if (!source?.length || running) return;
      if (!dialog) build();
      // Round the sequence to a complete five-shot chapter, even for one photo.
      photos = Array.from({ length: Math.ceil(source.length / 5) * 5 }, (_, i) => ({ ...source[i % source.length] })); audio = soundtrack; index = 0; elapsed = 0; last = 0; paused = false; startedAudio = false;
      returnFocus = document.activeElement; dialog.classList.remove('cinema-paused'); pauseButton.textContent = 'Ⅱ'; pauseButton.setAttribute('aria-label', '暂停展示');
      dialog.showModal(); running = true; draw(); frame = requestAnimationFrame(tick);
      audio?.addEventListener('play', updateSound); audio?.addEventListener('pause', updateSound);
      updateSound(); dialog.querySelector('.cinema-close').focus({ preventScroll: true }); dialog.scrollTo(0, 0);
    }
  };
})();
