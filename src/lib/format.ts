const NONE = "–";

export function formatNumber(value: number | null): string {
  return value === null ? NONE : value.toLocaleString("ja-JP", { maximumFractionDigits: 1 });
}

export function formatPercent(value: number | null): string {
  return value === null ? NONE : `${(value * 100).toFixed(0)}%`;
}

/** 時間の長さ。2 日より短ければ時間、それ以上は日で表す */
export function formatHours(hours: number | null): string {
  if (hours === null) return NONE;
  return hours < 48 ? `${formatNumber(hours)}時間` : `${formatNumber(hours / 24)}日`;
}
