// Lets one thing happen at a time: adding new versions, drawing a preview, changing the project. A
// person must never confirm something while the project they are looking at is becoming another one.
/** A reason a person can act on. Anything else is a fault in Lookback. */
export class Refusal extends Error {}

export class Turn {
  #doing: string | null = null;
  get free() { return this.#doing === null; }

  /** Refuses at once instead of waiting, because what the person saw may be out of date by then. */
  async take<T>(doing: string, job: () => Promise<T>): Promise<T> {
    if (this.#doing !== null) throw new Refusal(`Lookback is ${this.#doing}. Nothing was done. Look at the newest version first, and then try again.`);
    this.#doing = doing;
    try { return await job(); } finally { this.#doing = null; }
  }
}
