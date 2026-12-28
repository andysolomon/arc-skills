/** The part a server can import: no files, no process. `png.ts` needs Node and the resvg binary, and `video.ts` ffmpeg. */
export { chartCss, stillCss, type Look } from "./css.ts";
export { idOf, renderFigure, renderGallery, renderPage, renderStoryPage, renderStorySvg, renderSvg, type GalleryChart, type StillOptions } from "./render.ts";
export { isStory, parseStory, type Scene, type StorySpec } from "./story.ts";
export { ChartSourceError, KINDS, parseChart, SHAPES, type ChartSpec, type Kind, type Shape, type Side } from "./spec.ts";
export { SURFACE_NAMES, surfaceOf, type Surface, type SurfaceName } from "./surfaces.ts";
export { THEME_NAMES, THEMES, type Mode, type Palette, type ThemeName } from "./themes.ts";
