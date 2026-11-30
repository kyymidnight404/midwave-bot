/**
 * Modular local Twibbon frame configuration.
 * Add new frames here with their transparent PNG asset path, canvas dimensions,
 * and the bounding box (`hole`) where the user's photo will be center-cropped and placed.
 */
export const FRAMES = Object.freeze({
  'mixue-crown': {
    name: 'Mixue King Maskot',
    filePath: './assets/frames/mixue-crown.png',
    canvasSize: { width: 1080, height: 1080 },
    hole: {
      x: 345,
      y: 215,
      width: 425,
      height: 365,
    },
  },
});

export default FRAMES;
