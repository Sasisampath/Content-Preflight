// Read the same sRGB tokens for both renderers once, outside the frame loop.
const css = getComputedStyle(document.documentElement);
const token = name => css.getPropertyValue('--' + name).trim();
export const spectrum = ['accent', 'magenta', 'violet', 'cyan'].map(token);
export const background = token('bg-0');
export const verified = token('ok');
