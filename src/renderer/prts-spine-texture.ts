import { ALPHA_MODES, BaseTexture } from "pixi.js";

/** PRTS Spine PNGs contain premultiplied RGB, even when their 3.8 atlas omits `pma`. */
export async function createPrtsSpineTexture(
  source: Blob,
  size?: { width: number; height: number },
): Promise<BaseTexture> {
  // Browser-default premultiplication would multiply these colors a second time.
  let bitmap = await createImageBitmap(source, { premultiplyAlpha: "none" });
  try {
    if (size && (bitmap.width !== size.width || bitmap.height !== size.height)) {
      const resized = await createImageBitmap(bitmap, {
        resizeWidth: size.width,
        resizeHeight: size.height,
        resizeQuality: "high",
        premultiplyAlpha: "none",
      });
      bitmap.close();
      bitmap = resized;
    }
    return new BaseTexture(bitmap, {
      alphaMode: ALPHA_MODES.PMA,
      resourceOptions: { ownsImageBitmap: true, alphaMode: ALPHA_MODES.PMA },
    });
  } catch (error) {
    bitmap.close();
    throw error;
  }
}
