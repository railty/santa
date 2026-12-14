import type { SantaSceneId, SantaSceneSelection } from "../types";

export interface SantaSceneOption {
  id: SantaSceneId;
  title: string;
  shortLabel: string;
  description: string;
  thumbnail: string;
}

export const SANTA_SCENES: readonly SantaSceneOption[] = [
  {
    id: "fireplace_cabin",
    title: "Cozy Fireplace Cabin",
    shortLabel: "Fireplace Cabin",
    description: "Warm timber cabin by the fire with Mrs. Claus & Rudolph starry outro",
    thumbnail: "/scenes/fireplace_cabin.jpg",
  },
  {
    id: "toy_workshop",
    title: "Busy Toy Workshop",
    shortLabel: "Toy Workshop",
    description: "Wooden toy trains & teddy bears with a gift-carrying elf",
    thumbnail: "/scenes/toy_workshop.jpg",
  },
  {
    id: "reindeer_stable",
    title: "Reindeer Stable & Sleigh",
    shortLabel: "Sleigh Barn",
    description: "Lantern-lit sleigh barn with Rudolph peeking in & snowy takeoff",
    thumbnail: "/scenes/reindeer_stable.jpg",
  },
  {
    id: "cookie_kitchen",
    title: "Mrs. Claus's Cookie Kitchen",
    shortLabel: "Cookie Kitchen",
    description: "Gingerbread house & candy canes with Mrs. Claus bringing cookies",
    thumbnail: "/scenes/cookie_kitchen.jpg",
  },
  {
    id: "mailroom_globe",
    title: "North Pole Mailroom & Globe",
    shortLabel: "Mailroom",
    description: "Stacks of kids' letters, glowing magic globe & mail-sorting elf",
    thumbnail: "/scenes/mailroom_globe.jpg",
  },
  {
    id: "northern_lights",
    title: "Northern Lights Porch",
    shortLabel: "Northern Lights",
    description: "Snowy cabin porch under the Aurora Borealis & jingle-bell elf",
    thumbnail: "/scenes/northern_lights.jpg",
  },
] as const;

export function getSantaSceneOption(
  sceneId?: SantaSceneSelection | null,
): SantaSceneOption | null {
  if (!sceneId || sceneId === "random") return null;
  return SANTA_SCENES.find((s) => s.id === sceneId) ?? null;
}

export function isValidSceneSelection(value: unknown): value is SantaSceneSelection {
  if (value === "random") return true;
  return typeof value === "string" && SANTA_SCENES.some((s) => s.id === value);
}
