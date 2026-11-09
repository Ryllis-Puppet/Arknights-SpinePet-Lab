import { Application, Sprite, Texture } from "pixi.js";
import { createPrtsSpineTexture } from "../../../src/renderer/prts-spine-texture";

// PNG stores the already-premultiplied RGBA (100,50,25,128), not a browser-painted canvas.
const png="iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGNIMZJsAGEGGAMAKjgEvaQXeDcAAAAASUVORK5CYII=";
Object.assign(window,{verifyTextureAlpha:async()=>{
  const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0)),results=[];
  for(const size of [2,8])for(const background of [0xffffff,0xdedbd4,0x000000]){
    const app=new Application({width:16,height:16,backgroundColor:background,antialias:false,resolution:1});
    app.stop();
    const base=await createPrtsSpineTexture(new Blob([bytes],{type:"image/png"}),{width:size,height:size});
    const sprite=new Sprite(new Texture(base));sprite.width=16;sprite.height=16;
    // Fade and opaque display both use premultiplied input.
    sprite.alpha=background===0 ? .5 : 1;
    app.stage.addChild(sprite);app.render();
    const pixels=app.renderer.extract.pixels(),at=(8*16+8)*4;
    const actual=[pixels[at],pixels[at+1],pixels[at+2],pixels[at+3]];
    const bg=[background>>16&255,background>>8&255,background&255];
    const expected=[100,50,25].map((channel,i)=>channel*sprite.alpha+bg[i]!*(1-128/255*sprite.alpha));
    const passed=actual[3]===255&&expected.every((channel,i)=>Math.abs(channel-actual[i]!)<=2);
    results.push({size,background,alpha:sprite.alpha,actual,expected,passed});
    app.destroy(true,{children:true,texture:true,baseTexture:true});
  }
  return results;
}});
