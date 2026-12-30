export function formatRate(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return "-";
  if (value >= 100) return String(Math.round(value));
  return value.toFixed(value >= 10 ? 1 : 2);
}

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return "-";
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  if (ms < 59_950) return `${(ms / 1_000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1_000);
  return seconds === 60 ? `${minutes + 1}m` : `${minutes}m ${seconds}s`;
}

export function formatCount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return "-";
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
