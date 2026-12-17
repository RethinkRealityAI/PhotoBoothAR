export const sfx: {
  readonly muted: boolean;
  setMuted(v: boolean): void;
  onChange(fn: (muted: boolean) => void): void;
  tap(): void;
  hover(): void;
  select(): void;
  whoosh(dur?: number): void;
  arrive(): void;
  pop(): void;
  chirp(): void;
  ping(): void;
  fanfare(): void;
  beam(): void;
  impact(): void;
};
