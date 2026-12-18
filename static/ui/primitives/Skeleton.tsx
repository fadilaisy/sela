export function Skeleton({ width = 120, height = 10 }: { width?: number | string; height?: number }) {
  return <span aria-hidden="true" className="sela-skeleton" style={{ width, height }} />;
}
