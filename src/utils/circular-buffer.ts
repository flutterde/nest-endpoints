export class CircularBuffer<T> {
  private readonly items: Array<T | undefined>;

  private cursor = 0;

  private count = 0;

  constructor(private readonly capacity: number) {
    this.items = new Array<T | undefined>(Math.max(1, capacity));
  }

  push(item: T): void {
    this.items[this.cursor] = item;
    this.cursor = (this.cursor + 1) % this.items.length;
    this.count = Math.min(this.count + 1, this.items.length);
  }

  toArray(): T[] {
    if (this.count < this.items.length) {
      return this.items
        .slice(0, this.count)
        .filter((item): item is T => item !== undefined);
    }

    return this.items
      .slice(this.cursor)
      .concat(this.items.slice(0, this.cursor))
      .filter((item): item is T => item !== undefined);
  }

  clear(): void {
    this.items.fill(undefined);
    this.cursor = 0;
    this.count = 0;
  }

  get size(): number {
    return this.count;
  }

  get maxSize(): number {
    return this.items.length;
  }
}
