// Turns a history into a film: an animated picture that plays anywhere, from a README to a chat. The
// page in web/film.html draws the frames, and the engine writes them down.
import type { Camera } from './capture.ts';
import { FilmWriter } from './pictures.ts';

export type Film = { gif: Buffer; seconds: number; width: number; height: number };

export async function film(camera: Camera, address: string, tell: (share: number) => void = () => {}): Promise<Film> {
  const page = await camera.stage();
  try {
    const url = new URL(address);
    url.pathname = '/film';
    await page.goto(url.href);
    const { width, height, frames } = await page.evaluate(() =>
      (window as unknown as { prepare: () => Promise<{ width: number; height: number; frames: number }> }).prepare()
    );
    await page.setViewportSize({ width, height });
    const writer = new FilmWriter(width, height);
    let time = 0;
    try {
      for (let i = 0; i < frames; i++) {
        const stays = await page.evaluate(
          n => (window as unknown as { show: (n: number) => Promise<number> }).show(n),
          i
        );
        writer.add(await page.screenshot(), stays);
        time += stays;
        tell((i + 1) / frames);
      }
      return { gif: writer.end(), seconds: time / 1000, width, height };
    } finally {
      writer.close();
    }
  } finally {
    await page.close();
  }
}
