/** The two screens people use. Phones have finer screens, so their pictures have more pixels. */
export const SCREENS = {
  computer: { width: 1280, height: 800, scale: 1 },
  phone: { width: 390, height: 844, scale: 2 }
};

export type Screen = keyof typeof SCREENS;

/** Who looks: somebody whose device is dark at night, or whose browser asks for another language. */
export type Guise = { dark?: boolean; language?: string };
