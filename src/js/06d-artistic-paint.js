// Artistic paint beta. Raster pigment is stored as existing image items; vector originals remain intact.
settings.art={size:58,op:1,preset:'gouache',grain:.55,flow:.65,pressure:.7,spacing:.12,rotation:.25};
const ART_PRESETS=[['gouache','Dry gouache'],['charcoal','Charcoal'],['ink','Block print'],['wash','Pigment wash'],['chalk','Chalk'],['image','Imported artwork']];
let artTip=null,artTipName='';
const artLibraryCache=new Map();
let artCustom=[];
try{artCustom=JSON.parse(localStorage.getItem('quercus-art-tips-v1')||'[]');if(!Array.isArray(artCustom))artCustom=[];}catch{}
function artAllTips(){return [...ART_LIBRARY,...artCustom];}
async function artLoadTip(id){const entry=artAllTips().find(a=>a.id===id);if(!entry)return false;if(!artLibraryCache.has(id)){const im=new Image();im.src=entry.src;await im.decode();const c=mkCanvas(im.width,im.height);c.getContext('2d').drawImage(im,0,0);artLibraryCache.set(id,c);}return true;}
function artMaskTip(id,color){const key=id+':'+color;if(artTips.has(key))return artTips.get(key);const source=artLibraryCache.get(id);if(!source)return null;const c=mkCanvas(source.width,source.height),ctx=c.getContext('2d');ctx.drawImage(source,0,0);const im=ctx.getImageData(0,0,c.width,c.height),d=im.data,rgb=hexToRgb(color);let transparent=false;for(let i=3;i<d.length;i+=4)if(d[i]<245){transparent=true;break;}for(let i=0;i<d.length;i+=4){const lum=(d[i]*.2126+d[i+1]*.7152+d[i+2]*.0722)/255;d[i+3]=Math.round(d[i+3]*(transparent?1:1-lum));d[i]=rgb[0];d[i+1]=rgb[1];d[i+2]=rgb[2];}ctx.putImageData(im,0,0);if(artTips.size>=72)artTips.delete(artTips.keys().next().value);artTips.set(key,c);return c;}
async function artChooseTip(id){try{if(!await artLoadTip(id))return;const a=artAllTips().find(x=>x.id===id);settings.art.tip=id;settings.art.preset='library';settings.art.spacing=a.spacing||.35;saveSettings();buildOptions();}catch{toast('Unable to load brush tip');}}

const artTips=new Map();
function artHash(x,y,seed){let n=Math.imul(x+seed,374761393)^Math.imul(y+seed,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;}
function artNoise(x,y,scale,seed){x/=scale;y/=scale;const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;const t=u*u*(3-2*u),s=v*v*(3-2*v);return lerp(lerp(artHash(a,b,seed),artHash(a+1,b,seed),t),lerp(artHash(a,b+1,seed),artHash(a+1,b+1,seed),t),s);}
function artMakeTip(preset,color,grain,variant=0){
 const key=[preset,color,Math.round(grain*20),variant].join(':');if(artTips.has(key))return artTips.get(key);
 const N=128,c=mkCanvas(N,N),ctx=c.getContext('2d'),im=ctx.createImageData(N,N),d=im.data,seed=17+variant*97;
 const rgb=hexToRgb(color);
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const X=(x-64)/59,Y=(y-64)/59,coarse=artNoise(x,y,17,seed),fine=artHash(x,y,seed+7),fiber=artNoise(x,y*3.4,7,seed+9);
  let radius=Math.hypot(X,Y*(preset==='ink'?1.45:preset==='charcoal'?1.3:1.08));
  radius+=(coarse-.5)*.24+(fiber-.5)*.085;
  let mask=clamp((1-radius)*9,0,1),pigment=1;
  if(preset==='wash'){mask=Math.pow(clamp(1-radius,0,1),.43);pigment=.37+.38*coarse+.2*Math.exp(-Math.pow((radius-.82)*12,2));}
  else if(preset==='charcoal'){pigment=clamp((fine*.55+fiber*.45-.22)*1.6,0,1);mask*=.8;}
  else if(preset==='chalk'){pigment=clamp((fine*.8+coarse*.2-.18)*1.4,0,1);mask*=.78;}
  else if(preset==='ink'){pigment=coarse>.32&&fine>.13?1:.1;mask=clamp((1-radius)*25,0,1);}
  else {pigment=clamp(.5+coarse*.5+fiber*.32-(fine<.12?.35:0),0,1);}
  const alpha=mask*lerp(1,pigment,grain),tone=(coarse-.5)*grain*32+(fiber-.5)*grain*12;
  const i=(y*N+x)*4;for(let j=0;j<3;j++)d[i+j]=clamp(rgb[j]+tone,0,255);d[i+3]=Math.round(alpha*255);
 }
 ctx.putImageData(im,0,0);if(artTips.size>=72)artTips.delete(artTips.keys().next().value);artTips.set(key,c);return c;
}
function artImportTip(){const input=document.createElement('input');input.type='file';input.accept='image/png,image/webp,image/jpeg';input.onchange=async()=>{const f=input.files[0];if(!f)return;const url=URL.createObjectURL(f);try{const im=new Image();im.src=url;await im.decode();const k=Math.min(1,512/Math.max(im.width,im.height));const c=mkCanvas(Math.max(1,Math.round(im.width*k)),Math.max(1,Math.round(im.height*k)));c.getContext('2d').drawImage(im,0,0,c.width,c.height);artTip=c;artTipName=f.name;const entry={id:'custom-'+uid(),name:f.name.slice(0,60),src:c.toDataURL('image/png'),spacing:.65,colour:true};artCustom.push(entry);try{localStorage.setItem('quercus-art-tips-v1',JSON.stringify(artCustom));}catch{toast('Storage full: tip available this session only');}artLibraryCache.set(entry.id,c);settings.art.tip=entry.id;settings.art.preset='library';settings.art.spacing=.65;saveSettings();buildOptions();}catch(e){toast('Unable to open brush image');}finally{URL.revokeObjectURL(url);}};input.click();}
function artStamp(ctx,a,s,color,r,variant){
 const pressure=1-s.pressure+s.pressure*(.3+.9*a.p),size=s.size*pressure*(.9+r()*.2),angle=a.angle+(r()-.5)*s.rotation*Math.PI;
 const entry=s.preset==='library'?artAllTips().find(x=>x.id===s.tip):null;const tip=s.preset==='library'?(entry?.colour?artLibraryCache.get(s.tip):artMaskTip(s.tip,color)):s.preset==='image'?artTip:artMakeTip(s.preset,color,s.grain,variant);
 if(!tip)return;const ratio=tip.height/tip.width;ctx.save();ctx.translate(a.x,a.y);ctx.rotate(angle);ctx.globalAlpha=s.flow*(s.preset==='wash'?.24:1)*(.55+.45*pressure);ctx.drawImage(tip,-size/2,-size*ratio/2,size,size*ratio);ctx.restore();
}
function artRaster(raw,s,color,seed,quality=1){
 if(!raw.length)return null;const entry=s.preset==='library'?artLibraryCache.get(s.tip):s.preset==='image'?artTip:null;const pad=s.size*1.25*Math.max(1,entry?entry.height/entry.width:1)+4;
 const x=Math.floor(Math.min(...raw.map(a=>a[0]))-pad),y=Math.floor(Math.min(...raw.map(a=>a[1]))-pad),w=Math.ceil(Math.max(...raw.map(a=>a[0]))+pad-x),h=Math.ceil(Math.max(...raw.map(a=>a[1]))+pad-y);
 const scale=Math.min(quality,2048/Math.max(w,h));const c=mkCanvas(Math.ceil(w*scale),Math.ceil(h*scale)),ctx=c.getContext('2d');ctx.setTransform(scale,0,0,scale,-x*scale,-y*scale);
 const r=betaRandom(seed),step=Math.max(.65,s.size*s.spacing),samples=artResample(raw,step);
 for(let i=0;i<samples.length;i++)artStamp(ctx,samples[i],s,color,r,i%5);
 // Opacity belongs to the whole paint stroke rather than every overlapping dab.
 return {c,x,y,w,h};
}
function artResample(raw,step){const out=[];let carry=0;let a=raw[0];out.push({x:a[0],y:a[1],p:a[2],angle:raw.length>1?Math.atan2(raw[1][1]-a[1],raw[1][0]-a[0]):0});for(let i=1;i<raw.length;i++){const b=raw[i],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);if(len<.001){a=b;continue;}const angle=Math.atan2(dy,dx);for(let d=step-carry;d<=len;d+=step){const t=d/len;out.push({x:a[0]+dx*t,y:a[1]+dy*t,p:lerp(a[2],b[2],t),angle});if(out.length>=6000)return out;}carry=(carry+len)%step;a=b;}return out;}
function artCommit(r,s,layer){const src=r.c.toDataURL('image/png');const it={t:'image',src,x:r.x,y:r.y,w:r.w,h:r.h,op:s.op};const image=new Image();image.src=src;imgCache.set(src,image);image.onload=()=>requestRender(true);addWithSymmetry(it,layer);}
TOOLS.art={
 down(pt){if(!editableLayer())return false;if(settings.art.preset==='library'&&!artLibraryCache.has(settings.art.tip)){artLoadTip(settings.art.tip).then(ok=>toast(ok?'Brush loaded — draw again':'Choose a brush tip')).catch(()=>toast('Unable to load brush tip'));return false;}if(settings.art.preset==='image'&&!artTip){toast('Import a PNG brush tip first');return false;}this.raw=[[pt.x,pt.y,pt.p]];this.config={...settings.art};this.color=settings.color;this.layer=activeLayer();this.seed=(Math.random()*4294967296)>>>0;this.preview=null;this.last=0;this.update();},
 move(pt){if(!this.raw)return;const a=this.raw[this.raw.length-1];if(Math.hypot(pt.x-a[0],pt.y-a[1])<.7)return;this.raw.push([pt.x,pt.y,pt.p]);if(this.raw.length>2500)this.raw=this.raw.filter((_,i)=>i%2===0);if(performance.now()-this.last>65)this.update();},
 update(){this.last=performance.now();this.preview=artRaster(this.raw,this.config,this.color,this.seed,.55);requestRender();},
 overlay(c){if(!this.preview)return;const r=this.preview;c.save();c.globalAlpha=this.config.op;for(const m of symMatrices()){c.save();c.translate(view.x,view.y);c.scale(view.zoom,view.zoom);c.transform(...m);c.drawImage(r.c,r.x,r.y,r.w,r.h);c.restore();}c.restore();},
 up(pt){if(!this.raw)return;this.raw.push([pt.x,pt.y,pt.p]);const r=artRaster(this.raw,this.config,this.color,this.seed,2),s=this.config,L=this.layer;this.raw=null;this.preview=null;if(r&&L===activeLayer()&&editableLayer()){pushUndo();artCommit(r,s,L);noteColorUse();changed();}else requestRender();},
 cancel(){this.raw=null;this.preview=null;requestRender();}
};
function artShapeFill(){const pairs=selItems().filter(([l,i])=>!l.locked&&!l.ref&&i.t==='path'&&i.fill);if(!pairs.length)return toast('Select a filled vector shape first');const s={...settings.art};if(s.preset==='library'&&!artLibraryCache.has(s.tip)){artLoadTip(s.tip).then(ok=>toast(ok?'Brush loaded — apply again':'Choose a brush tip')).catch(()=>toast('Unable to load brush tip'));return;}if(s.preset==='image'&&!artTip)return toast('Import a brush tip first');const made=[];for(const [l,it] of pairs){const b=itemBBox(it),w=Math.max(1,b.x1-b.x0),h=Math.max(1,b.y1-b.y0),scale=Math.min(2,1600/Math.max(w,h)),c=mkCanvas(Math.ceil(w*scale),Math.ceil(h*scale)),ctx=c.getContext('2d');ctx.setTransform(scale,0,0,scale,-b.x0*scale,-b.y0*scale);ctx.save();ctx.clip(itemPath(it),it.fr||'nonzero');const color=typeof it.fill==='string'?it.fill:it.fill.s[0][1],r=betaRandom(313),step=Math.max(s.size*.38,Math.sqrt(w*h/1800));const conf={...s,size:Math.max(s.size,step*2.3),flow:Math.min(1,s.flow*.9)};let n=0;for(let y=b.y0;y<=b.y1+step;y+=step)for(let x=b.x0;x<=b.x1+step;x+=step){const a={x:x+(r()-.5)*step,y:y+(r()-.5)*step,p:.8,angle:-.35+(r()-.5)*.4};artStamp(ctx,a,conf,color,r,n++%5);}ctx.restore();made.push([l,it,{id:uid(),t:'image',src:c.toDataURL('image/png'),x:b.x0,y:b.y0,w,h,op:s.op}]);}pushUndo();for(const [l,it,n] of made){l.items.splice(l.items.indexOf(it)+1,0,n);}changed();toast('Paint treatment added above original vector shapes');}
