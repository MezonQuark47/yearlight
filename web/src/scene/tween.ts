export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;
export const smooth: Ease = (t) => t * t * t * (t * (6 * t - 15) + 10);
export const easeIn: Ease = (t) => t * t * t;
export const easeOut: Ease = (t) => 1 - (1 - t) ** 3;

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

interface Run {
  seconds: number;
  gone: number;
  ease: Ease;
  step: (t: number) => void;
  done: () => void;
}

/** Runs animations off the render loop. `rate` above 1 hurries all of them along. */
export class Tweens {
  rate = 1;
  private readonly runs = new Set<Run>();

  run(seconds: number, step: (t: number) => void, ease: Ease = smooth): Promise<void> {
    step(0);
    return new Promise((done) => this.runs.add({ seconds, gone: 0, ease, step, done }));
  }

  advance(seconds: number): void {
    for (const run of this.runs) {
      run.gone += seconds * this.rate;
      const t = clamp01(run.gone / run.seconds);
      run.step(run.ease(t));
      if (t === 1) {
        this.runs.delete(run);
        run.done();
      }
    }
  }
}
