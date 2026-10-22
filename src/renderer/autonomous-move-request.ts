export class AutonomousMoveRequestGate {
  #generation = 0;

  invalidate(): void {
    this.#generation++;
  }

  async resolve<T>(request: Promise<T>): Promise<T | undefined> {
    const generation = ++this.#generation;
    const value = await request;
    return generation === this.#generation ? value : undefined;
  }
}
