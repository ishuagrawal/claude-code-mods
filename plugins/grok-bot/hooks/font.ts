// San Francisco's advance widths (in em), read from macOS's own /System/Library/Fonts/SFNS.ttf
// at the optical sizes the embed uses: 20 px (a post's text) and 15 px (a quoted post's).
// The embed's -apple-system font is this one on a Mac, so a post's line count can be worked out exactly.
// Off a Mac it draws in Arial instead (ARIAL_FACE below), whose widths are known just as well.

export type Widths = { ascii: readonly number[]; extra: Readonly<Record<string, number>> }

export const SF_BODY20: Widths = { ascii: [0.2632, 0.3003, 0.46, 0.624, 0.624, 0.8975, 0.7012, 0.2866, 0.3677, 0.3677, 0.4546, 0.624, 0.2773, 0.4614, 0.2773, 0.2988, 0.6245, 0.459, 0.5947, 0.6187, 0.6343, 0.6104, 0.6323, 0.564, 0.6294, 0.6323, 0.2773, 0.2773, 0.624, 0.624, 0.624, 0.5073, 0.9077, 0.6646, 0.6445, 0.709, 0.7153, 0.5854, 0.5615, 0.7373, 0.7319, 0.2573, 0.5278, 0.645, 0.5576, 0.8638, 0.7319, 0.7622, 0.6216, 0.7622, 0.6406, 0.627, 0.6211, 0.7275, 0.6636, 0.9575, 0.6685, 0.645, 0.6509, 0.3677, 0.2988, 0.3677, 0.624, 0.5703, 0.5, 0.54, 0.6001, 0.5459, 0.6001, 0.5571, 0.3481, 0.5952, 0.5767, 0.2373, 0.2368, 0.5293, 0.2412, 0.8545, 0.5703, 0.5767, 0.5957, 0.5952, 0.3638, 0.5098, 0.3486, 0.5703, 0.5278, 0.7603, 0.5112, 0.5298, 0.522, 0.3677, 0.2485, 0.3677, 0.624], extra: {"’": 0.2773, "‘": 0.2773, "“": 0.4365, "”": 0.4365, "…": 0.7544, "—": 0.8638, "–": 0.5703, "·": 0.2773, "•": 0.4614, "€": 0.624, "£": 0.624} }
export const SF_QUOTE15: Widths = { ascii: [0.2812, 0.311, 0.4775, 0.6299, 0.6299, 0.9253, 0.7114, 0.2969, 0.3818, 0.3818, 0.4717, 0.6299, 0.2969, 0.4717, 0.2969, 0.3047, 0.6299, 0.4639, 0.6035, 0.627, 0.6436, 0.6182, 0.6367, 0.5693, 0.6387, 0.6367, 0.2969, 0.2969, 0.6299, 0.6299, 0.6299, 0.5127, 0.918, 0.6738, 0.6572, 0.7158, 0.7266, 0.5957, 0.5723, 0.7466, 0.7422, 0.2676, 0.5381, 0.6587, 0.5679, 0.874, 0.7422, 0.7715, 0.6353, 0.7715, 0.6533, 0.6372, 0.6338, 0.7373, 0.6738, 0.9678, 0.6787, 0.6553, 0.6616, 0.3818, 0.3047, 0.3818, 0.6299, 0.5835, 0.5, 0.5518, 0.6143, 0.5596, 0.6143, 0.5713, 0.3618, 0.6094, 0.5884, 0.2471, 0.2466, 0.543, 0.2529, 0.8701, 0.5835, 0.5908, 0.6104, 0.6094, 0.3809, 0.5234, 0.3633, 0.5835, 0.542, 0.7744, 0.5244, 0.543, 0.5391, 0.3818, 0.2588, 0.3818, 0.6299], extra: {"’": 0.2969, "‘": 0.2969, "“": 0.459, "”": 0.459, "…": 0.8047, "—": 0.874, "–": 0.5835, "·": 0.2969, "•": 0.4717, "€": 0.6299, "£": 0.6299} }

/**
 * What Chrome draws San Francisco tighter by, per character, at these sizes
 * (Apple's tracking for the system font): measured in Chromium against the
 * widths above, the least tight of each set kept, so a line never looks to fit
 * when it won't. px per character, by font size.
 */
export const SF_TRACKING: Readonly<Record<number, number>> = { 20: -0.44, 15: -0.25 }

/**
 * Arial's advance widths (in em), read from macOS's /System/Library/Fonts/Supplemental/Arial.ttf.
 * Off a Mac the embed draws in Arial: Windows has it, and Linux's Liberation Sans and Arimo
 * are made to Arial's widths, so one table serves every size and every system but macOS.
 */
export const ARIAL: Widths = { ascii: [0.2778, 0.2778, 0.355, 0.5562, 0.5562, 0.8892, 0.667, 0.1909, 0.333, 0.333, 0.3892, 0.584, 0.2778, 0.333, 0.2778, 0.2778, 0.5562, 0.5562, 0.5562, 0.5562, 0.5562, 0.5562, 0.5562, 0.5562, 0.5562, 0.5562, 0.2778, 0.2778, 0.584, 0.584, 0.584, 0.5562, 1.0151, 0.667, 0.667, 0.7222, 0.7222, 0.667, 0.6108, 0.7778, 0.7222, 0.2778, 0.5, 0.667, 0.5562, 0.833, 0.7222, 0.7778, 0.667, 0.7778, 0.7222, 0.667, 0.6108, 0.7222, 0.667, 0.9438, 0.667, 0.667, 0.6108, 0.2778, 0.2778, 0.2778, 0.4692, 0.5562, 0.333, 0.5562, 0.5562, 0.5, 0.5562, 0.5562, 0.2778, 0.5562, 0.5562, 0.2222, 0.2222, 0.5, 0.2222, 0.833, 0.5562, 0.5562, 0.5562, 0.5562, 0.333, 0.5, 0.2778, 0.5562, 0.5, 0.7222, 0.5, 0.5, 0.5, 0.334, 0.2598, 0.334, 0.584], extra: { "’": 0.2222, "‘": 0.2222, "“": 0.333, "”": 0.333, "…": 1.0, "—": 1.0, "–": 0.5562, "·": 0.333, "•": 0.3501, "€": 0.5562, "£": 0.5562 } }

/** The font the embed draws in, the widths its line breaks are worked out from, and its tracking (px per character, by size). */
export type Face = { family: string; body20: Widths; quote15: Widths; tracking: Readonly<Record<number, number>> }

/** macOS: San Francisco, the system font. */
export const SF_FACE: Face = { family: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", body20: SF_BODY20, quote15: SF_QUOTE15, tracking: SF_TRACKING }

/** Windows and Linux: Arial, or a font with Arial's widths. */
export const ARIAL_FACE: Face = { family: "Arial,'Liberation Sans',Arimo,Helvetica,sans-serif", body20: ARIAL, quote15: ARIAL, tracking: {} }

let current: Face = SF_FACE

/** The face the embed draws in now. */
export function face(): Face {
  return current
}

/** Draws the embed in `next` from now on (the session sets it from the system it runs on). */
export function useFace(next: Face) {
  current = next
}
