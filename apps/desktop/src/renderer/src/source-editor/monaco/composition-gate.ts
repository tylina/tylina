export interface MonacoCompositionSnapshot {
  id: number
  startModelVersion: number
}

export class MonacoCompositionGate {
  #nextId = 0
  #active: MonacoCompositionSnapshot | null = null

  get isActive(): boolean {
    return this.#active !== null
  }

  begin(startModelVersion: number): MonacoCompositionSnapshot {
    if (this.#active) {
      return this.#active
    }
    this.#nextId += 1
    this.#active = Object.freeze({ id: this.#nextId, startModelVersion })
    return this.#active
  }

  end(): MonacoCompositionSnapshot | null {
    const completed = this.#active
    this.#active = null
    return completed
  }

  cancel(): void {
    this.#active = null
  }
}
