// Curated map of common taxi-vendor place spellings → canonical place names
// (research.md R8). Keys and values are compared AFTER normalisation
// (lowercase, punctuation → space, whitespace collapsed). HR extends this file
// as new vendor variants show up — no matcher code change needed.
export const PLACE_ALIASES: Record<string, string> = {
  hq: "head office port louis",
  "head office": "head office port louis",
  "temml head office": "head office port louis",
  "plaine lauzun": "head office port louis",
  "ssr airport": "airport",
  "sir seewoosagur ramgoolam international airport": "airport",
  "mauritius airport": "airport",
  "plaisance airport": "airport",
};
