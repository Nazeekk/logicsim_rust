import { Simulator } from 'core';

export class SimulationManager {
  public core: Simulator;
  private lastClockTime = 0;
  private readonly CLOCK_INTERVAL = 500;

  constructor(sim: Simulator) {
    this.core = sim;
  }

  public tick() {
    const now = Date.now();
    if (now - this.lastClockTime > this.CLOCK_INTERVAL) {
      this.core.tick_clocks();
      this.lastClockTime = now;
    }
    this.core.update_until_stable();
  }

  public clear() {
    this.core.clear();
  }
}
