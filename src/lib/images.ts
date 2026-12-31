/**
 * Photos are redrawn in the browser before upload. That removes everything hidden in the file,
 * including the GPS position phones add, and shrinks large photos so they load quickly.
 */
export const maxImageSide = 2000;
const maxSourceBytes = 40 * 1024 * 1024;

/** Size to draw at: never larger than the original, with the longest side at most `max`. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Returns a clean copy, or null when the file can't be read as an image. PNG stays PNG so logos keep
 * their transparency. Browsers that can't write WebP give a PNG instead. With `jpeg`, the copy is always a
 * JPEG on white, which keeps a large poster small.
 */
export async function cleanImage(file: File, { max = maxImageSide, jpeg = false }: { max?: number; jpeg?: boolean } = {}): Promise<File | null> {
  if (file.size > maxSourceBytes) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height, max);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    if (jpeg) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const type = jpeg ? "image/jpeg" : file.type;
    const blob = await toBlob(canvas, type, type === "image/png" ? undefined : 0.86);
    // Never fall back to the original: it could still hold the location.
    return blob ? new File([blob], "photo", { type: blob.type }) : null;
  } finally {
    bitmap.close();
  }
}
