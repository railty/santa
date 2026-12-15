import type { SantaSceneId, SantaSceneSelection } from "../types";

export interface SantaSceneOption {
  id: SantaSceneId;
  title: string;
  shortLabel: string;
  description: string;
  thumbnail: string;
  sampleVideo?: string;
  samplePrompt?: string;
}

export const SANTA_SCENES: readonly SantaSceneOption[] = [
  {
    id: "fireplace_cabin",
    title: "Cozy Fireplace Cabin",
    shortLabel: "Fireplace Cabin",
    description: "Warm timber cabin by the fire with Mrs. Claus & Rudolph starry outro",
    thumbnail: "/scenes/fireplace_cabin.jpg",
    sampleVideo: "/api/media/samples/fireplace_cabin.mp4?v=2",
    samplePrompt:
      "Alvin, 5 years old boy, he has been a good boy this year, taking care of his little sister and helping his parents around the house",
  },
  {
    id: "toy_workshop",
    title: "Busy Toy Workshop",
    shortLabel: "Toy Workshop",
    description: "Wooden toy trains & teddy bears with a gift-carrying elf",
    thumbnail: "/scenes/toy_workshop.jpg",
    sampleVideo: "/api/media/samples/toy_workshop.mp4?v=2",
    samplePrompt:
      "Leo, 4 years old boy, he loves dinosaurs and trains, just learned to ride his bike, and helps feed the family puppy every morning",
  },
  {
    id: "reindeer_stable",
    title: "Reindeer Stable & Sleigh",
    shortLabel: "Sleigh Barn",
    description: "Lantern-lit sleigh barn with Rudolph peeking in & snowy takeoff",
    thumbnail: "/scenes/reindeer_stable.jpg",
    sampleVideo: "/api/media/samples/reindeer_stable.mp4?v=2",
    samplePrompt:
      "Mia, 7 years old girl, she has been so kind and helpful this year, loves drawing and baking cookies, and always shares with her friends",
  },
  {
    id: "cookie_kitchen",
    title: "Mrs. Claus's Cookie Kitchen",
    shortLabel: "Cookie Kitchen",
    description: "Gingerbread house & candy canes with Mrs. Claus bringing cookies",
    thumbnail: "/scenes/cookie_kitchen.jpg",
    sampleVideo: "/api/media/samples/cookie_kitchen.mp4?v=2",
    samplePrompt:
      "Mia, 7 years old girl, she has been so kind and helpful this year, loves drawing and baking cookies, and always shares with her friends",
  },
  {
    id: "mailroom_globe",
    title: "North Pole Mailroom & Globe",
    shortLabel: "Mailroom",
    description: "Stacks of kids' letters, glowing magic globe & mail-sorting elf",
    thumbnail: "/scenes/mailroom_globe.jpg",
    sampleVideo: "/api/media/samples/mailroom_globe.mp4?v=2",
    samplePrompt:
      "Anna, so kind and helpful this year, always shares with friends, loves drawing pictures and baking yummy cookies",
  },
  {
    id: "northern_lights",
    title: "Northern Lights Porch",
    shortLabel: "Northern Lights",
    description: "Snowy cabin porch under the Aurora Borealis & jingle-bell elf",
    thumbnail: "/scenes/northern_lights.jpg",
    sampleVideo: "/api/media/samples/northern_lights.mp4?v=2",
    samplePrompt:
      "Leo, 4 years old boy, he loves dinosaurs and trains, just learned to ride his bike, and helps feed the family puppy every morning",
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
