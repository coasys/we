// Made by layout-brain.ts from the links in data.ts. Do not edit; run the script again.
// Centres and sizes in pixels, from the top-left of the cluster's bounding box.

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const BRAIN_WIDTH = 998.7;
export const BRAIN_HEIGHT = 559.7;

export const BRAIN_LAYOUT: Record<string, Placed> = {
  schedule: { x: 626.7, y: 388.7, w: 210, h: 84 },
  venue: { x: 290.1, y: 285.3, w: 220, h: 89 },
  guests: { x: 704.9, y: 169.7, w: 220, h: 89 },
  feedback: { x: 863.4, y: 400, w: 210, h: 84 },
  length: { x: 482.9, y: 172, w: 172, h: 84 },
  'who-books': { x: 515.5, y: 281.8, w: 172, h: 84 },
  interp: { x: 646.4, y: 498.7, w: 172, h: 84 },
  brief: { x: 624.7, y: 57.2, w: 152, h: 84 },
  invites: { x: 843.9, y: 290, w: 152, h: 84 },
  room: { x: 76, y: 285.1, w: 152, h: 84 },
  guestlist: { x: 922.7, y: 161.3, w: 152, h: 84 },
  tags: { x: 834.4, y: 517.7, w: 152, h: 84 },
  annex: { x: 316.9, y: 52, w: 176, h: 104 },
  'workshop-team': { x: 342.8, y: 470.5, w: 104, h: 104 },
};
