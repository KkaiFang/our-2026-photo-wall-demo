const $ = selector => document.querySelector(selector);
const demoMode = window.PHOTO_WALL_CONFIG?.demo === true;
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const sampleCaptions = ['山野有约，快乐无边','看见日落的那一刻','翻过山，就有了答案','抬头，是同一片星空','把日子过成喜欢的样子','和你们一起，真好','友情出镜，永远热烈','这一刻，刚刚好','平凡日常也有光','成为更喜欢的自己','做自己的主角','身边的人，就是答案','幸福有了具体的模样','去海边，把烦恼交给风','总有风景值得奔赴','在远方，也在当下','海风替我说了想念','每一次相聚都值得','把快乐调大一点','热爱永不散场','留住这个笑容','向着光，继续走','今天也很开心','走出去，世界很大','在别处，找到自己','一起走过的路都算数','今晚，让我们尽情快乐','天地辽阔，心有所向','去山里，找回自己','日落是今天的温柔','唱给这一年的我们','属于我们的 2026'];
const samples = sampleCaptions.map((caption, i) => ({ id: `sample-${i}`, src: `./images/memory-${String(i + 1).padStart(2, '0')}.jpg`, name: '2026 · 示例回忆', caption, sample: true }));
let realPhotos = [], allPhotos = [...samples], motion = true, spotlightTimer, releaseTimer, spotlightTile = null, activeIndex = 0, files = [], uploading = false, serverAvailable = true;
let localReady = !demoMode, clearingLocal = false;
let photosReady = false, photosSyncing = false;
let photoActionBusy=false,replacementId=null,captionEditorId=null,metadataField=null;
let wallEntranceDone=false,wallEntranceVersion=0,wallEntranceTimer;
let wallRenderVersion=0,wallReplacing=false;
const wallSamples=[1,5,9,14,20,27].map(n=>({...samples[n-1],src:`./images/wall/memory-${String(n).padStart(2,'0')}.jpg`}));
const wallThumbnailCache=new Map();
const cacheError = error => error?.name === 'QuotaExceededError' ? '浏览器空间不足，请删除部分本机照片或清空本机素材后重试。' : '无法保存到浏览器，请检查是否禁用了网站存储，或退出无痕模式后重试。';
function readLocal(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function writeLocal(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
const owner = readLocal('memory-owner', null) || Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
writeLocal('memory-owner', owner);
let myIds = readLocal('memory-photo-ids', []);
$('#authorInput').value = readLocal('memory-author', '');
function toast(message) { const node = $('#toast'); node.textContent = message; node.classList.add('visible'); clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove('visible'), 3600); }
function openDialog(id) { const dialog = $(id); if (!dialog.open) dialog.showModal(); }
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => { if (button.closest('dialog').id === 'uploadDialog' && uploading || button.closest('dialog').id === 'photoDialog' && photoActionBusy) return; button.closest('dialog').close(); }));
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.addEventListener('click', event => { if (event.target !== dialog || uploading && dialog.id === 'uploadDialog' || photoActionBusy && dialog.id === 'photoDialog') return; const bounds = dialog.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (uploading && dialog.id === 'uploadDialog' || photoActionBusy && dialog.id === 'photoDialog') event.preventDefault(); });
});
function makePositions() {
  const result = [];
  // Follow the reference's staggered portrait-photo columns, including both
  // upper lobes, the central notch, and the single-column bottom point.
  const columns = [
    [22, 46.5], [11, 56.7], [4.5, 65.5], [0, 71.1], [2.4, 78.7],
    [6.3, 85.3], [11.3, 91.2], [18.4, 100], [11.3, 91.2],
    [6.3, 85.3], [2.4, 78.7], [0, 71.1], [4.5, 65.5], [11, 56.7], [22, 46.5]
  ];
  columns.forEach(([top, bottom], col) => {
    const count = Math.max(2, Math.round((bottom - top) / 13.3));
    const height = (bottom - top) / count;
    for (let row = 0; row < count; row++) result.push({ left: col / columns.length * 100, top: top + row * height, width: 100 / columns.length, height });
  });
  return result;
}
function renderWall() {
  clearTimeout(releaseTimer);
  spotlightTile?.classList.remove('spotlight');
  spotlightTile = null;
  const version=++wallRenderVersion,slots=[];wallReplacing=true;
  const fragment = document.createDocumentFragment();
  const sources = realPhotos.length ? [...realPhotos, ...samples] : [...samples];
  let seed = 2026;
  for (let i = sources.length - 1; i > 0; i--) { seed = (seed * 1664525 + 1013904223) >>> 0; const j = seed % (i + 1); [sources[i], sources[j]] = [sources[j], sources[i]]; }
  makePositions().forEach(({ left, top, width, height }, i) => {
    const photo = wallSamples[i % wallSamples.length];
    const tile = document.createElement('button'); tile.className = 'photo-tile'; tile.style.left = `calc(${left}% + .5px)`; tile.style.top = `calc(${top}% + .5px)`; tile.style.width = `calc(${width}% - 1px)`; tile.style.height = `calc(${height}% - 1px)`; tile.style.setProperty('--tilt', `${i % 2 ? 3 : -3}deg`); tile.dataset.id = photo.id; tile.dataset.caption = photo.caption; tile.setAttribute('aria-label', `${photo.name}：${photo.caption}，查看大图`);
    if(!wallEntranceDone){
      const x=(left+width/2-50)/50,y=(top+height/2-50)/50;
      // Expand each tile away from the heart's centre, then gather it back
      // along that same radial path. Tile-relative offsets also suit phones.
      tile.style.setProperty('--arrival-x',`${(x*500).toFixed(1)}%`);
      tile.style.setProperty('--arrival-y',`${(y*270).toFixed(1)}%`);
      tile.style.setProperty('--settle-x',`${(-x*3).toFixed(1)}px`);
      tile.style.setProperty('--settle-y',`${(-y*3).toFixed(1)}px`);
      tile.style.setProperty('--arrival-delay',`${Math.round(120+Math.hypot(x,y)*190+(i%5)*35)}ms`);
    }
    const img = document.createElement('img'); img.src = photo.src; img.alt = ''; img.draggable = false; img.decoding = 'async'; img.addEventListener('error', () => { if (!img.dataset.fallback) { img.dataset.fallback = '1'; img.src = './images/memory-01.jpg'; } }); tile.append(img);
    tile.addEventListener('click', () => showPhoto(tile.dataset.id)); fragment.append(tile);
    tile.addEventListener('pointerenter',()=>promoteWallPhoto(tile));
    tile.addEventListener('focus',()=>promoteWallPhoto(tile));
    slots.push({tile,photo:sources[i % sources.length]});
  });
  // Swap placeholders while detached, before the first visible frame.
  // A visible cross-fade between unrelated photos still gives away the swap.
  prepareWallPhotos(slots,version).then(prepared=>{
    if(version!==wallRenderVersion||!prepared)return;
    requestAnimationFrame(()=>{
      if(version!==wallRenderVersion)return;
      prepared.forEach(({tile,photo,image})=>{
        if(!image)return;
        tile.replaceChildren(image);tile.dataset.id=photo.id;tile.dataset.caption=photo.caption;
        tile.setAttribute('aria-label',`${photo.name}：${photo.caption}，查看大图`);
      });
      $('#photoWall').replaceChildren(fragment);
      enterPhotoWall().then(()=>{
        if(version!==wallRenderVersion)return;
        wallReplacing=false;
      });
    });
  });
}
function decodeWallImage(image){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Photo decode timed out')),12000);
    image.decode().then(resolve,reject).finally(()=>clearTimeout(timer));
  });
}
function wallThumbnail(photo){
  if(wallThumbnailCache.has(photo.src))return wallThumbnailCache.get(photo.src);
  const task=(async()=>{
    // Bundled samples already have tiny counterparts. Their full-size
    // originals are only needed when a photo is enlarged.
    if(photo.sample)return photo.src.replace('./images/','./images/wall/');
    const cache=typeof PhotoWallCache!=='undefined'&&PhotoWallCache.loadWallThumbnail&&photo.id?PhotoWallCache:null;
    if(cache){try{const saved=await cache.loadWallThumbnail(photo);if(saved)return saved;}catch{}}
    const source=new Image();source.decoding='async';source.src=photo.src;
    try{await decodeWallImage(source);}catch(error){source.removeAttribute('src');throw error;}
    const scale=Math.min(1,160/Math.max(source.naturalWidth,source.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(source.naturalWidth*scale));canvas.height=Math.max(1,Math.round(source.naturalHeight*scale));
    const context=canvas.getContext('2d',{alpha:false});context.drawImage(source,0,0,canvas.width,canvas.height);
    const src=canvas.toDataURL('image/jpeg',.48);
    source.removeAttribute('src');canvas.width=canvas.height=1;
    if(cache)cache.saveWallThumbnail(photo,src).catch(()=>{});
    return src;
  })().catch(()=>{wallThumbnailCache.delete(photo.src);return null;});
  wallThumbnailCache.set(photo.src,task);
  if(wallThumbnailCache.size>120)wallThumbnailCache.delete(wallThumbnailCache.keys().next().value);
  return task;
}
async function prepareWallPhotos(slots,version){
  const prepared=new Array(slots.length);let next=0;
  const worker=async()=>{
    while(next<slots.length&&version===wallRenderVersion){
      const index=next++,{tile,photo}=slots[index];let image=null;
      try{
        const src=await wallThumbnail(photo);
        if(src&&version===wallRenderVersion){image=new Image();image.alt='';image.draggable=false;image.decoding='async';image.src=src;await decodeWallImage(image);image.dataset.fullSrc=photo.src;image.dataset.thumbSrc=src;}
      }catch{image=null;}
      prepared[index]={tile,photo,image};
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  };
  await Promise.all([worker(),worker()]);
  return version===wallRenderVersion?prepared:null;
}
async function enterPhotoWall(onStarted=()=>{}){
  const wall=$('#photoWall'),version=++wallEntranceVersion;clearTimeout(wallEntranceTimer);
  wall.classList.remove('wall-arriving','wall-preparing');
  if(wallEntranceDone){onStarted();return;}
  wall.classList.add('wall-preparing');
  // Start with decoded photos, so the landing fills the cells with pictures
  // instead of showing empty rectangles on a cold refresh. Never wait forever.
  const images=[...wall.querySelectorAll('img')];
  await Promise.race([Promise.allSettled(images.map(img=>img.decode())),new Promise(resolve=>setTimeout(resolve,2200))]);
  // Start when the wall is actually in view, including mobile layouts and
  // refreshes that restore the page farther down.
  await new Promise(resolve=>{const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();resolve();}},{threshold:.15});observer.observe(wall);});
  await new Promise(resolve=>setTimeout(resolve,250));
  if(version!==wallEntranceVersion)return;
  await new Promise(resolve=>requestAnimationFrame(()=>{
    if(version===wallEntranceVersion){wallEntranceDone=true;wall.classList.replace('wall-preparing','wall-arriving');onStarted();}
    resolve();
  }));
  await new Promise(resolve=>setTimeout(resolve,2300));
  if(version===wallEntranceVersion)wall.classList.remove('wall-arriving');
}
const filmTexts = [ ['THE GOOD DAYS', '开心的事，<br>在年终总结。'], ['LEAVE IT BEHIND', '不开心的事，<br>在今年了结。'], ['WITH MY PEOPLE', '友情出镜，<br>感谢有你在场。'], ['THIS IS OUR YEAR', '每一帧，都是<br>属于我们的 2026。'], ['KEEP THE MOMENT', '平凡日子里，<br>也藏着闪光。'], ['TO THE NEXT CHAPTER', '下一场好风景，<br>还想和你一起。'] ];
function renderFilm() {
  const filmPhotos = [...realPhotos.slice(0, 18), ...[samples[6], samples[28], samples[5], samples[17], samples[13], samples[23]]];
  const count = Math.max(6, filmPhotos.length); const sequence = document.createDocumentFragment();
  for (let repeat = 0; repeat < 2; repeat++) for (let i = 0; i < count; i++) {
    const photo = filmPhotos[i % filmPhotos.length], text = filmTexts[i % filmTexts.length];
    const card = document.createElement('button'); card.className = 'film-card'; card.setAttribute('aria-label', `查看照片：${photo.caption}`); if (repeat) { card.tabIndex = -1; card.setAttribute('aria-hidden', 'true'); }
    const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.fetchPriority = 'low'; img.src = photo.src;
    const copy = document.createElement('span'); copy.className = 'film-copy'; copy.innerHTML = `<small>${text[0]}</small><strong>${text[1]}</strong>`;
    const no = document.createElement('span'); no.className = 'film-no'; no.textContent = `2026 / ${String(i + 1).padStart(2,'0')}`;
    card.append(img, copy, no); card.addEventListener('click', () => showPhoto(photo.id)); sequence.append(card);
  }
  $('#filmStrip').replaceChildren(sequence); $('#filmStrip').style.setProperty('--film-duration', `${count * 11}s`);
}
function renderStats() { $('#photoCount').textContent = realPhotos.length ? (demoMode ? `${realPhotos.length} 张本机照片，正在放映` : `${realPhotos.length} 张真实回忆，正在珍藏`) : `${samples.length} 张示例回忆，等你入镜`; $('#sampleLabel').textContent = realPhotos.length ? (demoMode ? '仅当前浏览器可见' : '每一张，都是我们') : '示例照片 · 等你加入'; $('#galleryCount').textContent = allPhotos.length; $('#galleryTotal').textContent = allPhotos.length; }
function updatePhotos() { photosReady = true; allPhotos = [...realPhotos, ...samples]; renderFilm(); renderWall(); renderStats(); if ($('#galleryDialog').open) renderGallery(); }
async function syncPhotos() {
  if (demoMode || photosSyncing || photoActionBusy || captionEditorId) return;
  photosSyncing = true;
  try { const response = await fetch('/api/photos', { cache: 'no-store' }); if (!response.ok) throw new Error(); const data = await response.json(); if (!Array.isArray(data.photos)) throw new Error(); serverAvailable = true; if (JSON.stringify(data.photos) !== JSON.stringify(realPhotos)) { realPhotos = data.photos; updatePhotos(); } }
  catch { serverAvailable = false; }
  finally { photosSyncing = false; if (!photosReady) updatePhotos(); }
}
async function promoteWallPhoto(tile){
  const image=tile.querySelector('img'),src=image?.dataset.fullSrc;
  if(!src||image.getAttribute('src')===src)return;
  const full=new Image();full.decoding='async';full.src=src;
  try{await decodeWallImage(full);if(tile.isConnected&&tile.querySelector('img')===image){image.src=src;await decodeWallImage(image);}}catch{}
}
async function runSpotlight() {
  if (wallReplacing || !motion || document.hidden || document.querySelector('dialog[open]') || $('#photoWall').matches('.wall-preparing,.wall-arriving')) return;
  const wall = $('#photoWall');
  if (wall.matches(':hover')) return;
  if (spotlightTile) spotlightTile.classList.remove('spotlight');
  const tiles = [...wall.querySelectorAll('.photo-tile')].filter(tile => tile !== spotlightTile && tile.querySelector('img')?.complete);
  const tile = tiles[Math.floor(Math.random() * tiles.length)];
  const image = tile?.querySelector('img');
  if (!tile || !image) return;
  const reveal = () => {
    if (wallReplacing || !motion || document.hidden || !tile.isConnected || wall.matches(':hover')) return;
    spotlightTile = tile;
    requestAnimationFrame(() => tile.classList.add('spotlight'));
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
      tile.classList.remove('spotlight');if(spotlightTile===tile)spotlightTile=null;
      setTimeout(()=>{if(tile.isConnected&&!tile.matches(':hover')&&!tile.classList.contains('spotlight')&&image.dataset.thumbSrc)image.src=image.dataset.thumbSrc;},950);
    },1650);
  };
  await promoteWallPhoto(tile);
  reveal();
}
function scheduleSpotlight() { clearTimeout(spotlightTimer); spotlightTimer = setTimeout(() => { runSpotlight(); scheduleSpotlight(); }, 2250 + Math.random()*1500); }
function applyMotion() { document.body.classList.toggle('motion-paused', !motion); document.body.classList.toggle('motion-enabled', motion); $('#motionButton').setAttribute('aria-pressed', String(motion)); $('#motionButton span:last-child').textContent = motion ? '自动放映' : '已暂停'; if (!motion) { document.querySelectorAll('.spotlight').forEach(node => node.classList.remove('spotlight')); spotlightTile = null; } }
$('#motionButton').addEventListener('click', () => { motion = !motion; applyMotion(); });
$('#fullscreenButton').addEventListener('click', async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); else toast('当前浏览器暂不支持全屏'); } catch { toast('当前浏览器暂不支持全屏'); } });
async function shareWall() {
  if (navigator.share) { try { await navigator.share({ title: '属于我们的 2026', text: '把你的一张照片，也拼进我们的2026。', url: location.href }); return; } catch (error) { if (error.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(location.href); toast('照片墙链接已复制，发给你的朋友吧'); } catch { prompt('复制这个链接，邀请朋友加入', location.href); }
}
$('#shareButton').addEventListener('click', shareWall);
function renderGallery() {
  const fragment = document.createDocumentFragment();
  allPhotos.forEach(photo => {
    const button = document.createElement('button'); button.className = 'gallery-item';
    const img = document.createElement('img'); img.src = photo.src; img.alt = photo.caption; img.loading = 'lazy';
    const title = document.createElement('strong'); title.textContent = photo.caption;
    const name = document.createElement('small'); name.textContent = photo.sample ? '示例照片' : photo.name;
    button.append(img, title, name);
    if (myIds.includes(photo.id)) { const tag = document.createElement('span'); tag.className = 'my-tag'; tag.textContent = '我上传的'; button.append(tag); }
    button.addEventListener('click', () => showPhoto(photo.id)); fragment.append(button);
  }); $('#galleryGrid').replaceChildren(fragment);
}
$('#openGallery').addEventListener('click', () => { renderGallery(); openDialog('#galleryDialog'); });
function showPhoto(id) { captionEditorId=null; activeIndex = Math.max(0, allPhotos.findIndex(photo => photo.id === id)); renderViewer(); openDialog('#photoDialog'); }
function renderViewer() {
  const photo=allPhotos[activeIndex];if(!photo){$('#photoDialog').close();return;}
  $('#viewerImage').src=photo.src;$('#viewerImage').alt=photo.caption;
  $('#viewerName').textContent=photo.name;$('#viewerCaption').textContent=photo.caption;
  $('#viewerIndex').textContent=`${activeIndex+1} / ${allPhotos.length}`;
  const manageable=!photo.sample&&myIds.includes(photo.id);
  $('#deletePhoto').hidden=!manageable;$('#replacePhoto').hidden=!manageable;
  for(const field of ['name','caption']){
    const editing=manageable&&captionEditorId===photo.id&&metadataField===field;
    const prefix=field==='name'?'name':'caption',copy=field==='name'?'viewerName':'viewerCaption';
    $('#'+prefix+'Editor').hidden=!editing;$('#'+copy).hidden=editing;
    $('#'+prefix+'Editable').dataset.editable=String(manageable&&!editing&&!photoActionBusy);
  }
  for(const id of ['deletePhoto','replacePhoto','viewerNameInput','viewerCaptionInput','previousPhoto','nextPhoto'])$('#'+id).disabled=photoActionBusy;
}
function movePhoto(direction) { if(photoActionBusy)return; captionEditorId=null; activeIndex = (activeIndex+direction+allPhotos.length)%allPhotos.length; renderViewer(); }
$('#previousPhoto').addEventListener('click', () => movePhoto(-1)); $('#nextPhoto').addEventListener('click', () => movePhoto(1));
document.addEventListener('keydown', event => { if (event.target.closest('input,textarea')) return; if ($('#photoDialog').open) { if (event.key === 'ArrowRight') movePhoto(1); if (event.key === 'ArrowLeft') movePhoto(-1); } });
function beginTextEdit(field){
  const photo=allPhotos[activeIndex];if(photoActionBusy||captionEditorId||!photo||photo.sample||!myIds.includes(photo.id))return;
  captionEditorId=photo.id;metadataField=field;
  const input=field==='name'?$('#viewerNameInput'):$('#viewerCaptionInput');
  input.value=photo[field];$('#metadataEditStatus').textContent='';renderViewer();input.focus();input.select();
}
function cancelTextEdit(){if(photoActionBusy)return;captionEditorId=null;metadataField=null;$('#metadataEditStatus').textContent='';renderViewer();}
async function saveTextEdit(){
  const id=captionEditorId,field=metadataField,original=realPhotos.find(photo=>photo.id===id);
  if(photoActionBusy||!original||!field||!myIds.includes(id))return;
  if(!localReady||clearingLocal||uploading){$('#metadataEditStatus').textContent='请等待当前操作完成';return;}
  const input=field==='name'?$('#viewerNameInput'):$('#viewerCaptionInput'),value=input.value.trim(),limit=field==='name'?24:80;
  if(!value||value.length>limit){$('#metadataEditStatus').textContent=`请输入 1–${limit} 个字的${field==='name'?'昵称':'一句话'}`;return;}
  if(value===original[field]){cancelTextEdit();return;}
  photoActionBusy=true;renderViewer();$('#metadataEditStatus').textContent='正在保存…';
  try{
    let updated;
    if(demoMode){updated={...original,[field]:value};await PhotoWallCache.savePhoto(updated);}
    else{const response=await fetch(`/api/photos/${encodeURIComponent(id)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-Owner-Token':owner},body:JSON.stringify({[field]:value})});const result=await response.json();if(!response.ok)throw new Error(result.error||'保存失败，请稍后重试');updated=result.photo;}
    realPhotos=realPhotos.map(photo=>photo.id===id?updated:photo);updatePhotos();activeIndex=Math.max(0,allPhotos.findIndex(photo=>photo.id===id));captionEditorId=null;metadataField=null;$('#metadataEditStatus').textContent='';toast(field==='name'?'昵称已更新':'这一刻的一句话已更新');
  }catch(error){$('#metadataEditStatus').textContent=demoMode?cacheError(error):error.message||'保存失败，请稍后重试';}
  finally{photoActionBusy=false;renderViewer();}
}
for(const [field,display,input,form] of [['name','viewerName','viewerNameInput','nameEditor'],['caption','viewerCaption','viewerCaptionInput','captionEditor']]){
  $('#'+display).addEventListener('dblclick',()=>beginTextEdit(field));
  $('#'+input).addEventListener('blur',()=>{if(metadataField===field)saveTextEdit();});
  $('#'+input).addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229)return;
    if(event.key==='Enter'){event.preventDefault();saveTextEdit();}
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelTextEdit();}
  });
  $('#'+form).addEventListener('submit',event=>{event.preventDefault();saveTextEdit();});
}
$('#deletePhoto').addEventListener('click', async () => {
  const photo = allPhotos[activeIndex]; if (photoActionBusy || !photo || photo.sample || !myIds.includes(photo.id) || !confirm('要从照片墙中删除这张照片吗？')) return;
  if (demoMode) {
    if (!localReady || clearingLocal) return;
    try { await PhotoWallCache.removePhoto(photo.id); myIds = myIds.filter(id => id !== photo.id); realPhotos = realPhotos.filter(p => p.id !== photo.id); updatePhotos(); activeIndex = Math.min(activeIndex, allPhotos.length - 1); renderViewer(); toast('照片已从本机移除'); }
    catch (error) { toast(cacheError(error)); }
    return;
  }
  try { const response = await fetch(`/api/photos/${encodeURIComponent(photo.id)}`, { method: 'DELETE', headers: { 'X-Owner-Token': owner } }); const result = await response.json(); if (!response.ok) throw new Error(result.error); myIds = myIds.filter(id => id !== photo.id); writeLocal('memory-photo-ids', myIds); realPhotos = realPhotos.filter(p => p.id !== photo.id); updatePhotos(); activeIndex = Math.min(activeIndex, allPhotos.length-1); renderViewer(); toast('照片已删除'); } catch (error) { toast(error.message || '删除失败，请稍后重试'); }
});
$('#replacePhoto').addEventListener('click',()=>{
  const photo=allPhotos[activeIndex];
  if(photoActionBusy||!photo||photo.sample||!myIds.includes(photo.id))return;
  replacementId=photo.id;$('#replacementInput').click();
});
$('#replacementInput').addEventListener('change',async event=>{
  const file=event.target.files[0],id=replacementId;event.target.value='';replacementId=null;
  if(!file||photoActionBusy)return;
  const original=realPhotos.find(photo=>photo.id===id);
  if(!original||!myIds.includes(id))return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024){toast('请选择 20 MB 内的 JPG、PNG 或 WebP 照片');return;}
  if(!localReady||clearingLocal||uploading){toast('请等待当前操作完成');return;}
  photoActionBusy=true;renderViewer();$('#photoActionStatus').textContent='正在上传替换，请稍候…';
  try{
    const image=await optimizePhoto(file);let updated;
    if(demoMode){updated={...original,src:image};await PhotoWallCache.savePhoto(updated);}
    else{
      const response=await fetch(`/api/photos/${encodeURIComponent(id)}`,{method:'PUT',headers:{'Content-Type':'application/json','X-Owner-Token':owner},body:JSON.stringify({image})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'替换失败，请稍后重试');updated=result.photo;
    }
    realPhotos=realPhotos.map(photo=>photo.id===id?updated:photo);updatePhotos();
    activeIndex=Math.max(0,allPhotos.findIndex(photo=>photo.id===id));toast('照片已替换');
  }catch(error){toast(demoMode?cacheError(error):error.message||'替换失败，请稍后重试');}
  finally{photoActionBusy=false;$('#photoActionStatus').textContent='';renderViewer();}
});
$('#openUpload').addEventListener('click', () => { openDialog('#uploadDialog'); if (!serverAvailable) $('#uploadStatus').textContent = '照片服务暂时无法连接，请确认网站服务已启动。'; });
const previewURLs = new Set();
function renderPreviews() {
  previewURLs.forEach(url => URL.revokeObjectURL(url)); previewURLs.clear();
  const fragment = document.createDocumentFragment();
  // Keep large selections lightweight: only decode a small preview window.
  files.slice(0,24).forEach((file, index) => { const wrap = document.createElement('div'); wrap.className = 'preview-wrap'; const img = document.createElement('img'); const url = URL.createObjectURL(file); previewURLs.add(url); img.src = url; img.alt = file.name; img.onload = img.onerror = () => { URL.revokeObjectURL(url); previewURLs.delete(url); }; const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `移除${file.name}`); remove.disabled = uploading; remove.addEventListener('click', () => { files.splice(index, 1); renderPreviews(); }); wrap.append(img, remove); fragment.append(wrap); });
  if(files.length>24){const note=document.createElement('p');note.className='form-note';note.textContent=`共选择 ${files.length} 张，预览前 24 张；全部照片都会依次上传。`;fragment.append(note);}
  $('#uploadPreviews').replaceChildren(fragment); $('#submitUpload').disabled = !files.length || uploading; $('#submitUpload span').textContent = uploading ? '正在珍藏你的回忆…' : files.length ? `把 ${files.length} 张回忆拼进来` : '把回忆拼进来';
}
function addFiles(selected) {
  if (uploading) return; let invalid = 0;
  const known=new Set(files.map(file=>JSON.stringify([file.name,file.size,file.lastModified])));
  for (const file of selected) { if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 20*1024*1024) { invalid++; continue; } const key=JSON.stringify([file.name,file.size,file.lastModified]); if(!known.has(key)){files.push(file);known.add(key);} }
  $('#uploadProgress').hidden=true;
  $('#uploadStatus').textContent = `${files.length ? `已选择 ${files.length} 张，点击下方按钮即可全部上传。` : ''}${invalid ? ` ${invalid} 个文件未加入：请选择 20 MB 内的 JPG、PNG 或 WebP 照片。` : ''}`; renderPreviews();
}
$('#photoInput').addEventListener('change', event => { addFiles([...event.target.files]); event.target.value = ''; });
$('#dropZone').addEventListener('keydown', event => { if (['Enter',' '].includes(event.key)) { event.preventDefault(); $('#photoInput').click(); } });
for (const event of ['dragenter','dragover']) $('#dropZone').addEventListener(event, e => { e.preventDefault(); $('#dropZone').classList.add('dragging'); });
for (const event of ['dragleave','drop']) $('#dropZone').addEventListener(event, e => { e.preventDefault(); $('#dropZone').classList.remove('dragging'); });
$('#dropZone').addEventListener('drop', event => addFiles([...event.dataTransfer.files]));
function optimizePhoto(file) {
  return new Promise((resolve, reject) => { const url = URL.createObjectURL(file), image = new Image(); image.onload = () => {
    try { const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight)); const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.naturalWidth*scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight*scale)); const context = canvas.getContext('2d'); context.fillStyle = '#f5f1e7'; context.fillRect(0,0,canvas.width,canvas.height); context.drawImage(image,0,0,canvas.width,canvas.height); resolve(canvas.toDataURL('image/jpeg', .86)); } catch { reject(new Error('这张照片暂时无法处理，请换一张试试')); } finally { URL.revokeObjectURL(url); }
  }; image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('无法读取照片，请尝试 JPG 或 PNG 格式')); }; image.src = url; });
}
$('#uploadForm').addEventListener('submit', async event => {
  event.preventDefault(); if (!files.length || uploading || !localReady || clearingLocal) return; uploading = true; $('#photoInput').disabled = true; renderPreviews(); let completed = 0; const total = files.length;
  const uploadProgress=$('#uploadProgress');uploadProgress.max=total;uploadProgress.value=0;uploadProgress.hidden=false;
  const markCompleted=()=>{files.shift();completed++;uploadProgress.value=completed;$('#uploadStatus').textContent=`已保存 ${completed} / ${total} 张（${Math.round(completed/total*100)}%），剩余 ${files.length} 张。上传期间请保持页面打开。`;};
  writeLocal('memory-author', $('#authorInput').value.trim());
  try {
    while (files.length) {
      $('#uploadStatus').textContent = `正在处理第 ${completed+1} / ${total} 张：${files[0].name}。已保存 ${completed} 张，上传期间请保持页面打开。`;
      const image = await optimizePhoto(files[0]);
      if (demoMode) {
        const photo = { id: `demo-${crypto.randomUUID()}`, src: image, name: $('#authorInput').value.trim() || '一位老朋友', caption: $('#captionInput').value.trim() || '把这一刻，留在 2026', createdAt: Date.now() };
        try { await PhotoWallCache.savePhoto(photo); } catch (error) { throw new Error(cacheError(error)); }
        myIds.push(photo.id); realPhotos.unshift(photo); markCompleted(); continue;
      }
      const response = await fetch('/api/photos', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ image, owner, name: $('#authorInput').value, caption: $('#captionInput').value }) });
      let result; try { result = await response.json(); } catch { throw new Error('无法连接照片服务，请确认已用 npm start 启动网站'); }
      if (!response.ok) throw new Error(result.error || '上传失败，请稍后再试');
      myIds.push(result.photo.id); writeLocal('memory-photo-ids', myIds); realPhotos.unshift(result.photo); markCompleted();
    }
    updatePhotos(); $('#uploadDialog').close(); $('#uploadStatus').textContent = ''; $('#captionInput').value = ''; toast(demoMode ? `${completed} 张照片已保存到本机，刷新后仍可查看` : `${completed} 张照片已加入，属于你的回忆开始放映 ♥`); setTimeout(() => { const tile = [...document.querySelectorAll('.photo-tile')].find(node => node.dataset.id === realPhotos[0]?.id); if (tile) { tile.classList.add('spotlight'); setTimeout(() => tile.classList.remove('spotlight'), 4000); } }, 500);
  } catch (error) { $('#uploadStatus').textContent = `${completed ? `已保存 ${completed} 张。` : ''}${error.message || '网络连接失败，请稍后重试。'} 剩余照片可以继续提交。`; if (completed) updatePhotos(); }
  finally { uploading = false; $('#photoInput').disabled = false; renderPreviews(); }
});
const audio = $('#backgroundMusic');
{
  const launch = document.createElement('button'); launch.type = 'button'; launch.id = 'openCinema'; launch.className = 'cinema-launch';
  launch.innerHTML = '<span><span class="play-mark">▶</span> 光影展示</span><small>PLAY THE MEMORIES</small>';
  launch.addEventListener('click', () => MemoryCinema.open(realPhotos.length ? realPhotos : samples, audio));
  $('.join-actions').prepend(launch);
  const shuttle = document.createElement('button'); shuttle.type = 'button'; shuttle.id = 'openShuttle'; shuttle.className = 'cinema-launch shuttle-launch';
  shuttle.innerHTML = '<span><span class="play-mark">↗</span> 穿梭放映</span><small>MEMORY IN MOTION</small>';
  shuttle.addEventListener('click', () => { if (window.MemoryShuttle) MemoryShuttle.open(realPhotos.length ? realPhotos : samples, audio); else toast('三维放映正在准备，请稍后再试'); });
  launch.after(shuttle);
}
let sharedMusic = null, musicUploading = false, resumeLocalMusic = false;
let musicEnabled = false, musicPlayRequest = 0;
function setMusicEnabled(enabled) {
  musicEnabled = enabled;
}
audio.addEventListener('play', () => { $('#musicButton').classList.add('playing'); $('.music-state').textContent = '播放中'; $('#musicButton').setAttribute('aria-label', '暂停背景音乐'); });
audio.addEventListener('pause', () => { resumeLocalMusic = false; $('#musicButton').classList.remove('playing'); $('.music-state').textContent = '已暂停'; $('#musicButton').setAttribute('aria-label', '播放背景音乐'); });
function applySharedMusic(data) {
  const configured = window.PHOTO_WALL_CONFIG?.externalMusic;
  const configuredSrc = String(configured?.src || '');
  const external = configured && (configuredSrc.startsWith('./audio/') || configuredSrc.startsWith('/audio/') || configuredSrc.startsWith('https://')) ? { ...configured, external: configuredSrc.startsWith('https://') } : null;
  const next = data.music || external;
  if (next?.src !== sharedMusic?.src) {
    musicPlayRequest++; resumeLocalMusic = false;
    if (next) { audio.src = next.src; audio.load(); if (musicEnabled) playMusic(true); }
    else { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  }
  sharedMusic = next;
  $('#musicTitle').textContent = next?.title || '圣诞快乐 · Jingle Bells (Calm)';
  $('#musicTitle').title = next?.title || '等待上传网站背景音乐';
  $('#sharedMusicInfo').textContent = demoMode ? (next ? `本机音乐：${next.title} · 已保存在当前浏览器` : '选择自己的音乐，保存在本机，下次打开继续听。') : next ? `网站音乐：${next.title} · 已保存，所有访客可播放` : '网站还没有背景音乐，上传后即可在其他设备播放。';
  $('#musicAdminField').hidden = !data.requiresAdminToken;
  if (next?.external) $('#sharedMusicInfo').textContent = '外部音乐：' + next.title + ' · 由你的浏览器直接加载，网站未保存音频文件；音源失效时可上传自己的音乐。';
  $('#musicInput').disabled = musicUploading || (!data.canManage && !data.requiresAdminToken);
  if (!data.canManage && !data.requiresAdminToken) $('#musicUploadStatus').textContent = '音乐已设置。请在首次上传音乐的浏览器中更换。';
}
async function syncMusic() {
  if (demoMode) return;
  if (musicUploading) return;
  try { const response = await fetch('/api/music', { cache:'no-store', headers:{'X-Owner-Token':owner} }); if (!response.ok) throw new Error(); applySharedMusic(await response.json()); }
  catch { $('#sharedMusicInfo').textContent = '暂时无法连接音乐服务，请稍后重试。'; }
}
audio.addEventListener('error', () => { if (sharedMusic?.external) { $('.music-state').textContent = '音源不可用'; $('#sharedMusicInfo').textContent = '外部音源暂时不可播放，可能已过期、限制外站播放或浏览器不支持 FLAC。可在这里上传自己的音乐。'; } });
async function playMusic(automatic = false) {
  if (automatic && !musicEnabled) return;
  const request = ++musicPlayRequest;
  resumeLocalMusic = false;
  try { await audio.play(); }
  catch (error) {
    if (request !== musicPlayRequest || !musicEnabled) return;
    if (error.name === 'NotAllowedError') {
      resumeLocalMusic = true; $('.music-state').textContent = '点击页面播放';
      $('#musicButton').setAttribute('aria-label', '播放背景音乐');
    } else if (error.name !== 'AbortError') {
      if (!automatic) toast('当前音频暂时无法播放，可在设置中更换音乐');
    }
  }
}
$('#musicButton').addEventListener('click', () => {
  resumeLocalMusic = false;
  if (audio.getAttribute('src')) {
    if (audio.paused) { setMusicEnabled(true); playMusic(); }
    else { musicPlayRequest++; setMusicEnabled(false); audio.pause(); }
  }
  else { openDialog('#musicDialog'); syncMusic(); }
});
function resumeMusicOnInteraction(event) {
  if (event.type === 'keydown' && (event.repeat || event.metaKey || event.ctrlKey || event.altKey || !['Enter', ' ', 'Spacebar'].includes(event.key))) return;
  if (resumeLocalMusic && musicEnabled && !event.target.closest('#musicButton, #musicSettingsButton, #clearLocalData, #openShuttle, #openCinema, dialog')) playMusic(true);
}
document.addEventListener('click', resumeMusicOnInteraction);
document.addEventListener('keydown', resumeMusicOnInteraction);
$('#musicSettingsButton').addEventListener('click', () => { openDialog('#musicDialog'); syncMusic(); });
$('#musicInput').addEventListener('change', async event => {
  const file=event.target.files[0]; if(!file || musicUploading || !localReady || clearingLocal)return;
  if(file.size>100*1024*1024 || !/\.(mp3|m4a|wav|flac)$/i.test(file.name)){ $('#musicUploadStatus').textContent='请选择 100 MB 内的 MP3、M4A、WAV 或 FLAC 文件，推荐 MP3。'; event.target.value=''; return; }
  setMusicEnabled(true);
  if (demoMode) {
    musicUploading = true; $('#musicInput').disabled = true; $('#musicUploadStatus').textContent = '正在保存到本机…';
    try {
      const title = file.name.replace(/\.[^.]+$/, '');
      await PhotoWallCache.saveMusic(file, title);
      const previous = sharedMusic?.src;
      musicUploading = false; applySharedMusic({ music: { src: URL.createObjectURL(file), title }, canManage: true });
      if (previous?.startsWith('blob:')) URL.revokeObjectURL(previous);
      $('#musicUploadStatus').textContent = '音乐已保存到当前浏览器，刷新后仍可播放，不会上传到服务器。'; await playMusic();
    } catch (error) { $('#musicUploadStatus').textContent = cacheError(error); }
    finally { musicUploading = false; $('#musicInput').disabled = false; event.target.value = ''; }
    return;
  }
  const token=$('#musicAdminField').hidden?owner:$('#musicAdminInput').value;
  if(!$('#musicAdminField').hidden && !token){ $('#musicUploadStatus').textContent='请先输入音乐管理口令。'; event.target.value=''; return; }
  musicUploading=true;$('#musicInput').disabled=true;$('#musicUploadStatus').textContent='正在上传网站背景音乐… 0%';
  try {
    const result=await new Promise((resolve,reject)=>{
      const request=new XMLHttpRequest(); request.open('POST','/api/music'); request.responseType='json';request.timeout=180000;
      request.setRequestHeader('Content-Type','application/octet-stream');request.setRequestHeader('X-Owner-Token',token);request.setRequestHeader('X-Music-Title',encodeURIComponent(file.name.replace(/\.[^.]+$/, '')));
      request.upload.onprogress=progress=>{if(progress.lengthComputable)$('#musicUploadStatus').textContent=`正在上传网站背景音乐… ${Math.round(progress.loaded/progress.total*100)}%`;};
      request.onload=()=>request.status>=200&&request.status<300?resolve(request.response):reject(new Error(request.response?.error||'上传失败，请检查网络和服务器的上传大小设置'));
      request.onerror=()=>reject(new Error('网络连接失败，请稍后重试'));request.ontimeout=()=>reject(new Error('上传超时，请检查网络后重试'));request.send(file);
    });
    musicUploading=false;applySharedMusic(result);$('#musicUploadStatus').textContent='音乐已保存到网站！其他设备打开同一个网址，点击音乐按钮即可播放。';$('#musicAdminInput').value='';await playMusic();toast('背景音乐已上传，电脑和手机都可以播放');
  } catch(error){ $('#musicUploadStatus').textContent=error.message; }
  finally {musicUploading=false;event.target.value='';await syncMusic();}
});
if (demoMode) {
  document.body.classList.add('demo-mode');
  $('.top-center').textContent = 'V2 · 我的时光放映室';
  const notice = document.createElement('p'); notice.className = 'demo-notice';
  const copy = document.createElement('span'); copy.textContent = '照片与音乐只保存在当前浏览器，刷新后仍在，不会上传服务器。清除浏览器数据或更换设备后需重新添加。';
  const clear = document.createElement('button'); clear.type = 'button'; clear.id = 'clearLocalData'; clear.className = 'text-button'; clear.textContent = '清空本机素材'; clear.disabled = true;
  clear.addEventListener('click', async () => {
    if (!localReady || uploading || photoActionBusy || musicUploading || clearingLocal) { toast('请等待当前操作完成'); return; }
    if (!confirm('清空当前浏览器保存的照片和音乐？此操作无法撤销，示例照片会保留。')) return;
    clearingLocal = true; clear.disabled = true;
    try {
      await PhotoWallCache.clear();
      const previous = sharedMusic?.src; resumeLocalMusic = false;
      applySharedMusic({ music: null, canManage: true });
      if (previous?.startsWith('blob:')) URL.revokeObjectURL(previous);
      realPhotos = []; myIds = []; updatePhotos();
      $('#photoDialog').close(); $('#musicUploadStatus').textContent = '';
      toast('本机照片和音乐已清空');
    } catch (error) { toast(cacheError(error)); }
    finally { clearingLocal = false; clear.disabled = false; }
  });
  notice.append(copy, clear);
  $('.join-section').before(notice);
  $('#uploadForm .form-note').textContent = '照片仅保存在当前浏览器，刷新后仍可查看，不会上传，其他访客不可见。';
  $('.music-description').textContent = '选择你喜欢的声音，配合照片墙一起欣赏。音乐仅保存在当前浏览器，刷新后仍在，不会上传到服务器。';
  $('.music-file-label span').textContent = '选择我的音乐';
  $('#musicDialog .form-note').textContent = 'MP3 / M4A / WAV / FLAC · 最大 100 MB。默认静音，点击音乐按钮开始播放；FLAC 播放取决于浏览器支持。';
  applySharedMusic({ music: null, canManage: true });
  $('#photoInput').disabled = true; $('#musicInput').disabled = true;
  PhotoWallCache.load().then(async saved => {
    realPhotos = saved.photos; myIds = realPhotos.map(photo => photo.id);
    if (saved.music?.blob) {
      applySharedMusic({ music: { src: URL.createObjectURL(saved.music.blob), title: saved.music.title }, canManage: true });
    }
  }).catch(error => { $('#uploadStatus').textContent = cacheError(error); $('#musicUploadStatus').textContent = cacheError(error); })
    .finally(() => { updatePhotos(); localReady = true; $('#photoInput').disabled = false; $('#musicInput').disabled = false; clear.disabled = false; });
}
syncMusic();
applyMotion(); syncPhotos(); scheduleSpotlight();
setInterval(() => { if (!document.hidden && !uploading) { syncPhotos(); syncMusic(); } }, 12000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !uploading) { syncPhotos(); syncMusic(); } });
