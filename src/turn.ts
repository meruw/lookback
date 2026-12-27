// Lets one thing happen at a time: adding new versions, drawing a preview, changing the project. A
// person must never confirm something while the project they are looking at is becoming another one.
/** A reason a person can act on. Anything else is a fault in Lookback. */
export class Refusal extends Error {}

export class Turn {
  #now: { doing: string; looks: boolean; done: Promise<void> } | null = null;
  get free() {
    return this.#now === null;
  }
  /** Whether the project, or what is known of it, is becoming another one. */
  get changing() {
    return this.#now !== null && !this.#now.looks;
  }

  /** Refuses at once instead of waiting, because what the person saw may be out of date by then. Only
   * for a job that just looks, such as taking a picture of a branch, it waits: that changes nothing. */
  async take<T>(doing: string, job: () => Promise<T>, looks = false): Promise<T> {
    while (this.#now?.looks) await this.#now.done;
    if (this.#now)
      throw new Refusal(
        `Lookback is ${this.#now.doing}. Nothing was done. Look at the newest version first, and then try again.`
      );
    let end = () => {};
    this.#now = {
      doing,
      looks,
      done: new Promise<void>(done => {
        end = done;
      })
    };
    try {
      return await job();
    } finally {
      this.#now = null;
      end();
    }
  }
}
