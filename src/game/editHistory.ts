/**
 * Undo / redo over immutable snapshots (the map editors': the grid's
 * MapEdits, the graph editor's map files). A snapshot is just the object.
 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(
    private now: T,
    private readonly limit = 200,
    /** Two snapshots that write the same file (no step between them). */
    private readonly same: (a: T, b: T) => boolean = (a, b) => a === b,
  ) {}

  get current(): T {
    return this.now;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Make `next` current (a no-op if it's the same); false if nothing changed. */
  apply(next: T): boolean {
    if (next === this.now || this.same(next, this.now)) return false;
    this.past.push(this.now);
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
    this.now = next;
    return true;
  }

  undo(): boolean {
    const prev = this.past.pop();
    if (prev === undefined) return false;
    this.future.push(this.now);
    this.now = prev;
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (next === undefined) return false;
    this.past.push(this.now);
    this.now = next;
    return true;
  }
}
