import * as THREE from './vendor/three.module.js';
let DURATION = 24;
const LOOP_BLEND = .7;
const INTRO_HOLD=1.8,OPENING_TRANSITION=.75,HEART_TRANSITION=.85,FIRST_ARRIVAL=INTRO_HOLD+OPENING_TRANSITION,PHOTO_HOLD=2.5;
let keys=[],cameraCurves=[],chapters=[],chapterStops=[],photoStops=[],photoSource=[];
let endHeartZ=-74,outroStart=16.7,outroEnd=18.8;
const focusCache=new Map();
let focusIndex=-1;
let playbackReady=false,preparationTask=null,pendingReleases=[];
let preparationScene,preparationCamera,preparationTarget;
const STATION_SECONDS=5.6,STATION_SPACING=28;
const photoStyles=[
  {name:'留白相纸',edge:0xf5f5f2,mat:0xffffff,border:.18,bottom:.4,tilt:-.035,yaw:.07},
  {name:'白色细框',edge:0xf5f5f2,mat:0xffffff,border:.11,bottom:.11,tilt:.025,yaw:-.09},
  {name:'白色叠层展框',edge:0xf5f5f2,mat:0xffffff,border:.14,bottom:.14,tilt:-.018,yaw:.06},
  {name:'白色悬浮双框',edge:0xf5f5f2,mat:0xffffff,border:.12,bottom:.12,tilt:.04,yaw:-.065}
];
function tunnelCenter(z){return [Math.sin(-z/55)*3.8,Math.sin(-z/73)*1.1,z];}
function photoLocation(index){return tunnelCenter(-index*STATION_SPACING);}
function makeTimeline(source){
  photoSource=[...source];keys=[[0,[0,0,31],[0,0,4],0,52],[1.8,[0,0,31],[0,0,4],0,52]];
  chapters=[[0,'OUR HEART','这一年的我们，拼成一颗心。']];chapterStops=[1];photoStops=[];
  source.forEach((photo,index)=>{
    const [x,y,z]=photoLocation(index),arrive=FIRST_ARRIVAL+index*STATION_SECONDS,hold=arrive+PHOTO_HOLD,side=index%2?1:-1;
    const style=photoStyles[index%photoStyles.length],interior=index>0&&index<source.length-1;
    const offset=interior?side*.45:0;
    if(index>0){const approach=tunnelCenter(z+16);keys.push([arrive-1.05,[approach[0]+side*.9,approach[1]+.3,z+16],[x,y,z],side*.012,57]);}
    keys.push([arrive,[x+offset,y,z+9.4],[x,y,z],interior?style.tilt*.25:0,49]);
    keys.push([hold,[x+offset+side*.18,y+.06,z+8.95],[x,y,z],interior?style.tilt*.4:0,49]);
    if(index<source.length-1){
      const next=photoLocation(index+1);
      // Fly around the stationary card, then look forward to the next memory.
      keys.push([hold+1.05,[x+side*5.8,y+.4,z+1.8],[next[0],next[1],next[2]],side*-.025,59]);
      const beyond=tunnelCenter(z-8);
      keys.push([hold+1.65,[beyond[0]+side*1.8,beyond[1]+.2,z-8],[next[0],next[1],next[2]],side*-.012,58]);
    }
    photoStops.push(arrive+.45);chapterStops.push(arrive+.45);
    chapters.push([index===0?INTRO_HOLD+.1:arrive-1.8,'MOMENT '+String(index+1).padStart(2,'0'),photo.caption||'每一张照片，都值得靠近。']);
  });
  const last=source.length-1,[,,z]=photoLocation(last),hold=FIRST_ARRIVAL+PHOTO_HOLD+last*STATION_SECONDS;
  endHeartZ=z-6;outroStart=hold;outroEnd=hold+HEART_TRANSITION;
  keys.push([outroEnd,[0,0,endHeartZ+27],[0,0,endHeartZ],0,52]);
  DURATION=outroEnd+2.8;keys.push([DURATION,[0,0,endHeartZ+27],[0,0,endHeartZ],0,52]);
  chapters.push([hold,'BACK TO OUR HEART','所有瞬间，汇成我们的 2026。']);chapterStops.push(outroEnd+.4);
  prepareCameraCurves();
}
const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const button=(text,label,action)=>{const b=el('button','shuttle-control',text);b.type='button';b.setAttribute('aria-label',label);b.title=label;b.addEventListener('click',action);return b;};
let dialog,view,loader,kicker,caption,counter,progress,pauseButton,soundButton,status,exitButton;
let cleanMode=false,nativeRecordingFullscreen=false;
let renderer,world,detailScene,camera,target,backgroundTarget,backgroundScene,backgroundMaterial,loopTarget,postScene,postCamera,postMaterial,observer;
let raf,time=0,last=0,paused=false,active=false,session=0,chapterIndex=-1,lap=0;
let audio,startedAudio=false,returnFocus,assets=[],materials=[],geometries=[],textures=[];
let introHeart,outroHeart,photoLayers=[],photoPlacements=[],photoAtlas,loopFrameDirty=true;
let galleryBatch,gallerySection=Infinity;
let pixelScale=1,frameAverage=16.7,qualityFrames=0,lastQualityChange=0;
let renderSize=null;
let cosmicBackdrop;
let heartScene,heartCamera,transitionCard,heartSlots=[],boundaryPhotos=[],boundaryMaps=[];
let tunnelGlow,tunnelDust,tunnelSection=Infinity;
const look=new THREE.Vector3(),wipePoint=new THREE.Vector3(),framePoint=new THREE.Vector3();
function makeCosmicSky(){
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1536;
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  let seed=74026;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  ctx.fillStyle='#030714';ctx.fillRect(0,0,w,h);
  function glow(x,y,r,color,alpha){
    const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba('+color+','+alpha+')');g.addColorStop(.4,'rgba('+color+','+alpha*.45+')');g.addColorStop(1,'rgba('+color+',0)');ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  // Broad luminous dust band, with cool nebulae and a broken dark dust lane.
  ctx.globalCompositeOperation='screen';
  for(let i=0;i<220;i++){
    const t=rand(),x=t*w,y=h*(.85-.7*t)+(rand()-.5)*h*.18;
    glow(x,y,70+rand()*170,i%3===0?'165,102,210':i%3===1?'72,135,205':'135,174,216',.06+rand()*.12);
  }
  ctx.globalCompositeOperation='source-over';
  for(let i=0;i<65;i++){
    const t=rand();glow(t*w,h*(.87-.7*t)+(rand()-.5)*45,30+rand()*85,'2,5,17',.22+rand()*.2);
  }
  ctx.globalCompositeOperation='screen';
  // A recognizable tilted spiral galaxy, separate from the Milky Way band.
  const gx=w*.81,gy=h*.17;
  ctx.save();ctx.translate(gx,gy);ctx.rotate(-.38);ctx.scale(1,.48);
  glow(0,0,w*.22,'84,124,222',.35);
  for(let i=0;i<11000;i++){
    const radius=Math.pow(rand(),.7)*w*.23,arm=i%3;
    const angle=arm*Math.PI*2/3+radius/(w*.23)*5.6+(rand()-.5)*.65;
    const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius;
    const brightness=(1-radius/(w*.28))*(.38+rand()*.6);
    ctx.fillStyle=i%5===0?'rgba(255,211,162,'+brightness+')':'rgba(156,191,255,'+brightness+')';
    const size=.5+rand()*1.8;ctx.fillRect(x,y,size,size);
  }
  glow(0,0,w*.075,'255,225,178',.9);glow(0,0,w*.022,'255,245,218',1);ctx.restore();
  // Crisp stars and a few diffraction spikes make the subject legible at a glance.
  for(let i=0;i<2600;i++){
    const x=rand()*w,y=rand()*h,r=.4+Math.pow(rand(),5)*1.8;
    ctx.fillStyle='rgba(218,232,255,'+(.2+rand()*.65)+')';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    if(i%170===0){glow(x,y,18,'153,195,255',.5);ctx.fillStyle='#dceaff';ctx.fillRect(x-9,y-.45,18,.9);ctx.fillRect(x-.45,y-9,.9,18);}
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter;textures.push(texture);renderer.initTexture(texture);
  const m=material({map:texture,depthTest:false,depthWrite:false,fog:false});
  cosmicBackdrop=new THREE.Mesh(geometry(2,2),m);cosmicBackdrop.position.z=-90;cosmicBackdrop.renderOrder=-100;
  camera.add(cosmicBackdrop);world.add(camera);
}
function softMaterial(color,opacity,shadow=false){
  const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:shadow?THREE.NormalBlending:THREE.AdditiveBlending,
    uniforms:{tint:{value:new THREE.Color(color)},opacity:{value:opacity}},
    vertexShader:'varying vec2 uv0;void main(){uv0=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform vec3 tint;uniform float opacity;varying vec2 uv0;void main(){vec2 p=abs(uv0-.5)*2.;float a=pow(max(0.,1.-p.x*p.x),2.)*pow(max(0.,1.-p.y*p.y),2.);gl_FragColor=vec4(tint,a*opacity);}'
  });return m;
}
const RIVER_CELLS=38,RIVER_CLOUDS=30,RIVER_DUST=34;
function riverParticles(section,dust=false){
  const points=[],perCell=dust?RIVER_DUST:RIVER_CLOUDS;
  for(let row=0;row<RIVER_CELLS;row++){
    const cell=section+4-row;
    let seed=(Math.imul(cell,2654435761)+(dust?531:2027))>>>0;
    const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    for(let i=0;i<perCell;i++){
      const z=cell*5-rand()*5,a=-z*.108+.6+(rand()+rand()-1)*.28;
      const spread=(rand()+rand()+rand()-1.5)*(dust?1.6:2.5),c=tunnelCenter(z);
      const color=new THREE.Color().setHSL(((z*.014+rand()*.17)%1+1)%1,.7,.61);
      points.push({position:[c[0]+Math.cos(a)*(10.5+spread),c[1]+Math.sin(a)*(7.5+spread*.8),z],color:color.toArray(),size:dust?.025+Math.pow(rand(),3)*.11:1.4+rand()*3.2,seed:rand()});
    }
  }
  return points;
}
function makeTimeTunnel(){
  const create=dust=>{
    const count=RIVER_CELLS*(dust?RIVER_DUST:RIVER_CLOUDS),g=new THREE.BufferGeometry();
    for(const [name,width] of [['position',3],['color',3],['size',1],['seed',1]])g.setAttribute(name,new THREE.BufferAttribute(new Float32Array(count*width),width).setUsage(THREE.DynamicDrawUsage));
    geometries.push(g);
    const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      uniforms:{opacity:{value:0},clock:{value:0},viewportHeight:{value:720},dust:{value:dust?1:0}},
      vertexShader:'attribute vec3 color;attribute float size;attribute float seed;uniform float clock;uniform float viewportHeight;uniform float dust;varying vec3 tint;varying float depth0;varying float seed0;void main(){vec3 p=position;float phase=clock*.22+seed*6.283;p.x+=sin(phase+position.z*.09)*(.25+dust*.1);p.y+=cos(phase*.8+position.z*.06)*.3;vec4 mv=modelViewMatrix*vec4(p,1.);depth0=-mv.z;seed0=seed;tint=color;gl_Position=projectionMatrix*mv;gl_PointSize=clamp(size*viewportHeight*projectionMatrix[1][1]/max(1.,-mv.z),1.,dust>.5?12.:260.);}',
      fragmentShader:'uniform float opacity;uniform float clock;uniform float dust;varying vec3 tint;varying float depth0;varying float seed0;float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}void main(){vec2 p=gl_PointCoord*2.-1.;float r=length(p);float edge=1.-smoothstep(.05,1.,r);vec2 flow=p*3.+vec2(clock*.08,-clock*.12)+seed0*19.;float clouds=noise(flow)*.6+noise(flow*2.1)*.28+noise(flow*4.3)*.12;float alpha=mix(edge*edge*(.25+clouds*.9),exp(-r*r*7.)*edge,dust);float depth=smoothstep(.2,5.,depth0)*(1.-smoothstep(85.,180.,depth0));gl_FragColor=vec4(tint,alpha*opacity*depth);}'
    });materials.push(m);
    const cloud=new THREE.Points(g,m);cloud.frustumCulled=false;world.add(cloud);return cloud;
  };
  tunnelGlow=create(false);tunnelDust=create(true);tunnelSection=Infinity;
}
function updateTimeTunnel(t,overview){
  if(!tunnelGlow)return;
  const strength=1-overview,phase=(t-FIRST_ARRIVAL)/STATION_SECONDS,local=phase-Math.floor(phase);
  const speed=THREE.MathUtils.smoothstep(local,.44,.65)*(1-THREE.MathUtils.smoothstep(local,.85,1));
  for(const cloud of [tunnelGlow,tunnelDust]){
    cloud.visible=strength>.001;cloud.material.uniforms.clock.value=t;
    cloud.material.uniforms.viewportHeight.value=renderSize?.backgroundHeight||720;
    cloud.material.uniforms.opacity.value=(cloud===tunnelGlow?.095+speed*.025:.48+speed*.1)*strength;
  }
  const section=Math.floor(camera.position.z/5);if(section===tunnelSection)return;tunnelSection=section;
  for(const cloud of [tunnelGlow,tunnelDust]){
    const attrs=cloud.geometry.attributes,points=riverParticles(section,cloud===tunnelDust);
    points.forEach((p,i)=>{attrs.position.setXYZ(i,...p.position);attrs.color.setXYZ(i,...p.color);attrs.size.setX(i,p.size);attrs.seed.setX(i,p.seed);});
    Object.values(attrs).forEach(attr=>{attr.needsUpdate=true;});
  }
}
function setCleanMode(enabled){
  cleanMode=enabled;dialog.classList.toggle('shuttle-clean',enabled);
  if(enabled){view.tabIndex=-1;view.focus({preventScroll:true});}
  else exitButton.focus({preventScroll:true});
}
async function toggleRecording(){
  if(cleanMode){
    setCleanMode(false);
    if(document.fullscreenElement===dialog)await document.exitFullscreen().catch(()=>{});
    nativeRecordingFullscreen=false;return;
  }
  setCleanMode(true);
  try{
    if(document.fullscreenElement!==dialog)await dialog.requestFullscreen();
    nativeRecordingFullscreen=cleanMode&&document.fullscreenElement===dialog;
  }catch{/* Keep the clean page usable when native fullscreen is unavailable. */}
}
function createUI(){
  dialog=el('dialog','shuttle');dialog.setAttribute('aria-label','穿梭放映 · 三维运镜相册');
  view=el('div','shuttle-view');loader=el('div','shuttle-loader');
  loader.append(el('span','shuttle-loader-orbit'),el('strong','','正在打开回忆宇宙'),el('small','','PREPARING YOUR MEMORY FLIGHT'));
  const header=el('header','shuttle-header'),brand=el('div','shuttle-brand');
  brand.append(el('span','','M / R'),el('strong','','穿梭放映'),el('small','','MEMORY / IN MOTION'));
  const controls=el('div','shuttle-controls');soundButton=button('♪','播放背景音乐',toggleSound);exitButton=button('×','退出穿梭放映',close);
  controls.append(soundButton,button('⛶','纯净全屏录屏（Esc 或双击画面恢复）',toggleRecording),exitButton);header.append(brand,controls);
  const copy=el('div','shuttle-caption');kicker=el('p','shuttle-kicker');caption=el('h2','');status=el('p','shuttle-status','照片会在三维空间中循环放映');copy.append(kicker,caption,status);
  const footer=el('div','shuttle-footer'),meta=el('div','shuttle-meta');counter=el('span','');meta.append(el('span','shuttle-indicator','LIVE CAMERA'),counter);
  const transport=el('div','shuttle-transport');pauseButton=button('Ⅱ','暂停穿梭放映',togglePause);transport.append(button('←','上一个运镜',()=>jump(-1)),pauseButton,button('→','下一个运镜',()=>jump(1)));
  footer.append(meta,el('span','shuttle-credit','Authored by FK @ 蜡笔小新'),transport);const track=el('div','shuttle-progress');progress=el('div','');track.append(progress);
  dialog.append(view,el('div','shuttle-vignette'),header,copy,footer,track,loader);document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(cleanMode)void toggleRecording();else close();});dialog.addEventListener('scroll',()=>{if(dialog.scrollTop)dialog.scrollTo(0,0);});
  view.addEventListener('dblclick',()=>{if(cleanMode)void toggleRecording();});
  document.addEventListener('fullscreenchange',()=>{if(nativeRecordingFullscreen&&document.fullscreenElement!==dialog){nativeRecordingFullscreen=false;if(cleanMode)setCleanMode(false);}});
  dialog.addEventListener('keydown',e=>{if(e.key.toLowerCase()==='f'){e.preventDefault();void toggleRecording();}});
  dialog.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();jump(1);}if(e.key==='ArrowLeft'){e.preventDefault();jump(-1);}if(e.code==='Space'&&!e.target.closest('button')){e.preventDefault();togglePause();}});
  document.addEventListener('visibilitychange',()=>{last=0;});
}
function makeRenderer(){
  renderSize=null;
  renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
  pixelScale=Math.min(devicePixelRatio,innerWidth<700?1.5:1.75,Math.sqrt(3200000/(innerWidth*innerHeight)));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.localClippingEnabled=true;
  frameAverage=16.7;qualityFrames=0;lastQualityChange=0;loopFrameDirty=true;
  view.replaceChildren(renderer.domElement);renderer.domElement.setAttribute('aria-label','三维照片空间与摄影机动画');
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();paused=true;status.textContent='图形资源已中断，请退出后重新打开';});
  world=new THREE.Scene();world.background=new THREE.Color(0x050a12);world.fog=new THREE.FogExp2(0x050a12,.006);detailScene=new THREE.Scene();camera=new THREE.PerspectiveCamera(55,1,.1,200);
  // Keep subtle dark gradients smooth before the final display conversion.
  const bufferType=renderer.capabilities.isWebGL2&&renderer.extensions.has('EXT_color_buffer_float')?THREE.HalfFloatType:THREE.UnsignedByteType;
  target=new THREE.WebGLRenderTarget(1,1,{type:bufferType});loopTarget=new THREE.WebGLRenderTarget(1,1,{type:bufferType});backgroundTarget=new THREE.WebGLRenderTarget(1,1,{type:bufferType,depthBuffer:false});postScene=new THREE.Scene();postCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  preparationScene=new THREE.Scene();preparationCamera=new THREE.PerspectiveCamera(49,1,.1,30);preparationCamera.position.z=10;
  preparationTarget=new THREE.WebGLRenderTarget(8,8);
  backgroundScene=new THREE.Scene();backgroundMaterial=material({map:backgroundTarget.texture,depthTest:false,depthWrite:false});backgroundScene.add(new THREE.Mesh(geometry(2,2),backgroundMaterial));
  postMaterial=new THREE.ShaderMaterial({uniforms:{image:{value:target.texture},loopImage:{value:loopTarget.texture},loopBlend:{value:0},rush:{value:0},fade:{value:0},clock:{value:0}},
    vertexShader:'varying vec2 uv0;void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D image;uniform sampler2D loopImage;uniform float loopBlend;uniform float rush;uniform float fade;uniform float clock;varying vec2 uv0;void main(){vec2 d=uv0-.5;vec3 c=texture2D(image,uv0).rgb;if(loopBlend>.001)c=mix(c,texture2D(loopImage,uv0).rgb,loopBlend);float edge=smoothstep(.18,.8,length(d));c*=1.-edge*.25;float g=fract(sin(dot(uv0+clock,vec2(12.9898,78.233)))*43758.5453)-.5;c+=g*.003;c=mix(c,vec3(.015,.025,.045),fade);c=pow(max(c,vec3(0.)),vec3(.4545));gl_FragColor=vec4(c,1.);}'
  });
  const screen=new THREE.PlaneGeometry(2,2);geometries.push(screen);postScene.add(new THREE.Mesh(screen,postMaterial));observer=new ResizeObserver(resize);observer.observe(view);resize();
}
function renderSizes(w,h,dpr,limit,backgroundScale){
  // Photos and the final canvas stay at physical screen resolution. Only the
  // decorative tunnel may use a smaller buffer when the device is busy.
  const ratio=Math.min(dpr,limit/Math.max(w,h)),backgroundRatio=Math.min(ratio,backgroundScale);
  return {ratio,width:Math.floor(w*ratio),height:Math.floor(h*ratio),backgroundWidth:Math.floor(w*backgroundRatio),backgroundHeight:Math.floor(h*backgroundRatio)};
}
function resize(){
  if(!renderer)return;const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;
  const s=renderSizes(w,h,devicePixelRatio,renderer.capabilities.maxTextureSize,pixelScale),previous=renderSize;
  const nativeChanged=!previous||previous.cssWidth!==w||previous.cssHeight!==h||previous.ratio!==s.ratio;
  const backgroundChanged=!previous||previous.backgroundWidth!==s.backgroundWidth||previous.backgroundHeight!==s.backgroundHeight;
  if(nativeChanged){
    camera.aspect=w/h;camera.updateProjectionMatrix();
    if(!previous||previous.ratio!==s.ratio)renderer.setPixelRatio(s.ratio);
    renderer.setSize(w,h);target.setSize(s.width,s.height);loopTarget.setSize(s.width,s.height);
  }
  if(backgroundChanged)backgroundTarget.setSize(s.backgroundWidth,s.backgroundHeight);
  renderSize={...s,cssWidth:w,cssHeight:h};
  if(nativeChanged||backgroundChanged){loopFrameDirty=true;if(paused&&introHeart){pose(time);render();}}
}
function geometry(w,h){const g=new THREE.PlaneGeometry(w,h);geometries.push(g);return g;}
function material(options){const m=new THREE.MeshBasicMaterial(options);materials.push(m);return m;}
function addPhoto(photo,position,size,rotation=0,featured=false){
  photoPlacements.push({photo,position,size,rotation,featured});
}
function buildPhotoBatch(){
  const positions=[],uvs=[],indices=[],point=new THREE.Vector3(),transform=new THREE.Object3D();
  for(const {photo,position,size,rotation,featured} of photoPlacements){
    transform.position.set(...position);transform.rotation.set(0,rotation,featured?0:Math.sin(position[2])*.08);transform.updateMatrix();
    const offset=positions.length/3,w=size/2,h=size*.72/2;
    for(const [x,y] of [[-w,-h],[w,-h],[w,h],[-w,h]]){point.set(x,y,0).applyMatrix4(transform.matrix);positions.push(point.x,point.y,point.z);}
    const col=photo.atlasIndex%4,row=Math.floor(photo.atlasIndex/4),pad=.002;
    const u0=(col+pad)/4,u1=(col+1-pad)/4,v0=1-(row+1-pad)/6,v1=1-(row+pad)/6;
    uvs.push(u0,v0,u1,v0,u1,v1,u0,v1);indices.push(offset,offset+1,offset+2,offset,offset+2,offset+3);
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);g.computeBoundingSphere();geometries.push(g);
  const m=material({map:photoAtlas,color:0xffffff,side:THREE.DoubleSide,transparent:true});m.forceSinglePass=true;
  const batch=new THREE.Mesh(g,m);world.add(batch);photoLayers=[batch];galleryBatch=batch;
  g.attributes.position.setUsage(THREE.DynamicDrawUsage);
}
function galleryPlacements(section){
  const placements=[];
  // A bounded corridor travels with the camera rather than thinning out over
  // thousands of stations. Actual world depth provides perspective and parallax.
  for(let row=0;row<28;row++)for(const side of [-1,1]){
    const cell=section-row,z=cell*5.5,[cx,cy]=tunnelCenter(z);
    const seed=((cell%24)+24)%24,index=(seed*2+(side>0?1:0))%assets.length;
    placements.push({photo:assets[index],position:[cx+side*(7+((seed*7)%13)*2),cy+Math.sin(cell*1.9+side)*(4+(seed%5)*3),z],size:3.6+(seed%3)*.55,rotation:side*-.14,featured:false});
  }
  return placements;
}
function updateGallery(){
  if(!galleryBatch)return;
  const section=Math.floor(camera.position.z/5.5)-2;if(section===gallerySection)return;
  gallerySection=section;photoPlacements=galleryPlacements(section);
  const attribute=galleryBatch.geometry.attributes.position,uv=galleryBatch.geometry.attributes.uv,point=new THREE.Vector3(),transform=new THREE.Object3D();
  let vertex=0;
  for(const {photo,position,size,rotation} of photoPlacements){
    transform.position.set(...position);transform.rotation.set(0,rotation,Math.sin(position[2])*.08);transform.updateMatrix();
    const w=size/2,h=size*.72/2;
    const col=photo.atlasIndex%4,row=Math.floor(photo.atlasIndex/4),pad=.002;
    const u0=(col+pad)/4,u1=(col+1-pad)/4,v0=1-(row+1-pad)/6,v1=1-(row+pad)/6;
    [[u0,v0],[u1,v0],[u1,v1],[u0,v1]].forEach(([u,v],i)=>uv.setXY(vertex+i,u,v));
    for(const [x,y] of [[-w,-h],[w,-h],[w,h],[-w,h]]){point.set(x,y,0).applyMatrix4(transform.matrix);attribute.setXYZ(vertex++,point.x,point.y,point.z);}
  }
  attribute.needsUpdate=true;uv.needsUpdate=true;galleryBatch.geometry.computeBoundingSphere();
}
function makePhotoAtlas(){
  const tile=innerWidth<700?384:512,canvas=document.createElement('canvas');canvas.width=tile*4;canvas.height=tile*.75*6;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#111b22';ctx.fillRect(0,0,canvas.width,canvas.height);
  assets.forEach((photo,index)=>{
    const x=index%4*tile,y=Math.floor(index/4)*tile*.75,h=tile*.75;
    ctx.fillStyle='#ffffff';ctx.fillRect(x+1,y+1,tile-2,h-2);ctx.fillStyle='#111b22';ctx.fillRect(x+7,y+7,tile-14,h-14);
    const image=photo.image,scale=Math.min((tile-16)/image.naturalWidth,(h-16)/image.naturalHeight),w=image.naturalWidth*scale,ih=image.naturalHeight*scale;
    ctx.drawImage(image,x+(tile-w)/2,y+(h-ih)/2,w,ih);photo.atlasIndex=index;
  });
  photoAtlas=new THREE.CanvasTexture(canvas);photoAtlas.colorSpace=THREE.SRGBColorSpace;photoAtlas.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),2);textures.push(photoAtlas);renderer.initTexture(photoAtlas);
}
function drawCovered(ctx,image,x,y,w,h){
  const scale=Math.max(w/image.naturalWidth,h/image.naturalHeight),sw=w/scale,sh=h/scale;
  ctx.drawImage(image,(image.naturalWidth-sw)/2,(image.naturalHeight-sh)/2,sw,sh,x,y,w,h);
}
function photoFrame(image){
  const scale=Math.min(9/image.naturalWidth,6.1/image.naturalHeight);
  return {width:image.naturalWidth*scale,height:image.naturalHeight*scale};
}
function photoCorners(image,index){
  const {width,height}=photoFrame(image),[x,y,z]=photoLocation(index);
  return [[-width/2,-height/2],[width/2,-height/2],[width/2,height/2],[-width/2,height/2]].map(([a,b])=>projectCardCorner(a,b,x,y,z,index));
}
function projectCardCorner(a,b,x,y,z,index){
  const angle=index===0?-.085:0,c=Math.cos(angle),s=Math.sin(angle);
  return new THREE.Vector3(x+a*c-b*s,y+a*s+b*c,z).project(camera).toArray();
}
function detailTexture(image){
  // Keep the decoded source pixels; only hardware limits require downsampling.
  const limit=renderer.capabilities.maxTextureSize,scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
  let source=image;
  if(scale<1){
    source=document.createElement('canvas');source.width=Math.max(1,Math.round(image.naturalWidth*scale));source.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=source.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,source.width,source.height);
  }
  const texture=new THREE.Texture(source);texture.needsUpdate=true;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),4);renderer.initTexture(texture);return texture;
}
function makeHeartTexture(){
  const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=1314;
  const ctx=canvas.getContext('2d');
  const homepage=[...document.querySelectorAll('#photoWall .photo-tile img')].filter(img=>img.complete&&img.naturalWidth);
  heartSlots=[];
  const columns=[[22,46.5],[11,56.7],[4.5,65.5],[0,71.1],[2.4,78.7],[6.3,85.3],[11.3,91.2],[18.4,100],[11.3,91.2],[6.3,85.3],[2.4,78.7],[0,71.1],[4.5,65.5],[11,56.7],[22,46.5]];
  let index=0;
  columns.forEach(([top,bottom],col)=>{
    const count=Math.max(2,Math.round((bottom-top)/13.3)),tileHeight=(bottom-top)/count;
    for(let row=0;row<count;row++){
      const image=homepage.length?homepage[index%homepage.length]:assets[index%assets.length].image;
      const x=col/15*canvas.width+1,y=(top+row*tileHeight)/100*canvas.height+1,w=canvas.width/15-2,h=tileHeight/100*canvas.height-2;
      drawCovered(ctx,image,x,y,w,h);
      heartSlots.push({x,y,w,h,src:image.src,image});index++;
    }
  });
  // Ensure both boundary photos have a real destination, including large albums.
  const reserved=new Set();
  boundaryPhotos.forEach(photo=>{
    let slot=heartSlots.find(s=>s.src===photo.image.src);
    if(!slot){slot=heartSlots.find((s,i)=>i>heartSlots.length*.35&&!reserved.has(s));
      const {x,y,w,h}=slot,image=photo.image;
      drawCovered(ctx,image,x,y,w,h);slot.src=image.src;slot.image=image;
    }
    reserved.add(slot);
  });
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;textures.push(texture);renderer.initTexture(texture);return texture;
}
function addHeart(texture,z){
  const m=material({map:texture,transparent:true,depthWrite:false,side:THREE.DoubleSide,fog:false});m.forceSinglePass=true;
  const heart=new THREE.Mesh(geometry(20,14.6),m);heart.position.set(0,0,z);heart.renderOrder=10;world.add(heart);return heart;
}
const ease=u=>{u=THREE.MathUtils.clamp(u,0,1);return u*u*u*(u*(u*6-15)+10);};
function heartBounds(aspect){
  const distance=27*Math.max(1,1/(aspect*1.05)),height=distance*Math.tan(THREE.MathUtils.degToRad(26));
  return [10/(height*aspect),7.3/height];
}
function slotCorners(slot,aspect){
  const [w,h]=heartBounds(aspect),left=(slot.x/1800*2-1)*w,right=((slot.x+slot.w)/1800*2-1)*w;
  const top=(1-slot.y/1314*2)*h,bottom=(1-(slot.y+slot.h)/1314*2)*h;
  return [[left,bottom],[right,bottom],[right,top],[left,top]];
}
function makeHeartTransition(){
  heartScene=new THREE.Scene();heartCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);heartCamera.position.z=1;
  // Render the overview in stable screen space while a single matched photo moves.
  world.remove(introHeart,outroHeart);
  for(const heart of [introHeart,outroHeart]){heart.geometry.dispose();heart.geometry=geometry(2,2);heart.position.set(0,0,0);heartScene.add(heart);}
  boundaryMaps=boundaryPhotos.map(({image})=>{const map=detailTexture(image);textures.push(map);return map;});
  const m=new THREE.ShaderMaterial({transparent:true,depthTest:false,depthWrite:false,uniforms:{image:{value:boundaryMaps[0]},rect:{value:new THREE.Vector4(0,0,1,1)},border:{value:new THREE.Vector4()}},
    vertexShader:'varying vec2 uv0;void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D image;uniform vec4 rect;uniform vec4 border;varying vec2 uv0;void main(){vec2 p=(uv0-border.xy)/(1.-border.xy-border.zw);vec3 c=vec3(1.);if(p.x>=0.&&p.x<=1.&&p.y>=0.&&p.y<=1.)c=texture2D(image,(p-rect.xy)/rect.zw).rgb;gl_FragColor=vec4(c,1.);}'
  });materials.push(m);
  transitionCard=new THREE.Mesh(geometry(2,2),m);transitionCard.frustumCulled=false;transitionCard.renderOrder=20;heartScene.add(transitionCard);
}
function updateHeartTransition(t){
  if(!transitionCard)return;
  const opening=t>=INTRO_HOLD&&t<FIRST_ARRIVAL,closing=t>=outroStart&&t<outroEnd;
  transitionCard.visible=opening||closing;
  const [w,h]=heartBounds(camera.aspect);for(const heart of [introHeart,outroHeart])heart.scale.set(w,h,1);
  if(!transitionCard.visible)return;
  const boundary=closing?1:0,index=closing?photoSource.length-1:0,photo=boundaryPhotos[boundary];
  const slot=heartSlots.find(s=>s.src===photo.image.src),small=slotCorners(slot,camera.aspect);
  // Sample the actual full-size camera pose, then restore the current flight pose.
  const p=camera.position.clone(),q=camera.quaternion.clone(),fov=camera.fov;
  setCameraPose(closing?outroStart:FIRST_ARRIVAL,0);camera.updateMatrixWorld();
  let large=photoCorners(photo.image,index);
  const border=transitionCard.material.uniforms.border.value;
  border.set(0,0,0,0);
  if(opening){
    // Grow the selected tile into the complete white-framed card.
    // Cover cropping reveals the original ratio without stretching or fading.
    const {width,height}=photoFrame(photo.image),style=photoStyles[0];
    const ow=width+style.border*2+.065,oh=height+style.border+style.bottom+.065,cy=(style.border-style.bottom)/2;
    const [x,y,z]=photoLocation(0);
    large=[[-ow/2,cy-oh/2],[ow/2,cy-oh/2],[ow/2,cy+oh/2],[-ow/2,cy+oh/2]].map(([a,b])=>projectCardCorner(a,b,x,y,z,0));
    const amount=ease((t-INTRO_HOLD)/OPENING_TRANSITION);
    border.set((ow-width)/2/ow,(oh-height-2*cy)/2/oh,(ow-width)/2/ow,(oh-height+2*cy)/2/oh).multiplyScalar(amount);
  }
  camera.position.copy(p);camera.quaternion.copy(q);camera.fov=fov;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  const amount=ease(closing?(outroEnd-t)/HEART_TRANSITION:(t-INTRO_HOLD)/OPENING_TRANSITION);
  const positions=transitionCard.geometry.attributes.position;
  // PlaneGeometry vertex order differs from the clockwise corner list.
  [3,2,0,1].forEach((corner,i)=>positions.setXYZ(i,THREE.MathUtils.lerp(small[corner][0],large[corner][0],amount),THREE.MathUtils.lerp(small[corner][1],large[corner][1],amount),0));positions.needsUpdate=true;
  // Match the wall's cover crop, revealing the full photo as the frame reaches
  // its natural ratio. The image itself never stretches or gains black bars.
  const corner=i=>new THREE.Vector2(positions.getX(i)*camera.aspect,positions.getY(i));
  const frameWidth=(corner(0).distanceTo(corner(1))+corner(2).distanceTo(corner(3)))/2;
  const frameHeight=(corner(0).distanceTo(corner(2))+corner(1).distanceTo(corner(3)))/2;
  const aspect=photo.image.naturalWidth/photo.image.naturalHeight,frameAspect=frameWidth*(1-border.x-border.z)/(frameHeight*(1-border.y-border.w));
  const iw=Math.max(1,aspect/frameAspect),ih=Math.max(1,frameAspect/aspect);
  transitionCard.material.uniforms.image.value=boundaryMaps[boundary];
  transitionCard.material.uniforms.rect.value.set((1-iw)/2,(1-ih)/2,iw,ih);
}
function setPhotoOpacity(group,opacity){
  group.visible=opacity>.001;
  group.traverse(node=>{const m=node.material;if(!m)return;const a=opacity*(node.userData.alpha??1);if(m.uniforms?.opacity)m.uniforms.opacity.value=a;else m.opacity=a;});
}
function photoReveal(index,t){
  const arrival=FIRST_ARRIVAL+index*STATION_SECONDS;
  return {amount:index===0?(t>=FIRST_ARRIVAL?1:0):ease((t-(arrival-.95))/1.15),direction:index%2?-1:1};
}
function updatePhotoReveal(group,index,t){
  const {amount,direction}=photoReveal(index,t),{plane,halfWidth}=group.userData.wipe;
  group.visible=amount>0&&t<outroStart;
  // A single clipping plane cuts the photograph, mat and frame together.
  // Exposed pixels retain their original colour and full opacity.
  const edge=THREE.MathUtils.lerp(-halfWidth,halfWidth,amount)*direction;
  plane.normal.set(-direction,0,0).applyQuaternion(group.quaternion);
  plane.constant=-plane.normal.dot(wipePoint.set(edge,0,0).applyQuaternion(group.quaternion).add(group.position));
  for(const node of group.userData.wipe.softParts)node.visible=amount===1;
}
function photoPose(index,t){
  const [x,y,z]=photoLocation(index),style=photoStyles[index%photoStyles.length];
  const local=t-(FIRST_ARRIVAL+index*STATION_SECONDS),arrival=ease((local+1.5)/1.5);
  // Opening and its matching wall transition share a gently tilted frame.
  if(index===0)return {x,y,z,rx:0,ry:0,rz:-.085};
  if(index===photoSource.length-1)return {x,y,z,rx:0,ry:0,rz:0};
  return {x:x+(1-arrival)*(index%2?-.6:.6),y:y+(1-arrival)*.2+Math.sin(Math.max(0,local)*.7)*.035,z,rx:0,ry:style.yaw+(1-arrival)*(index%2?.16:-.16),rz:style.tilt};
}
function applyPhotoPose(group,index,t){const p=photoPose(index,t);group.position.set(p.x,p.y,p.z);group.rotation.set(p.rx,p.ry,p.rz);}
function photoTint(image){
  try{const canvas=document.createElement('canvas');canvas.width=8;canvas.height=8;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,8,8);const data=ctx.getImageData(0,0,8,8).data;let r=0,g=0,b=0;for(let i=0;i<data.length;i+=4){r+=data[i];g+=data[i+1];b+=data[i+2];}return new THREE.Color(r/64/255,g/64/255,b/64/255).convertSRGBToLinear();}catch{return new THREE.Color(0x78908b);}
}
function makeFramedPhoto(image,index){
  const {width,height}=photoFrame(image),style=photoStyles[index%photoStyles.length],group=new THREE.Group();
  group.userData.style=style.name;
  const part=(w,h,z,color,alpha=1)=>{const m=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,transparent:true,depthWrite:alpha===1,fog:false});const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),m);mesh.position.z=z;mesh.userData.alpha=alpha;group.add(mesh);return mesh;};
  const outerWidth=width+style.border*2+.065,outerHeight=height+style.border+style.bottom+.065;
  const glow=new THREE.Mesh(new THREE.PlaneGeometry(outerWidth+2.8,outerHeight+2.8),softMaterial(photoTint(image),.075));glow.position.z=-.12;glow.userData.alpha=.075;group.add(glow);
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(outerWidth+.7,outerHeight+.7),softMaterial(0x000000,.65,true));shadow.position.set(.12,-.15,-.08);shadow.userData.alpha=.65;group.add(shadow);
  // The mat and rim sit outside the photo, preserving every source pixel.
  const frame=new THREE.Mesh(new THREE.BoxGeometry(outerWidth,outerHeight,.085),new THREE.MeshBasicMaterial({color:style.edge,transparent:true,fog:false}));frame.position.set(0,(style.border-style.bottom)/2,-.035);group.add(frame);
  const mat=part(outerWidth-.045,outerHeight-.045,.012,style.mat);mat.position.y=(style.border-style.bottom)/2;
  const photo=part(width,height,.028,0xffffff);photo.material.map=detailTexture(image);
  if(index%4===2){
    for(const side of [-1,1]){const echo=new THREE.Group(),back=part(width*.68+.12,height*.68+.12,-.18,0xffffff),copy=part(width*.68,height*.68,-.17,0xffffff);copy.material.map=photo.material.map;copy.material.color.setScalar(.55);group.remove(back,copy);echo.add(back,copy);echo.position.set(side*width*.48,.08,-.42);echo.rotation.set(0,side*-.1,side*.085);group.add(echo);}
  }
  if(index%4===3){const rim=part(outerWidth+.16,outerHeight+.16,-.09,style.edge,.55);const inner=part(outerWidth+.11,outerHeight+.11,-.085,0x0b1419);rim.position.y=inner.position.y=(style.border-style.bottom)/2;}
  const plane=new THREE.Plane();
  group.userData.wipe={plane,halfWidth:index%4===2?width*.88+.15:outerWidth/2+.12,softParts:[glow,shadow]};
  group.traverse(node=>{if(node.material?.isMeshBasicMaterial){node.material.clippingPlanes=[plane];node.material.transparent=false;node.material.opacity=1;node.material.depthWrite=true;node.material.forceSinglePass=true;}});
  group.visible=false;return group;
}
function releaseFocus(entry){
  if(!entry.mesh)return;
  detailScene?.remove(entry.mesh);const maps=new Set();entry.mesh.traverse(node=>{node.geometry?.dispose();if(node.material?.map)maps.add(node.material.map);node.material?.dispose();});maps.forEach(map=>map.dispose());entry.mesh=null;
}
function focusPreparationWindow(t){
  const local=t-FIRST_ARRIVAL-Math.floor((t-FIRST_ARRIVAL)/STATION_SECONDS)*STATION_SECONDS;
  return t>=FIRST_ARRIVAL&&t<outroStart&&local>=.35&&local<PHOTO_HOLD-.3;
}
function prepareFocus(entry,index){
  entry.frame=photoFrame(entry.image);
  const mesh=makeFramedPhoto(entry.image,index);entry.image=null;
  // Warm geometry buffers and all material variants off-screen. Compilation
  // alone leaves the first actual draw/upload until the camera reaches a card.
  mesh.visible=true;mesh.userData.wipe.plane.set(new THREE.Vector3(-1,0,0),100);
  preparationScene.add(mesh);const destination=renderer.getRenderTarget();
  renderer.setRenderTarget(preparationTarget);renderer.render(preparationScene,preparationCamera);renderer.setRenderTarget(destination);
  preparationScene.remove(mesh);applyPhotoPose(mesh,index,time);updatePhotoReveal(mesh,index,time);
  entry.mesh=mesh;detailScene.add(mesh);
}
function scheduleFocusPreparation(){
  if(!playbackReady||preparationTask!==null||(!paused&&!focusPreparationWindow(time)))return;
  if(!pendingReleases.length&&![...focusCache.values()].some(entry=>entry.image))return;
  const id=session;
  const run=deadline=>{
    preparationTask=null;
    if(id!==session||!renderer||(!paused&&!focusPreparationWindow(time)))return;
    if(deadline&&deadline.timeRemaining()<4)return;
    // One card per idle turn; do not bunch GPU uploads at chapter boundaries.
    if(pendingReleases.length)releaseFocus(pendingReleases.shift());
    else for(const [index,entry] of focusCache){if(entry.image){prepareFocus(entry,index);break;}}
    if(paused){pose(time);render();scheduleFocusPreparation();}
  };
  preparationTask=typeof requestIdleCallback==='function'?requestIdleCallback(run):setTimeout(()=>run(null),32);
}
function ensureFocus(index){
  if(index===focusIndex)return;focusIndex=index;
  const wanted=new Set([index,index+1,index+2,index+3,index-1].filter(i=>i>=0&&i<photoSource.length));
  for(const [i,entry] of focusCache){if(!wanted.has(i)){if(playbackReady){if(entry.mesh){entry.mesh.visible=false;detailScene.remove(entry.mesh);}pendingReleases.push(entry);}else releaseFocus(entry);focusCache.delete(i);}}
  for(const i of wanted){
    if(focusCache.has(i))continue;
    const entry={mesh:null,ready:null},id=session;
    focusCache.set(i,entry);
    entry.ready=(async()=>{
      const photo=await loadPhoto(photoSource[i],id);
      if(!photo||id!==session||focusCache.get(i)!==entry)return;
      entry.image=photo.image;
      if(!playbackReady)prepareFocus(entry,i);else scheduleFocusPreparation();
    })().catch(error=>{if(id===session)console.warn('Photo detail:',error.message);});
  }
}
function buildWorld(){
  photoLayers=[];photoPlacements=[];makePhotoAtlas();
  makeCosmicSky();
  const heartTexture=makeHeartTexture();introHeart=addHeart(heartTexture,4);outroHeart=addHeart(heartTexture,endHeartZ);makeHeartTransition();
  gallerySection=Infinity;photoPlacements=galleryPlacements(6);
  buildPhotoBatch();
  const stars=new Float32Array(1800);let seed=2026;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<stars.length;i+=3){stars[i]=(random()-.5)*85;stars[i+1]=(random()-.5)*50;stars[i+2]=25-random()*(Math.abs(endHeartZ)+65);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(stars,3));geometries.push(g);const m=new THREE.PointsMaterial({color:0xa3b5bc,size:.045,transparent:true,opacity:.5,depthWrite:false});materials.push(m);world.add(new THREE.Points(g,m));
  makeTimeTunnel();
}
async function loadPhoto(photo,id){
  if(id!==session)return null;
  // The atlas and boundary photos are already decoded. Reuse those pixels
  // instead of decoding the same original again for its full-size card.
  const cached=assets.find(p=>p.src===photo.src)||boundaryPhotos.find(p=>p.src===photo.src);
  if(cached)return {...photo,image:cached.image};
  const image=new Image();image.decoding='async';image.src=photo.src;try{await image.decode();}catch{image.src='./images/memory-01.jpg';await image.decode();}if(id!==session)return null;
  return {...photo,image};
}
// Monotone Hermite interpolation carries velocity across adjoining camera moves.
// Flat overview holds keep zero tangents, and no coordinate overshoots its keys.
function prepareCameraCurves(){
  cameraCurves=Array.from({length:keys.length-1},()=>new Float64Array(32));
  for(let channel=0;channel<8;channel++){
    const field=channel<3?1:channel<6?2:channel-3,component=channel<6?channel%3:undefined;
    const values=keys.map(key=>component===undefined?key[field]:key[field][component]);
    const slopes=values.slice(1).map((value,i)=>(value-values[i])/(keys[i+1][0]-keys[i][0]));
    const tangents=values.map((_,i)=>{if(!i||i===values.length-1)return 0;const a=slopes[i-1],b=slopes[i];return a*b<=0?0:2*a*b/(a+b);});
    for(let k=0;k<cameraCurves.length;k++){
      const dt=keys[k+1][0]-keys[k][0],a=values[k],b=values[k+1],m=dt*tangents[k],n=dt*tangents[k+1],offset=channel*4,c=cameraCurves[k];
      c[offset]=2*a-2*b+m+n;c[offset+1]=-3*a+3*b-2*m-n;c[offset+2]=m;c[offset+3]=a;
    }
  }
}
function timelineIndex(items,t,strict=false){
  let low=0,high=items.length;
  while(low<high){const mid=(low+high)>>>1;if(items[mid][0]<t||(!strict&&items[mid][0]===t))low=mid+1;else high=mid;}
  return Math.max(0,low-1);
}
function cameraValue(k,field,component,u){
  const offset=(field===1?component:field===2?3+component:field+3)*4,c=cameraCurves[k];
  return ((c[offset]*u+c[offset+1])*u+c[offset+2])*u+c[offset+3];
}
function setCameraPose(t,overview){
  const k=Math.min(keys.length-2,timelineIndex(keys,t,true)),a=keys[k],b=keys[k+1],u=THREE.MathUtils.clamp((t-a[0])/(b[0]-a[0]),0,1);
  const distance=THREE.MathUtils.lerp(1,Math.max(1,1/(camera.aspect*1.05)),overview);
  for(let j=0;j<3;j++){const p=cameraValue(k,1,j,u),l=cameraValue(k,2,j,u);look.setComponent(j,l);camera.position.setComponent(j,j===2?l+(p-l)*distance:p);}
  camera.up.set(0,1,0);camera.lookAt(look);camera.rotateZ(cameraValue(k,3,undefined,u));
  // Widen portrait framing without moving the camera backwards along its route.
  const baseFov=cameraValue(k,4,undefined,u),wideFov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov/2))*Math.max(1,1.3/camera.aspect)));
  let photoFov=wideFov;
  if(camera.aspect<.85&&t>=INTRO_HOLD){
    const index=THREE.MathUtils.clamp(Math.floor((t-FIRST_ARRIVAL+1.05)/STATION_SECONDS),0,photoSource.length-1);
    const local=t-FIRST_ARRIVAL-index*STATION_SECONDS;
    const image=boundaryPhotos.find(p=>p?.src===photoSource[index]?.src)?.image||assets.find(p=>p.src===photoSource[index]?.src)?.image;
    const frame=focusCache.get(index)?.frame||(image?photoFrame(image):null);
    if(frame){
      const style=photoStyles[index%photoStyles.length];
      const width=frame.width+style.border*2+.15,height=frame.height+style.border+style.bottom+.15;
      const depth=Math.max(1,camera.position.distanceTo(framePoint.set(...photoLocation(index))));
      // Fit the complete frame, using the phone's width for landscape images
      // and its height for portraits. Never stretch or crop the source photo.
      const fit=THREE.MathUtils.radToDeg(2*Math.atan(Math.max(height/.82,width/(camera.aspect*.9))/(2*depth)));
      const weight=ease((local+1.05)/1.05)*(1-ease((local-PHOTO_HOLD)/1.05));
      photoFov=THREE.MathUtils.lerp(wideFov,fit,weight);
    }
  }
  const fov=THREE.MathUtils.lerp(photoFov,baseFov,overview);if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
  return {u,traveling:b[0]-a[0]<.9||k===1};
}
function pose(t,updateUI=true){
  const intro=1-ease((t-(INTRO_HOLD+OPENING_TRANSITION*.4))/(OPENING_TRANSITION*.6)),outro=ease((t-outroStart)/(outroEnd-outroStart));
  introHeart.visible=intro>.001;introHeart.material.opacity=intro;
  outroHeart.visible=outro>.001;outroHeart.material.opacity=outro;
  const photoOpacity=(1-intro)*(1-outro);
  photoLayers.forEach(group=>setPhotoOpacity(group,photoOpacity));
  focusCache.forEach((entry,index)=>{if(entry.mesh){applyPhotoPose(entry.mesh,index,t);updatePhotoReveal(entry.mesh,index,t);}});
  const opening=t>=INTRO_HOLD&&t<FIRST_ARRIVAL;
  const {u,traveling}=setCameraPose(opening?FIRST_ARRIVAL:t,opening?0:Math.max(intro,outro));
  updateGallery();
  updateHeartTransition(t);
  if(cosmicBackdrop){const halfHeight=90*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));cosmicBackdrop.scale.set(halfHeight*camera.aspect,halfHeight,1);}
  updateTimeTunnel(t,Math.max(intro,outro));
  postMaterial.uniforms.rush.value=traveling?Math.sin(u*Math.PI)*1.4:.035;postMaterial.uniforms.fade.value=lap===0?Math.max(1-t/.5,0):0;postMaterial.uniforms.clock.value=t;
  if(!updateUI)return;
  const chapter=timelineIndex(chapters,t);
  if(chapterIndex!==chapter){
    chapterIndex=chapter;kicker.textContent=chapters[chapter][1];caption.textContent=chapters[chapter][2];
    const isPhoto=chapter>0&&chapter<=photoSource.length,index=Math.min(Math.max(chapter-1,0),photoSource.length-1);
    status.textContent=isPhoto?'照片 '+(index+1)+' / '+photoSource.length:chapter===0?'爱心照片墙 · 我们的年度总览':'镜头拉远 · 回到爱心照片墙';
    counter.textContent=isPhoto?String(index+1).padStart(2,'0')+' / '+String(photoSource.length).padStart(2,'0'):chapter===0?'总览 · 开场':'总览 · 收尾';
    dialog.dataset.scene=String(chapter);dialog.dataset.photoCount=String(photoSource.length);dialog.dataset.treatment=isPhoto?String(index%photoStyles.length):'overview';
    ensureFocus(index);
  }
  progress.style.transform='scaleX('+(t/DURATION)+')';
}
function render(){
  const drawScene=(destination=target)=>{
    renderer.setRenderTarget(backgroundTarget);
    renderer.render(world,camera);
    renderer.setRenderTarget(destination);renderer.render(backgroundScene,postCamera);
    renderer.autoClear=false;
    if(heartScene&&(introHeart.visible||outroHeart.visible||transitionCard.visible))renderer.render(heartScene,heartCamera);
    // The background copy does not write depth, and the heart is screen-space.
    // One clear is enough before drawing the full-resolution photo cards.
    renderer.clearDepth();renderer.render(detailScene,camera);
    renderer.autoClear=true;
  };
  drawScene();
  const overlap=Math.max(0,time-(DURATION-LOOP_BLEND));
  if(overlap>0&&loopFrameDirty){
    // The opening is a held overview: cache it once, rather than redraw every blend frame.
    pose(LOOP_BLEND,false);drawScene(loopTarget);loopFrameDirty=false;
    pose(time,false);
  }
  postMaterial.uniforms.loopBlend.value=THREE.MathUtils.smoothstep(overlap/LOOP_BLEND,0,1);
  renderer.setRenderTarget(null);renderer.render(postScene,postCamera);
}
function tick(now){
  if(!active||!renderer)return;
  if(document.hidden||paused){last=0;raf=requestAnimationFrame(tick);return;}
  if(last){
    const elapsed=now-last;time+=Math.min(elapsed/1000,.1);
    frameAverage=frameAverage*.95+elapsed*.05;qualityFrames++;
    if(qualityFrames>120&&frameAverage>23&&now-lastQualityChange>4000&&pixelScale>1){
      pixelScale=Math.max(1,pixelScale*.9);resize();lastQualityChange=now;qualityFrames=0;
    }
  }
  if(time>=DURATION){time=LOOP_BLEND+(time-DURATION);lap++;}
  last=now;pose(time);render();scheduleFocusPreparation();raf=requestAnimationFrame(tick);
}
function jump(direction){if(!active||!assets.length)return;const chapter=(Math.max(0,chapterIndex)+direction+chapters.length)%chapters.length;time=chapterStops[chapter];last=0;pose(time);render();}
function togglePause(){if(!active)return;paused=!paused;last=0;pauseButton.textContent=paused?'▶':'Ⅱ';pauseButton.setAttribute('aria-label',paused?'继续穿梭放映':'暂停穿梭放映');scheduleFocusPreparation();}
function updateSound(){soundButton.textContent=audio&&!audio.paused?'♫':'♪';soundButton.setAttribute('aria-label',audio&&!audio.paused?'暂停背景音乐':'播放背景音乐');}
async function toggleSound(){if(!audio?.getAttribute('src')){status.textContent='返回照片墙的音乐设置，选择你喜欢的声音';return;}if(audio.paused){try{await audio.play();startedAudio=true;}catch{}}else audio.pause();updateSound();}
function dispose(){galleryBatch=null;gallerySection=Infinity;playbackReady=false;if(preparationTask!==null){if(typeof cancelIdleCallback==='function')cancelIdleCallback(preparationTask);else clearTimeout(preparationTask);preparationTask=null;}pendingReleases.forEach(releaseFocus);pendingReleases=[];preparationTarget?.dispose();preparationTarget=null;preparationScene=null;preparationCamera=null;focusCache.forEach(releaseFocus);focusCache.clear();focusIndex=-1;photoSource=[];observer?.disconnect();observer=null;textures.forEach(t=>t.dispose());materials.forEach(m=>m.dispose());geometries.forEach(g=>g.dispose());postMaterial?.dispose();target?.dispose();backgroundTarget?.dispose();loopTarget?.dispose();renderer?.dispose();textures=[];materials=[];geometries=[];assets=[];photoLayers=[];photoPlacements=[];photoAtlas=null;introHeart=null;outroHeart=null;cosmicBackdrop=null;heartScene=null;heartCamera=null;transitionCard=null;heartSlots=[];boundaryPhotos=[];boundaryMaps=[];tunnelGlow=null;tunnelDust=null;tunnelSection=Infinity;renderer=null;world=null;detailScene=null;backgroundScene=null;backgroundMaterial=null;backgroundTarget=null;view.replaceChildren();}
function close(){cleanMode=false;nativeRecordingFullscreen=false;dialog.classList.remove('shuttle-clean');active=false;session++;cancelAnimationFrame(raf);document.body.classList.remove('shuttle-active');audio?.pause();audio?.removeEventListener('play',updateSound);audio?.removeEventListener('pause',updateSound);if(document.fullscreenElement===dialog)document.exitFullscreen().catch(()=>{});dialog.close();dispose();returnFocus?.focus({preventScroll:true});}
window.MemoryShuttle={async open(source,soundtrack){
  if(active||!source?.length)return;if(!dialog)createUI();session++;const id=session;active=true;paused=false;playbackReady=false;startedAudio=false;time=0;last=0;lap=0;chapterIndex=-1;audio=soundtrack;returnFocus=document.activeElement;
  loader.hidden=false;loader.querySelector('strong').textContent='正在准备放映 · 共 '+source.length+' 张照片';loader.querySelector('small').textContent='正在打开回忆宇宙';pauseButton.textContent='Ⅱ';pauseButton.setAttribute('aria-label','暂停穿梭放映');document.body.classList.add('shuttle-active');dialog.showModal();exitButton.focus({preventScroll:true});dialog.scrollTo(0,0);
  audio?.addEventListener('play',updateSound);audio?.addEventListener('pause',updateSound);updateSound();
  try{makeRenderer();makeTimeline(source);const selected=source.length<=24?source:Array.from({length:24},(_,i)=>source[Math.floor(i*source.length/24)]);
    loader.querySelector('small').textContent='背景照片准备进度 0 / '+selected.length;
    for(let i=0;i<selected.length;i+=4){const loaded=await Promise.all(selected.slice(i,i+4).map(p=>loadPhoto(p,id)));if(id!==session)return;assets.push(...loaded.filter(Boolean));loader.querySelector('small').textContent='背景照片准备进度 '+Math.min(i+4,selected.length)+' / '+selected.length;}
    if(!assets.length)throw new Error('照片暂时无法读取');
    loader.querySelector('small').textContent='正在准备开场与高清照片';
    boundaryPhotos=await Promise.all([source[0],source[source.length-1]].map(photo=>assets.find(p=>p.src===photo.src)||loadPhoto(photo,id)));
    if(id!==session)return;
    buildWorld();ensureFocus(0);
    await Promise.all([...focusCache.values()].map(entry=>entry.ready));
    if(id!==session)return;
    // Compile the detail-card shader before playback, even though pose(0) hides it.
    focusCache.forEach(entry=>{if(entry.mesh)entry.mesh.visible=true;});
    renderer.compile(world,camera);renderer.compile(detailScene,camera);renderer.compile(backgroundScene,postCamera);
    transitionCard.visible=true;renderer.compile(heartScene,heartCamera);
    // Allocate both targets and compile both passes while the loader is visible.
    pose(DURATION-LOOP_BLEND/2,false);const initialTime=time;time=DURATION-LOOP_BLEND/2;render();time=initialTime;
    pose(FIRST_ARRIVAL+PHOTO_HOLD/2,false);render();
    pose(0);render();playbackReady=true;loader.hidden=true;raf=requestAnimationFrame(tick);
  }catch(error){if(id!==session)return;loader.querySelector('strong').textContent='当前设备暂时无法打开三维放映';loader.querySelector('small').textContent='可退出后使用「光影展示」，或换用支持 WebGL 的浏览器';console.warn('Memory shuttle:',error.message);}
}};
