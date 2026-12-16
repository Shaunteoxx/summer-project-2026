export const FPS = 30;

// The Buddy is drawn this many times a second; a drawing holds over the frames
// from the first to the next.
export const DRAWINGS = 12;
// The first drawing that starts on or after a frame.
export const drawingFrom = (frame, fps) => Math.ceil((frame * DRAWINGS) / fps - 1e-6);
// The first video frame of a drawing.
export const frameOfDrawing = (drawing, fps) => Math.ceil((drawing * fps) / DRAWINGS - 1e-6);
