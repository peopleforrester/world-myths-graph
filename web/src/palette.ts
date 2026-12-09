// ABOUTME: The explorer's colors and the size rule for a figure's star, shared by the atlas and the card.
// ABOUTME: One blazing color per continent; gold marks anything that joins two cultures.

export const GOLD = '#ffc94a';

export const CONTINENT_COLOR: Record<string, string> = {
  europe: '#4f7cff',
  africa: '#ff7a1f',
  asia: '#ff3d8b',
  north_america: '#3fe0a0',
  south_america: '#b56cff',
  oceania: '#1fd6e8',
};

/** A figure's star grows with how many Wikipedias write about it. */
export function nodeSize(sitelinks: number): number {
  return 1.6 + 2.1 * Math.log2(1 + Math.max(0, sitelinks));
}
