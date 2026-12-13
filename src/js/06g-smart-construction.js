// Smart construction beta. One gesture creates a grouped, editable illustration component.
// Geometry is in local object coordinates, then mapped to the user's gesture.
const SC_TYPES=[['blade','Blade'],['shield','Shield'],['grip','Wrapped grip'],['ribbon','Ribbon'],['fabric','Fabric']];
const SC_VARIANTS={blade:[['long','Longsword'],['leaf','Leaf blade'],['dagger','Dagger'],['broken','Chipped blade']],shield:[['heater','Heater'],['round','Round'],['kite','Kite'],['mirror','Sunburst mirror']],grip:[['wrap','Leather wrap'],['wood','Carved wood'],['cord','Cord wrap']],ribbon:[['silk','Silk'],['magic','Magic']],fabric:[['cloak','Cloak'],['banner','Banner']]};
const SC_DEFAULT={blade:{size:48,variant:'long',material:'steel'},shield:{size:125,variant:'heater',material:'steel'},grip:{size:25,variant:'wrap',material:'leather'},ribbon:{size:48,variant:'silk',material:'fabric'},fabric:{size:115,variant:'cloak',material:'fabric'}};
settings.smart={type:'blade',...SC_DEFAULT.blade,op:1,ornament:true,finish:true,remember:{}};
function scSwitch(type){const s=settings.smart;s.remember={...s.remember,[s.type]:{size:s.size,variant:s.variant,material:s.material,ornament:s.ornament,finish:s.finish}};Object.assign(s,SC_DEFAULT[type],s.remember[type]||{ornament:true,finish:true},{type});saveSettings();buildOptions();syncSliders();}
function scGeometry(raw,s,a,base,seed){
 if(raw.length<2)return [];
 const first=raw[0],last=raw[raw.length-1],dx=last[0]-first[0],dy=last[1]-first[1],L=Math.hypot(dx,dy);
 const curved=s.type==='ribbon'||s.type==='fabric';if(!curved&&L<6)return [];
 const size=clamp(s.size,2,240),r=betaRandom(seed),out=[];
 const direction={...a,material:s.material},spec=adSpec(direction,base),cols=spec.c;
 const dark=cols[0],mid=cols[1],light=cols[2],deep=shadeColor(dark,-.35),shine=shadeColor(light,.32);
 const lightAngle=a.light*Math.PI/180,ux=L>0?dx/L:1,uy=L>0?dy/L:0,nx=-uy,ny=ux;
 const lit=nx*Math.cos(lightAngle)+ny*Math.sin(lightAngle)<0?1:-1;
 const grad=(stops,aa=[0,0],bb=[1,1])=>({g:'lin',u:'box',a:aa,b:bb,s:stops});
 const local=(x,y)=>[first[0]+ux*x+nx*y,first[1]+uy*x+ny*y];
 const pth=(p,fill,{k=null,localCoords=true,texture=false,surface=false,stroke=null,sw=0,op=1}={})=>{
   const pts=localCoords?p.map(q=>local(...q)):p;
   if(pts.length<3)return;
   const it={t:'path',sub:[{p:pts.flat().map(r2),c:true,s:false,...(k?{k}:{})}],fill,stroke,sw,op:s.op*op};
   if(texture&&a.grain>0)it.tex=[{k:'grain',s:Math.max(8,size*.55),o:a.grain*.25,t:'dark'},{k:'stipple',s:Math.max(12,size*.8),o:a.grain*.10,t:'light'}];
   out.push({it,surface});
 };
 const line=(p,col,sw,op=1,k=null)=>{out.push({it:{t:'path',sub:[{p:p.map(q=>local(...q)).flat().map(r2),c:false,s:false,...(k?{k}:{})}],fill:null,stroke:col,sw,op:s.op*op}});};
 const ellipse=(x,y,rx,ry,col,texture=false)=>{const p=[];for(let i=0;i<20;i++){const t=i*Math.PI/10;p.push([x+Math.cos(t)*rx,y+Math.sin(t)*ry]);}pth(p,col,{texture});};
 if(s.type==='blade'){
   const w=Math.min(size*.5,L*.32),tip=s.variant==='dagger'?.65:s.variant==='leaf'?.73:.78;
   const profile=s.variant==='leaf'?[[0,.58],[.16,.73],[.38,1],[.59,.88],[.76,.55],[1,0]]:s.variant==='dagger'?[[0,.78],[.16,1],[.55,.82],[.72,.55],[1,0]]:[[0,.88],[.09,1],[.7,.78],[tip,.65],[1,0]];
   const edge=(side,inner=1)=>profile.map(([u,v],i)=>[L*u,side*w*v*inner]);
   const pos=edge(1),neg=edge(-1);
   const chipped=s.variant==='broken'||a.wear>.5;
   if(chipped){const side=lit===1?neg:pos;const j=side.length-2,pt=side[j],prev=side[j-1],x=lerp(prev[0],pt[0],.58),y=lerp(prev[1],pt[1],.58);side.splice(j,0,[x-2,y],[x,y*.73],[x+Math.max(2,w*.17),y]);}
   pth([...pos,...neg.slice(0,-1).reverse()],deep,{texture:true,surface:true});
   const core=profile.map(([u,v])=>[L*u,w*v*.66]);
   pth([...pos,...core.slice(0,-1).reverse()],lit===1?light:dark,{texture:true});
   const coreN=core.map(([x,y])=>[x,-y]);
   pth([...neg,...coreN.slice(0,-1).reverse()],lit===-1?light:dark,{texture:true});
   pth([[0,0],...core,[L,0]],grad([[0,mid],[.38,dark],[.64,mid],[1,light]], [0,0],[1,1]),{texture:true,surface:true});
   pth([[0,0],...coreN,[L,0]],grad([[0,light],[.3,mid],[.72,light],[1,mid]], [0,0],[1,1]),{texture:true});
   const outer=lit===1?pos:neg;
   line(outer,shine,Math.max(.65,w*.045),.85);
   line([[L*.07,0],[L*.85,0],[L,0]],deep,Math.max(.6,w*.045),.55);
   if(s.ornament&&L>30){
     const f=w*.14,lo=L*.1,hi=L*.69;
     pth([[lo,-f*.6],[lo+w*.25,-f],[hi,-f*.5],[hi+w*.22,0],[hi,f*.5],[lo+w*.25,f],[lo,f*.6]],dark,{k:'nnnnnnn'});
     line([[lo+w*.28,f*.55],[hi,f*.24]],light,Math.max(.6,w*.025),.7);
     const count=Math.min(8,Math.floor(L/(w*2.8)));
     for(let i=0;i<count;i++){const x=L*.18+i*L*.42/Math.max(1,count);line([[x-w*.075,-f*.35],[x,0],[x+w*.075,-f*.35]],light,Math.max(.5,w*.025),.65);}
   }
   for(let i=0;i<Math.round(a.wear*10);i++){const u=.12+r()*.58,ww=w*.42*(1-u*.45),y=(r()-.5)*ww,x=L*u,len=Math.min(L*.07,w*(.15+r()*.4));line([[x,y],[x+len,y+len*.12]],deep,Math.max(.45,w*.025),.48);line([[x,y+.9],[x+len,y+len*.12+.9]],shine,.6,.5);}
 }else if(s.type==='shield'){
   const w=Math.min(size*.5,L*.85);
   if(s.variant==='mirror'){
     const rim=[ [0,0],[L*.19,-w],[L*.52,-w*.89],[L*.76,-w*.57],[L,0],[L*.76,w*.57],[L*.52,w*.89],[L*.19,w] ];
     const center=L*.47,inset=f=>rim.map(([x,y])=>[center+(x-center)*f,y*f]);
     const gold=['#5f3929','#b3864e','#f3d8a0'];
     pth(rim,deep,{texture:true});
     pth(inset(.975),grad([[0,gold[2]],[.32,gold[1]],[.68,gold[0]],[1,gold[1]]]),{texture:true,surface:true});
     pth(inset(.86),deep);
     const inner=inset(.825),origin=[L*.45,0];
     const facet=[ '#93a4a5','#596f77','#34434e','#56666c','#242e3b','#4a5866','#bac5bb','#e1d7bb'];
     for(let i=0;i<inner.length;i++){const j=(i+1)%inner.length;const a0=inner[i],b0=inner[j],q=facet[i];pth([origin,a0,b0],grad([[0,shadeColor(q,.22)],[.5,q],[1,shadeColor(q,-.24)]]),{texture:true,surface:false});}
     for(let i=0;i<inner.length;i++){const q=inner[i];line([origin,q],i===0||i===7?'#ece2c9':'#303943',Math.max(.5,w*.011),.75);}
     if(s.ornament){
       const cx=L*.45,rad=Math.min(w*.29,L*.13);
       for(let i=0;i<12;i++){const angle=i*Math.PI/6,wide=.14,far=rad*(i%3===0?2.48:i%2===0?1.95:1.55);const p=(r,t)=>[cx+Math.cos(t)*r,Math.sin(t)*r];
         pth([p(rad*.64,angle-wide),p(far,angle),p(rad*.64,angle+wide)],i%2?gold[1]:gold[2],{op:.95});}
       ellipse(cx,0,rad*1.04,rad*1.04,gold[0],true);
       ellipse(cx,0,rad*.95,rad*.95,grad([[0,'#fff1c6'],[.43,'#e5b878'],[1,'#8a5638']]),true);
       ellipse(cx-rad*.16,-rad*.16,rad*.50,rad*.5,'#f3d8a0');
       const rivets=inset(.916);
       for(let i=0;i<rivets.length;i++){const a0=rivets[i],b0=rivets[(i+1)%rivets.length],x=lerp(a0[0],b0[0],.5),y=lerp(a0[1],b0[1],.5),rr=Math.max(1.5,Math.min(3.6,w*.034));ellipse(x,y,rr,rr,gold[0]);ellipse(x-rr*.2,y-rr*.2,rr*.58,rr*.58,gold[2]);}
     }
     return out;
   }
   let outer,k;
   if(s.variant==='round'){outer=[[0,0],[0,-w*.55],[L*.22,-w],[L*.5,-w],[L*.78,-w],[L,-w*.55],[L,0],[L,w*.55],[L*.78,w],[L*.5,w],[L*.22,w],[0,w*.55]];k='nccnccnccncc';}
   else if(s.variant==='kite'){outer=[[0,0],[L*.11,-w*.7],[L*.25,-w],[L*.48,-w*.86],[L*.82,-w*.27],[L,0],[L*.82,w*.27],[L*.48,w*.86],[L*.25,w],[L*.11,w*.7]];k='nqnnqnqnnq';}
   else {outer=[[0,-w],[0,w],[L*.46,w*.93],[L*.78,w*.62],[L,0],[L*.78,-w*.62],[L*.46,-w*.93]];k='nnnqnqn';}
   const inset=f=>outer.map(([x,y])=>[L*.46+(x-L*.46)*f,y*f]);
   pth(outer,deep,{k,texture:true});
   pth(inset(.965),grad([[0,light],[.4,mid],[1,dark]]),{k,texture:true,surface:true});
   pth(inset(.83),deep,{k});
   pth(inset(.79),grad([[0,mid],[.35,light],[1,dark]]),{k,texture:true,surface:true});
   // centre ridge, sculpted as two curved faces within the shield.
   pth([[L*.14,0],[L*.43,-w*.16],[L*.81,0],[L*.43,w*.16]],grad([[0,light],[.5,mid],[1,dark]]),{k:'nqnq',op:.7});
   if(s.ornament){const cx=L*.43;ellipse(cx,0,Math.min(L*.115,w*.26),w*.28,deep,true);ellipse(cx,0,Math.min(L*.098,w*.22),w*.235,light,true);ellipse(cx,0,Math.min(L*.065,w*.14),w*.15,mid,true);
     const rivets=s.variant==='round'?Array.from({length:10},(_,i)=>[L*.5+L*.43*Math.cos(i*Math.PI/5),w*.87*Math.sin(i*Math.PI/5)]):s.variant==='kite'?[[L*.12,-w*.48],[L*.12,w*.48],[L*.29,-w*.85],[L*.29,w*.85],[L*.56,-w*.6],[L*.56,w*.6],[L*.89,0]]:[[L*.07,-w*.88],[L*.07,w*.88],[L*.38,-w*.84],[L*.38,w*.84],[L*.68,-w*.49],[L*.68,w*.49],[L*.91,0]];
     for(const [x,y] of rivets){const rr=Math.min(4,w*.065);ellipse(x,y,rr*1.12,rr*1.12,dark);ellipse(x-rr*.16,y-rr*.16,rr*.72,rr*.72,light);}}
 }else if(s.type==='grip'){
   const w=Math.min(size*.5,L*.3),cap=Math.min(L*.11,w*.75);
   const shell=[[0,-w*.9],[L*.08,-w],[L*.5,-w*.86],[L*.92,-w],[L,-w*.9],[L,w*.9],[L*.92,w],[L*.5,w*.86],[L*.08,w],[0,w*.9]];
   pth(shell,deep,{k:'nnqnnnnqnn',texture:true});
   pth(shell.map(([x,y])=>[x,y*.94]),grad([[0,light],[.38,mid],[1,dark]],[0,0],[0,1]),{k:'nnqnnnnqnn',texture:true,surface:true});
   const n=Math.min(38,Math.max(2,Math.round((L-cap*2)/(w*(s.variant==='cord'?.5:1.05))))),step=(L-cap*2)/n;
   if(s.variant!=='wood')for(let i=0;i<n;i++){const x=cap+i*step,ww=w*(.9-.09*Math.sin(Math.PI*(i+.5)/n)),d=step*.28;
     pth([[x,-ww],[x+step*.8,-ww],[x+step*.8+d,ww],[x+d,ww]],grad([[0,light],[.23,mid],[.83,dark],[1,deep]]),{texture:true});
     line([[x+step*.11,-ww*.94],[x+d+step*.11,ww*.94]],light,Math.max(.55,w*.045),.72);}
   else for(let i=0;i<7;i++){const y=(i-3)*w*.22;line([[cap,y],[L*.28,y-w*.06],[L*.67,y+w*.05],[L-cap,y]],dark,Math.max(.4,w*.035),.6,'nqqn');}
   if(s.ornament)for(const x of [0,L-cap]){pth([[x,-w],[x+cap,-w*1.02],[x+cap,w*1.02],[x,w]],grad([[0,'#f0d19a'],[.3,'#b68a54'],[.7,'#664331'],[1,'#d6a875']]),{texture:true});line([[x+cap*.14,-w],[x+cap*.14,w]],'#eac88c',Math.max(.5,w*.045));}
 }else if(curved){
   const samples=betaSamples(raw,Math.max(2,size*.065));if(samples.length<3)return [];
   const total=samples.slice(1).reduce((sum,q,i)=>sum+Math.hypot(q.x-samples[i].x,q.y-samples[i].y),0);if(total<6)return [];
   const width=q=>size*.5*(s.type==='fabric'?(s.variant==='banner'?.82:.42+.58*Math.sin(Math.PI*q.u*.82)):Math.max(.03,Math.pow(Math.sin(Math.PI*q.u),.6)))*(.7+.3*q.p);
   const edge=(q,f)=>{const w=width(q),bend=s.type==='ribbon'?Math.sin(q.u*Math.PI*3)*.12:Math.sin(q.u*Math.PI*2)*.07;return [q.x+q.nx*w*(f+bend),q.y+q.ny*w*(f+bend)];};
   const band=(lo,hi,col,texture=false,surface=false)=>pth([...samples.map(q=>edge(q,lo)),...samples.slice().reverse().map(q=>edge(q,hi))],col,{localCoords:false,texture,surface});
   band(-1,1,dark,true,true);
   const folds=s.type==='fabric'?5:3;
   for(let i=0;i<folds;i++){const lo=-.96+i*1.92/folds,hi=lo+1.92/folds;band(lo,hi,grad([[0,i%2?mid:light],[.45,mid],[1,i%2?dark:mid]]),true);}
   band(-.92,-.81,light);band(.75,.94,dark);
   // narrow highlights that wander along the fabric instead of parallel stripes.
   for(let j=0;j<(s.type==='fabric'?3:2);j++){const lo=-.65+j*.55;const f=q=>lo+.11*Math.sin(q.u*Math.PI*3+j);pth([...samples.map(q=>edge(q,f(q))),...samples.slice().reverse().map(q=>edge(q,f(q)+.05*Math.sin(Math.PI*q.u)))],light,{localCoords:false,op:.64});}
   if(s.ornament&&s.variant==='magic')for(const q of betaSamples(raw,Math.max(11,size*.65)).slice(1,-1)){const k=size*(.03+r()*.055),side=r()<.5?-1:1,x=q.x+q.nx*size*side*(.6+r()*.5),y=q.y+q.ny*size*side*(.6+r()*.5);pth([[x-k,y],[x,y-k*1.5],[x+k,y],[x,y+k*1.5]],shine,{localCoords:false,op:.8});}
 }
 return out;
}
TOOLS.smart={
 down(pt){if(!editableLayer())return false;this.raw=[[pt.x,pt.y,pt.p]];this.config={...settings.smart};this.direction=adState();this.base=settings.color;this.seed=(Math.random()*4294967296)>>>0;this.layer=activeLayer();this.last=0;},
 move(pt){if(!this.raw)return;const p=[pt.x,pt.y,pt.p];if(this.config.type==='ribbon'||this.config.type==='fabric'){const a=this.raw[this.raw.length-1];if(Math.hypot(p[0]-a[0],p[1]-a[1])<.8)return;this.raw.push(p);if(this.raw.length>1000)this.raw=this.raw.filter((_,i)=>i%2===0);}else{const q=snapOn()?snapPoint(pt.x,pt.y):p;this.raw=[this.raw[0],[q[0],q[1],pt.p]];}if(performance.now()-this.last>35){this.last=performance.now();liveSet(scGeometry(this.raw,this.config,this.direction,this.base,this.seed).map(x=>x.it));requestRender();}},
 up(pt){if(!this.raw)return;const q=snapOn()&&!['ribbon','fabric'].includes(this.config.type)?snapPoint(pt.x,pt.y):[pt.x,pt.y];this.raw.push([q[0],q[1],pt.p]);const s=this.config,a=this.direction,base=this.base,L=this.layer;const parts=scGeometry(this.raw,s,a,base,this.seed);this.raw=null;live=null;if(!parts.length||L!==activeLayer()||!editableLayer()){requestRender();return;}const items=[];for(const {it,surface} of parts){items.push(it);if(surface&&s.finish&&(a.detail>0||a.wear>0||a.rough>0)){try{const o=adSurface(it,{...a,material:s.material},base);if(o)items.push(o);}catch(e){console.warn('Smart surface skipped',e);}}}pushUndo();for(const m of symMatrices()){const gid=uid();for(const it of items){const n=isIdentity(m)?{...it,id:uid()}:transformItem(it,m);n.gid=gid;L.items.push(n);}}noteColorUse();changed();},
 cancel(){this.raw=null;live=null;requestRender();}
};
