/** Held for as long as the page lives: a picture nobody holds is loaded again, and shows up late. */
const held = new Map<string, Promise<HTMLImageElement>>();

/** Resolves once the picture can be painted at once. Never fails: a missing picture must not stop the game. */
export function loadPicture(url: string): Promise<HTMLImageElement> {
  let picture = held.get(url);
  if (!picture) {
    const img = new Image();
    img.src = url;
    picture = img
      .decode()
      .catch(() => held.delete(url)) // the next screen that needs it tries again
      .then(() => img);
    held.set(url, picture);
  }
  return picture;
}
