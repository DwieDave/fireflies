// The pieces of Nocturne's look this pane needs (a mod can't import another
// mod's files): the art folders and the dither fill, @fireflies/look's
// (a checker in nocturne, the color flat at half strength in a plain layout).

export { ART, fill as dither } from "@fireflies/look";

/** This pane's own: the candle flame and the sheep (art/generate.py). */
export const OWN = "mods/usage/art";
