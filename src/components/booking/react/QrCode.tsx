export default function QrCode({ code }: { code: string }) {
  const size = 12;
  let hash = 7;
  for (let index = 0; index < code.length; index += 1) {
    hash = (hash * 31 + code.charCodeAt(index)) % 99991;
  }
  const cells: boolean[] = [];
  for (let index = 0; index < size * size; index += 1) {
    hash = (hash * 1103515245 + 12345) % 2147483648;
    cells.push(hash % 3 !== 0);
  }
  const isFinder = (x: number, y: number) => (x < 3 && y < 3) || (x > size - 4 && y < 3) || (x < 3 && y > size - 4);

  return (
    <div className="h-24 w-24 border border-border bg-surface p-1.5 text-ink" aria-hidden="true">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full">
        {Array.from({ length: size }).map((_, y) =>
          Array.from({ length: size }).map((__, x) => {
            const on = isFinder(x, y) ? !(x % 3 === 2 || y % 3 === 2) : cells[y * size + x];
            return on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="currentColor" /> : null;
          }),
        )}
      </svg>
    </div>
  );
}
