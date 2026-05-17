/**
 * Parse bonus structures from dealNotesFreetext (what Mariana trusts).
 * Structured bonusesJson is intentionally not used for vs settlement.
 */

export type ParsedDealBonus =
  | {
      type: "walkout";
      threshold: number;
      label: string;
    }
  | {
      type: "gross_threshold";
      threshold: number;
      amount: number;
      label: string;
    };

function parseMoneyToken(raw: string): number {
  return parseFloat(raw.replace(/,/g, ""));
}

/** Extract walkout pots and gross-threshold bonuses from deal prose. */
export function parseBonusesFromDealNotes(
  notes: string | null | undefined,
): ParsedDealBonus[] {
  if (!notes) return [];

  const bonuses: ParsedDealBonus[] = [];
  const seen = new Set<string>();

  const walkoutRe =
    /(?:walkout\s*pot:\s*)?100%\s*of\s*gross\s*above\s*\$?([\d,]+(?:\.\d+)?)/gi;
  let walkoutMatch: RegExpExecArray | null;
  while ((walkoutMatch = walkoutRe.exec(notes)) !== null) {
    const threshold = parseMoneyToken(walkoutMatch[1]);
    const key = `walkout:${threshold}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bonuses.push({
      type: "walkout",
      threshold,
      label: `Walkout pot: 100% of gross above $${threshold.toLocaleString()}`,
    });
  }

  const grossBonusRe =
    /\+\s*\$?([\d,]+(?:\.\d+)?)\s*if\s*gross\s*>\s*\$?([\d,]+(?:\.\d+)?)/gi;
  let grossMatch: RegExpExecArray | null;
  while ((grossMatch = grossBonusRe.exec(notes)) !== null) {
    const amount = parseMoneyToken(grossMatch[1]);
    const threshold = parseMoneyToken(grossMatch[2]);
    const key = `gross:${threshold}:${amount}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bonuses.push({
      type: "gross_threshold",
      amount,
      threshold,
      label: `+$${amount.toLocaleString()} if gross > $${threshold.toLocaleString()}`,
    });
  }

  return bonuses;
}
