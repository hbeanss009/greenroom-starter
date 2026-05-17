/** Hash targets on `/shows/[id]` for settlement worksheet drill-down. */
export type ShowLineTarget =
  | "box-office"
  | "expenses"
  | "deal-terms"
  | "recoups";

export function showLineHref(showId: string, target: ShowLineTarget): string {
  return `/shows/${showId}#${target}`;
}
