// Where the app's screen sits on the 1080×1920 canvas. A clip pixel (x, y) in a
// shot manifest lands at (SCREEN.x + x * k, SCREEN.y + y * k), with
// k = SCREEN.width / the manifest's width.
//
// The frame stays clear of the top and bottom of the canvas and of the right-hand
// column, where TikTok puts its own buttons and text.
const HEIGHT = 1292;
const WIDTH = Math.round((HEIGHT * 390) / 844);

export const BEZEL = 14;
export const SCREEN = { x: Math.round((1080 - WIDTH) / 2), y: 234, width: WIDTH, height: HEIGHT, radius: 72 };
