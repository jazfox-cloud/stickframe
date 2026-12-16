// Real canvas text measurement for Node-side QA, identical to what the
// renderer draws with (same fonts, same ctx.measureText). Returns
// {measure, captionMeasure} bound to a theme's display/subtitle fonts,
// or nulls when @napi-rs/canvas is unavailable (QA then falls back to
// its proportional approximation and says so in the run log).

export async function canvasMeasures(theme) {
  try {
    const { createCanvas } = await import('@napi-rs/canvas');
    const { registerFonts } = await import('./fonts.mjs');
    registerFonts();
    const ctx = createCanvas(16, 16).getContext('2d');
    const bind = (family) => (text, size) => {
      ctx.font = `${size}px ${family}`;
      return ctx.measureText(String(text)).width;
    };
    return {
      measure: bind(theme.fontDisplay),
      captionMeasure: bind(theme.fontSub),
      source: `canvas measureText (${theme.fontDisplay}/${theme.fontSub})`,
    };
  } catch (e) {
    return { measure: undefined, captionMeasure: undefined, source: `approximation (canvas unavailable: ${e.message})` };
  }
}
