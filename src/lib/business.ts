/**
 * Static configuration for the business Ringo answers the phone for.
 * Stage 1 uses a fictional beauty studio; later stages can load this from a DB.
 */

export type Service = {
  id: string;
  name: string;
  durationMin: number;
  priceUah: number;
};

export type Staff = {
  id: string;
  name: string;
  serviceIds: string[];
};

/** Opening hours per weekday, 0 = Sunday. null = closed. "HH:MM" local time. */
export type OpeningHours = Record<number, { open: string; close: string } | null>;

export type Business = {
  name: string;
  timezone: string;
  slotStepMin: number;
  services: Service[];
  staff: Staff[];
  hours: OpeningHours;
};

export const business: Business = {
  name: "Lumen Beauty Studio",
  timezone: "Europe/Kyiv",
  slotStepMin: 30,
  services: [
    { id: "haircut", name: "Women's haircut", durationMin: 60, priceUah: 800 },
    { id: "mens-haircut", name: "Men's haircut", durationMin: 30, priceUah: 500 },
    { id: "coloring", name: "Hair coloring", durationMin: 120, priceUah: 2200 },
    { id: "manicure", name: "Manicure", durationMin: 60, priceUah: 650 },
  ],
  staff: [
    { id: "olena", name: "Olena", serviceIds: ["haircut", "mens-haircut", "coloring"] },
    { id: "maks", name: "Maks", serviceIds: ["haircut", "mens-haircut"] },
    { id: "iryna", name: "Iryna", serviceIds: ["manicure"] },
  ],
  hours: {
    0: null,
    1: { open: "10:00", close: "19:00" },
    2: { open: "10:00", close: "19:00" },
    3: { open: "10:00", close: "19:00" },
    4: { open: "10:00", close: "19:00" },
    5: { open: "10:00", close: "19:00" },
    6: { open: "10:00", close: "16:00" },
  },
};

export function findService(b: Business, idOrName: string): Service | undefined {
  const q = idOrName.trim().toLowerCase();
  return b.services.find((s) => s.id === q || s.name.toLowerCase() === q);
}
