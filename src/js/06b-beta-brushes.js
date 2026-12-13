// Experimental illustration brushes. Outputs ordinary editable paths, not a new document type.
const BETA_BRUSHES = [['ribbon','Silk ribbon'],['ivy','Golden ivy'],['ember','Ember trail'],['crystal','Crystal growth'],['trim','Engraved trim'],['mist','Ethereal mist']];
settings.beta = {size:44,op:1,preset:'ribbon',density:0.55,variation:0.45,texture:0.18,pressure:0.6};
function betaRandom(seed){let x=seed>>>0;return()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296;};}
function betaSamples(raw,step){
  if(raw.length<2)return [];
  // Two passes of corner cutting preserve endpoints while removing input jitter.
  let p=raw;
  for(let pass=0;pass<2;pass++){const q=[p[0]];for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i];for(const t of [.25,.75])q.push(a.map((v,k)=>v+(b[k]-v)*t));}q.push(p[p.length-1]);p=q;}
  const lengths=[0];for(let i=1;i<p.length;i++)lengths.push(lengths[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
  const total=lengths[lengths.length-1];if(total<.5)return [];
  const n=Math.min(240,Math.max(2,Math.ceil(total/step)));let j=1;
  return Array.from({length:n+1},(_,i)=>{const d=total*i/n;while(j<lengths.length-1&&lengths[j]<d)j++;const a=p[j-1],b=p[j],t=(d-lengths[j-1])/Math.max(.00001,lengths[j]-lengths[j-1]);return {x:lerp(a[0],b[0],t),y:lerp(a[1],b[1],t),p:lerp(a[2],b[2],t),u:i/n};}).map((a,i,arr)=>{const b=arr[Math.max(0,i-1)],c=arr[Math.min(arr.length-1,i+1)];const angle=Math.atan2(c.y-b.y,c.x-b.x);return {...a,angle,nx:-Math.sin(angle),ny:Math.cos(angle)};});
}
function betaGeometry(raw,s,base,seed){
  const size=Math.max(2,s.size),r=betaRandom(seed),out=[],samples=betaSamples(raw,Math.max(2,size*.095));
  if(samples.length<3)return out;
  const dark=shadeColor(base,-.48),mid=shadeColor(base,-.18),light=shadeColor(base,.42),pale=shadeColor(base,.75);
  const tex=s.texture>0?{k:'grain',s:Math.max(8,size*.6),o:s.texture,t:'dark'}:null;
  const add=(p,fill,k=null,texture=false,op=1)=>{if(p.length<6)return;const it={t:'path',sub:[{p:p.map(r2),c:true,s:false,...(k?{k}: {})}],fill,stroke:null,sw:0,op:s.op*op};if(texture&&tex)it.tex=tex;out.push(it);};
  const gradient=(a,b)=>({g:'lin',u:'box',a:[0,0],b:[.8,1],s:[[0,a],[1,b]]});
  const width=a=>size*.5*(1-s.pressure+s.pressure*(.45+.8*a.p))*Math.max(.025,Math.pow(Math.sin(Math.PI*a.u),.55));
  const band=(lo,hi,fill,texture=false,offset=0,op=1)=>{const edge=(a,k)=>{const w=width(a),v=w*(k+offset);return [a.x+a.nx*v,a.y+a.ny*v];};add([...samples.map(a=>edge(a,lo)),...samples.slice().reverse().map(a=>edge(a,hi))].flat(),fill,null,texture,op);};
  const stamp=(a,xy,angle,scale,fill,k=null,texture=false,op=1)=>{const c=Math.cos(angle),d=Math.sin(angle);add(xy.flatMap(([x,y])=>[a.x+(x*c-y*d)*scale,a.y+(x*d+y*c)*scale]),fill,k,texture,op);};
  const step=Math.max(5,size*(1.15-.65*s.density));
  const nodes=betaSamples(raw,step).slice(1,-1).slice(0,95);
  const jitter=()=> (r()-.5)*s.variation;
  if(s.preset==='ribbon'||s.preset==='mist'||s.preset==='ember'){
    if(s.preset==='mist'){band(-1.35,1.35,mid,false,0,.22);band(-1,1,gradient(mid,base),true,0,.52);band(-.65,.18,light,false,0,.28);band(.05,.44,pale,false,0,.22);}
    else {band(-1,1,dark,true);band(-.92,.62,gradient(light,base),true);band(-.92,-.62,light);band(.28,.9,mid);band(-.37,-.23,pale,false,0,.65);}
    if(s.preset==='ember'){nodes.forEach((a,i)=>{const side=i%2?1:-1,ang=a.angle+side*(.95+jitter());const scale=size*(.45+r()*.5);stamp(a,[[0,0],[.15,-.42],[.95,-.7],[.48,-.12],[.72,.23],[.1,.2]],ang,scale,base,'nqnqnn',true);stamp(a,[[.05,0],[.19,-.24],[.65,-.48],[.32,.05]],ang,scale,light,'nqnn');const b={x:a.x+a.nx*side*size*(.7+r()*.7),y:a.y+a.ny*side*size*(.7+r()*.7)};stamp(b,[[0,-.1],[.06,0],[0,.1],[-.06,0]],ang,size,pale);});}
  } else if(s.preset==='ivy'){
    band(-.12,.12,dark);band(-.08,.015,light);
    nodes.forEach((a,i)=>{const side=i%2?1:-1,ang=a.angle+side*(.8+jitter()*.9),scale=size*(.55+r()*.42)*(.5+.5*Math.sin(Math.PI*a.u));const leaf=[[0,0],[.28,-.48],[.72,-.58],[1,-.12],[.73,.33],[.28,.3]];
      stamp(a,leaf,ang,scale,gradient(light,mid),'nqqnqq',true);
      stamp(a,[[0,0],[.42,-.045],[1,-.12],[.73,.33],[.28,.3]],ang,scale,mid,'nq nqq'.replace(/ /g,''));
      stamp(a,[[.08,.01],[.5,-.055],[.9,-.11],[.49,-.012]],ang,scale,pale,'nqnq',false,.8);
      if(i%2===0)stamp(a,[[0,0],[.17,-.3],[.38,-.42],[.18,.025]],a.angle-side*.5,scale,dark,'nqnn');
    });
  } else if(s.preset==='crystal'){
    nodes.forEach((a,i)=>{const side=i%2?1:-1,ang=a.angle+side*(1.2+jitter()),z=size*(.52+r()*.75)*(.55+.45*Math.sin(Math.PI*a.u));
      stamp(a,[[0,-.18],[.52,-.22],[1,-.02],[.69,.25],[0,.19]],ang,z,gradient(light,base),null,true);
      stamp(a,[[0,0],[1,-.02],[.69,.25],[0,.19]],ang,z,dark);
      stamp(a,[[0,-.18],[.52,-.22],[1,-.02],[.51,-.07]],ang,z,pale);
      stamp(a,[[.13,-.12],[.49,-.15],[.8,-.05],[.47,-.1]],ang,z,light);
    });
  } else if(s.preset==='trim'){
    band(-.46,.46,dark,true);band(-.38,.38,gradient(light,mid),true);band(-.31,-.24,pale);band(.24,.31,light);band(-.19,.19,mid);
    nodes.forEach(a=>{const z=size*.38;stamp(a,[[0,-.44],[.55,0],[0,.44],[-.55,0]],a.angle,z,dark);stamp(a,[[0,-.36],[.44,0],[0,.36],[-.44,0]],a.angle,z,light);stamp(a,[[0,-.36],[.44,0],[0,0],[-.44,0]],a.angle,z,pale);});
  }
  return out;
}
TOOLS.beta={
  down(pt){if(!editableLayer())return false;this.raw=[[pt.x,pt.y,pt.p]];this.seed=(Math.random()*4294967296)>>>0;this.config={...settings.beta};this.base=settings.color;this.layer=activeLayer();this.lastPreview=0;},
  move(pt){if(!this.raw)return;const a=this.raw[this.raw.length-1];if(Math.hypot(pt.x-a[0],pt.y-a[1])<Math.max(.6,this.config.size*.025))return;this.raw.push([pt.x,pt.y,pt.p]);if(this.raw.length>1500)this.raw=this.raw.filter((_,i)=>i%2===0);const now=performance.now();if(now-this.lastPreview>45){this.lastPreview=now;liveSet(betaGeometry(this.raw,this.config,this.base,this.seed));requestRender();}},
  up(pt){if(!this.raw)return;this.raw.push([pt.x,pt.y,pt.p]);const items=betaGeometry(this.raw,this.config,this.base,this.seed),layer=this.layer;this.raw=null;live=null;if(items.length&&layer===activeLayer()&&editableLayer()){pushUndo();const gid=uid();for(const it of items){for(const made of addWithSymmetry(it,layer))made.gid=gid;}noteColorUse();changed();}else requestRender();},
  cancel(){this.raw=null;live=null;requestRender();}
};
