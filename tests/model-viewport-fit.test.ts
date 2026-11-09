import {expect,it} from 'vitest';
import {modelViewportFit,containRenderedPose, renderedModelInsideViewport} from '../src/main/model-viewport-fit.js';
import { PRODUCTION_SCALE, SUPPORTED_USER_SCALES } from '../src/main/scale-model.js';
it('fits wide, tall and offset models at every user scale without role-specific rules',()=>{
  for(const bounds of [{x:-731,y:-458,width:1462,height:458},{x:-50,y:-2500,width:100,height:2500},{x:1000,y:100,width:500,height:700}]){
    const fit=modelViewportFit(bounds,[bounds],{width:600,height:650},24);
    expect(fit).toBeGreaterThan(0);expect(fit).toBeLessThanOrEqual(1);
    for(const userScale of [.75,1,1.25]){
      const scale=.5*fit*userScale;
      const rendered={x:300-bounds.width*scale/2,y:626-bounds.height*scale,width:bounds.width*scale,height:bounds.height*scale};
      const offset=containRenderedPose(rendered,{width:600,height:650},24);
      expect(rendered.x+offset.x).toBeGreaterThanOrEqual(24-1e-6);
      expect(rendered.y+offset.y).toBeGreaterThanOrEqual(24-1e-6);
      expect(rendered.x+offset.x+rendered.width).toBeLessThanOrEqual(576+1e-6);
      expect(rendered.y+offset.y+rendered.height).toBeLessThanOrEqual(626+1e-6);
    }
  }
});
it('contains varied animation envelopes, both facings and all sizes with a stable model scale', () => {
  let seed = 417;
  const random = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const viewport = { width: 600, height: 650 };
  for (let sample = 0; sample < 300; sample++) {
    const poses = Array.from({ length: 5 }, () => ({
      x: random() * 4000 - 2000, y: random() * 4000 - 2000,
      width: 10 + random() * 4000, height: 10 + random() * 4000,
    }));
    const relax = poses[0]!;
    const fit = modelViewportFit(relax, poses, viewport, 24);
    for (const userScale of SUPPORTED_USER_SCALES) {
      const scale = PRODUCTION_SCALE * (userScale * fit);
      for (const facing of [-1, 1]) for (const pose of poses) {
        const x1 = 300 + (pose.x - relax.x - relax.width / 2) * scale * facing;
        const x2 = x1 + pose.width * scale * facing;
        const rendered = {
          x: Math.min(x1, x2), y: 626 + (pose.y - relax.y - relax.height) * scale,
          width: pose.width * scale, height: pose.height * scale,
        };
        const correction = containRenderedPose(rendered, viewport, 24);
        expect(rendered.x + correction.x).toBeGreaterThanOrEqual(24 - 1e-6);
        expect(rendered.y + correction.y).toBeGreaterThanOrEqual(24 - 1e-6);
        expect(rendered.x + correction.x + rendered.width).toBeLessThanOrEqual(576 + 1e-6);
        expect(rendered.y + correction.y + rendered.height).toBeLessThanOrEqual(626 + 1e-6);
      }
    }
  }
});
it('keeps an in-bounds pose unchanged, corrects overflow and rejects fitting invalid assets by translation', () => {
  const viewport = { width: 600, height: 650 };
  expect(containRenderedPose({ x: 100, y: 100, width: 300, height: 400 }, viewport, 24)).toEqual({ x: 0, y: 0 });
  expect(containRenderedPose({ x: -20, y: 500, width: 300, height: 400 }, viewport, 24)).toEqual({ x: 44, y: -274 });
  expect(() => containRenderedPose({ x: -20, y: 0, width: 731, height: 200 }, viewport, 24)).toThrow();
  expect(() => modelViewportFit({ x: NaN, y: 0, width: 20, height: 20 }, [], viewport, 24)).toThrow();
});
it('lets animation sway use reserved ground padding without shifting the desktop anchor', () => {
  const viewport = { width: 600, height: 650 };
  const movingPose = { x: 25, y: 442, width: 550, height: 185 };
  expect(containRenderedPose(movingPose, viewport, 1)).toEqual({ x: 0, y: 0 });
  const overflowingPose = { ...movingPose, y: 500 };
  const correction = containRenderedPose(overflowingPose, viewport, 1);
  expect(overflowingPose.y + correction.y + overflowingPose.height).toBe(649);
});
it('accepts real idle sway inside the window but still rejects clipped or invalid models', () => {
  const viewport={width:600,height:650};
  expect(renderedModelInsideViewport({x:204.7525,y:400.4595,width:197.8955,height:227.9228},viewport)).toBe(true);
  expect(renderedModelInsideViewport({x:-65.72,y:398.48,width:731.45,height:228.85},viewport)).toBe(false);
  expect(renderedModelInsideViewport({x:10,y:630,width:100,height:30},viewport)).toBe(false);
  expect(renderedModelInsideViewport({x:NaN,y:0,width:10,height:10},viewport)).toBe(false);
});
it('retains baseline size for models that already fit and accounts for asymmetric poses',()=>{
  const relax={x:-100,y:-400,width:200,height:400};
  expect(modelViewportFit(relax,[relax],{width:600,height:650},24)).toBe(1);
  expect(modelViewportFit(relax,[relax,{x:-100,y:-400,width:2000,height:400}],{width:600,height:650},24)).toBeLessThan(1);
  expect(()=>modelViewportFit(relax,[{...relax,width:Infinity}],{width:600,height:650},24)).toThrow();
});
