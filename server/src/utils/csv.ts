/**
 * RFC 4180 CSV field escaping and serialization helpers.
 */

export type CsvCell = string | number | boolean | Date | null | undefined;

export function escapeCsvField(value: CsvCell): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = value instanceof Date ? value.toISOString() : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsvRow(cells: readonly CsvCell[]): string {
  return cells.map(escapeCsvField).join(",");
}

export function serializeCsv(
  headers: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): string {
  const lines = [toCsvRow(headers), ...rows.map(toCsvRow)];
  return `${lines.join("\n")}\n`;
}
