/** Cuts the middle square out of a picture and makes it small enough for a profile photo. */
export async function squarePhoto(file: Blob, side = 256, crop = {zoom:1,x:50,y:50}): Promise<Blob> {
  const picture = await createImageBitmap(file);
  const cut = Math.min(picture.width, picture.height) / crop.zoom;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, side, side);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, (picture.width - cut) * crop.x / 100, (picture.height - cut) * crop.y / 100, cut, cut, 0, 0, side, side);
  picture.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((photo) => (photo ? resolve(photo) : reject(new Error("cannot encode"))), "image/jpeg", 0.9),
  );
}
