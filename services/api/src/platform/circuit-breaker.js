/**
 * FAIL-01: opens at 50% failures over at least 20 calls in 60 s and lets one call through after 30 s.
 */
export class CircuitBreaker {
  #calls = [];
  #openedAt = null;
  #probing = false;

  /** @param {{windowMs?: number, minCalls?: number, failureRatio?: number, cooldownMs?: number, now?: () => number}} [options] */
  constructor({ windowMs = 60_000, minCalls = 20, failureRatio = 0.5, cooldownMs = 30_000, now = Date.now } = {}) {
    Object.assign(this, { windowMs, minCalls, failureRatio, cooldownMs, now });
  }

  /** @returns {'closed' | 'open' | 'half_open'} */
  get state() {
    if (this.#openedAt === null) return 'closed';
    return this.now() - this.#openedAt >= this.cooldownMs ? 'half_open' : 'open';
  }

  /** Reserve permission to make one call. @returns {boolean} */
  tryAcquire() {
    const { state } = this;
    if (state === 'closed') return true;
    if (state === 'open' || this.#probing) return false;
    this.#probing = true;
    return true;
  }

  /** Record how a permitted call ended. @param {boolean} succeeded */
  record(succeeded) {
    if (this.#probing) {
      this.#probing = false;
      this.#calls = [];
      this.#openedAt = succeeded ? null : this.now();
      return;
    }
    const time = this.now();
    this.#calls = this.#calls.filter((call) => time - call.time < this.windowMs);
    this.#calls.push({ time, succeeded });
    const failures = this.#calls.filter((call) => !call.succeeded).length;
    if (this.#calls.length >= this.minCalls && failures / this.#calls.length >= this.failureRatio)
      this.#openedAt = time;
  }
}
