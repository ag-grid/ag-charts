import type { CssColor, FontFamilyFull, FontWeight } from './types';

export type AgIcon = AgIconName | AgImageIcon | AgFontIcon;

export interface AgImageIcon {
    /** Draws the icon from an image. */
    type: 'image';
    /** SVG markup of the image. Set either `svg` or `url`, not both. */
    svg?: string;
    /** URL of the image. An image from another origin needs CORS headers when `mask` is on. */
    url?: string;
    /**
     * Whether to draw the image as a single-colour shape in the surrounding text colour, like a built-in icon. Set to `false` to keep the image's own colours.
     *
     * Default: `true`
     */
    mask?: boolean;
}

export interface AgFontIcon {
    /** Draws the icon as a character of a font. */
    type: 'font';
    /** The character, ligature or emoji to draw. */
    content: string;
    /** The font family. A single family name, or an array of names used as fallbacks. */
    family?: FontFamilyFull;
    /** The font weight. */
    weight?: FontWeight;
    /** The colour of the icon. If not set, the icon takes the surrounding text colour. */
    color?: CssColor;
}

export type AgIconName =
    | 'align-center'
    | 'align-left'
    | 'align-right'
    | 'arrow-drawing'
    | 'arrow-down-drawing'
    | 'arrow-up-drawing'
    | 'callout-annotation'
    | 'candlestick-series'
    | 'chevron-filled-down'
    | 'chevron-right'
    | 'close'
    | 'comment-annotation'
    | 'date-range-drawing'
    | 'date-price-range-drawing'
    | 'delete'
    | 'disjoint-channel-drawing'
    | 'drag-handle'
    | 'fill-color'
    | 'line-style-solid'
    | 'line-style-dashed'
    | 'line-style-dotted'
    | 'high-low-series'
    | 'hlc-series'
    | 'hollow-candlestick-series'
    | 'horizontal-line-drawing'
    | 'line-color'
    | 'line-series'
    | 'line-with-markers-series'
    | 'locked'
    | 'magnet'
    | 'measurer-drawing'
    | 'move'
    | 'no-magnet'
    | 'note-annotation'
    | 'ohlc-series'
    | 'pan-end'
    | 'pan-left'
    | 'pan-right'
    | 'pan-start'
    | 'parallel-channel-drawing'
    | 'position-bottom'
    | 'position-center'
    | 'position-top'
    | 'price-label-annotation'
    | 'price-range-drawing'
    | 'reset'
    | 'settings'
    | 'step-line-series'
    | 'text-annotation'
    | 'trend-line-drawing'
    | 'fibonacci-retracement-drawing'
    | 'fibonacci-retracement-trend-based-drawing'
    | 'unlocked'
    | 'vertical-line-drawing'
    | 'zoom-in'
    | 'zoom-out';
