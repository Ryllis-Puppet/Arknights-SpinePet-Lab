const canvas=document.querySelector('#portrait-canvas');
const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:false,antialias:true});
const status=document.querySelector('#status');
if(!gl){status.textContent='当前浏览器未启用 WebGL，已显示静态立绘。';}
else init().catch(error=>{status.textContent='动效未加载，已保留静态立绘。';console.error(error);});
async function init(){
 const image=new Image();image.src=document.querySelector('#texture').textContent;await image.decode();
 const vertex=`attribute vec2 uv; varying vec2 tex; uniform float breath;uniform float mode;
 float ellipse(vec2 p,vec2 c,vec2 r){return length((p-c)/r);}
 void main(){vec2 p=vec2(530.,178.)+uv*vec2(220.,358.);vec2 d=vec2(0.);
 if(mode<.5){
  float head=1.-smoothstep(.85,1.2,ellipse(p,vec2(652.,283.),vec2(49.,63.)));
  float hand=1.-smoothstep(.7,1.35,ellipse(p,vec2(589.,319.),vec2(31.,33.)));
  float rigid=1.-smoothstep(.7,1.4,ellipse(p,vec2(739.,432.),vec2(24.,100.)));
  float waist=1.-smoothstep(460.,530.,p.y);
  float chest=exp(-pow((p.x-652.)/83.,2.)-pow((p.y-390.)/78.,2.));
  float protect=(1.-head)*(1.-hand)*(1.-rigid);
  d.y=-2.8*breath*chest*waist*protect-.45*breath*head*(1.-hand);
  d.x=1.35*breath*clamp((p.x-652.)/65.,-1.,1.)*chest*waist*protect;
 }else if(mode<1.5){d=(p-vec2(640.,536.))*vec2(.006,.018)*breath+vec2(0.,-.8*breath);}
 float edge=smoothstep(0.,7.,p.x-530.)*smoothstep(0.,7.,750.-p.x)*smoothstep(0.,7.,536.-p.y);
 if(mode<.5)d*=edge;
 vec2 finalUV=uv+d/vec2(220.,358.);
 gl_Position=vec4(finalUV.x*2.-1.,1.-finalUV.y*2.,0.,1.);tex=uv;}`;
 const fragment='precision mediump float;varying vec2 tex;uniform sampler2D portrait;void main(){gl_FragColor=texture2D(portrait,tex);}';
 const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
 const program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const vertices=[];const cols=44,rows=64;
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){let a=x/cols,b=y/rows,c=(x+1)/cols,d=(y+1)/rows;vertices.push(a,b,c,b,a,d,c,b,c,d,a,d);}
 const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
 const attr=gl.getAttribLocation(program,'uv');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
 const breathLocation=gl.getUniformLocation(program,'breath'),modeLocation=gl.getUniformLocation(program,'mode');
 let mode=0,paused=false,inView=true,frame=0,time=0,last=0;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 function factor(t){const phase=(t%5.2)/5.2;return phase<.42?(1-Math.cos(Math.PI*phase/.42))/2:(1+Math.cos(Math.PI*(phase-.42)/.58))/2;}
 function draw(){gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.uniform1f(breathLocation,reduced.matches||mode===2?0:factor(time));gl.uniform1f(modeLocation,mode);gl.drawArrays(gl.TRIANGLES,0,vertices.length/2);canvas.dataset.breath=factor(time).toFixed(4);canvas.dataset.mode=String(mode);}
 function tick(now){frame=0;if(last)time+=Math.min((now-last)/1000,.08);last=now;draw();if(!paused&&!document.hidden&&inView&&!reduced.matches&&mode!==2)frame=requestAnimationFrame(tick);}
 function sync(){if(frame)cancelAnimationFrame(frame);frame=0;last=0;draw();if(!paused&&!document.hidden&&inView&&!reduced.matches&&mode!==2)frame=requestAnimationFrame(tick);}
 document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>{mode=Number(button.dataset.mode);time=0;document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));sync();}));
 document.querySelector('#pause').addEventListener('click',event=>{paused=!paused;event.currentTarget.textContent=paused?'继续播放':'暂停播放';event.currentTarget.setAttribute('aria-pressed',String(paused));sync();});
 document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync);new IntersectionObserver(entries=>{inView=entries[0].isIntersecting;sync();}).observe(canvas);
 draw();document.querySelector('#scene').classList.add('mesh-ready');canvas.dataset.ready='true';status.textContent='R19 · 缪尔赛思局部呼吸 / 5.2 秒一轮';sync();
}
