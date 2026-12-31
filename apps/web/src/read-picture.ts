/** The RGBA pixels of a picture drawn at 48 by 27. Rejects if it cannot be read. */
export async function readPicture(address: string): Promise<Uint8ClampedArray> {
  const picture = new Image();
  // Without this the browser does not let the page read the pixels back.
  picture.crossOrigin = "anonymous";
  picture.src = address;
  await picture.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 48, height: 27 });
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("No canvas to draw on");
  context.drawImage(picture, 0, 0, 48, 27);
  return context.getImageData(0, 0, 48, 27).data;
}
