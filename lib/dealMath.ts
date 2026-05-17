/**
 * Deal calculation logic for the in-app settlement tool.
 *
 * IMPORTANT — DELIBERATELY INCOMPLETE.
 *
 * This is the existing Greenroom settlement engine. It was built early in
 * the company's life, when most deals were flat guarantees. It currently
 * handles two deal types end-to-end:
 *
 *   1. flat                 — $X guaranteed, optional sellout bonus
 *   2. percentage_of_gross  — X% of gross, no expense deductions, optional sellout bonus
 *
 * For both, it reads `bonusesJson` and applies bonuses where it can — but
 * only the structured ones. Bonuses that exist only in `dealNotesFreetext`
 * are invisible to this engine.
 *
 * It does NOT handle:
 *
 *   - vs deals (guarantee vs % of net, whichever greater)
 *   - percentage_of_net deals (with expense deductions)
 *   - door deals
 *   - recoups (those flow separately through the settlement record)
 *   - tier ratchets (would need vs-deal support first)
 *   - comps that count toward gross
 *
 * For unsupported deals, the tool returns { supported: false } and the UI
 * shows an error state with the reason.
 */

import type { Deal, Expense, TicketSale, Bonus, Recoup } from "@/db/schema";
import { parseBonusesFromDealNotes } from "@/lib/parseDealNotes";

const EXPENSE_CATEGORY_LABELS: Record<Expense["category"], string> = {
  production: "Production",
  sound: "Sound",
  lights: "Lights",
  hospitality: "Hospitality",
  marketing: "Marketing",
  backline: "Backline",
  security: "Security",
  other: "Other",
};

export type VsSettlementOption = {
  number: number;
  title: string;
  amount: number;
  lines?: string[];
};

export type NetOfNetWorksheet = {
  totalFees: number;
  netBoxOffice: number;
  passThruTotal: number;
  cappedExpenses: number;
  venueAbsorbed: number;
  expenseCap: number | null;
  expenseCapNote: string | undefined;
  netAfterExpenses: number;
  percentage: number;
  percentagePayout: number;
  hasGuarantee: boolean;
  bonusLines: { label: string; amount: number }[];
};

export type DoorWorksheet = {
  totalFees: number;
  passThruTotal: number;
  cappedExpenses: number;
  venueAbsorbedExpenses: number;
  expenseCap: number | null;
  expenseCapNote: string | undefined;
  bonusLines: { label: string; amount: number }[];
  venueAbsorbedFees: number;
  venueKeepsBarNote: string;
};

export type VsWorksheet = {
  adjustedGross: number;
  totalFees: number;
  cappedExpenses: number;
  expenseBreakdown: string;
  netAfterExpenses: number;
  options: VsSettlementOption[];
  winningOption: VsSettlementOption;
  highestBeforeRecoup: number;
  agreedRecoupTotal: number;
  recoupLines: {
    label: string;
    amount: number;
    category: Recoup["category"];
  }[];
  compareHeading: string;
};

export type SettlementCalculation =
  | {
      supported: true;
      worksheetLayout: "standard" | "vs" | "percentage_of_net" | "door";
      grossBoxOffice: number;
      netBoxOffice: number;
      totalExpenses: number;
      totalToArtist: number;
      steps: { label: string; value: number; note?: string }[];
      finalFormula: string;
      bonusesApplied: { label: string; amount: number; reason: string }[];
      bonusesNotTriggered: { label: string; amount: number; reason: string }[];
      vsWorksheet?: VsWorksheet;
      netOfNetWorksheet?: NetOfNetWorksheet;
      doorWorksheet?: DoorWorksheet;
    }
  | {
      supported: false;
      reason: string;
      dealType: Deal["dealType"];
    };

interface CalcInput {
  deal: Deal;
  ticketSales: TicketSale[];
  expenses: Expense[];
  recoups?: Recoup[];
  venueCapacity?: number;
  ticketsSold?: number;
}

export function parseBonuses(deal: Deal): Bonus[] {
  if (!deal.bonusesJson) return [];
  try {
    const parsed = JSON.parse(deal.bonusesJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatExpenseBreakdown(passThru: Expense[]): string {
  if (passThru.length === 0) return "";
  return passThru
    .map(
      (e) =>
        `${EXPENSE_CATEGORY_LABELS[e.category]} $${e.amount.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
    )
    .join(" + ");
}

function buildExpenseCapNote(
  passThru: Expense[],
  passThruTotal: number,
  cappedExpenses: number,
  expenseCap: number | null,
): string | undefined {
  if (passThru.length === 0) return undefined;
  const breakdown = formatExpenseBreakdown(passThru);
  if (expenseCap == null || passThruTotal <= expenseCap) {
    return breakdown ? `(${breakdown})` : undefined;
  }
  const absorbed = passThruTotal - cappedExpenses;
  return `(Total expenses were $${passThruTotal.toLocaleString()} — ${breakdown} — but cap is $${expenseCap.toLocaleString()}. Venue absorbs remaining $${absorbed.toLocaleString()})`;
}

function buildDoorExpenseCapNote(
  passThru: Expense[],
  passThruTotal: number,
  cappedExpenses: number,
  expenseCap: number | null,
): string | undefined {
  if (passThru.length === 0) return undefined;
  const breakdown = formatExpenseBreakdown(passThru);
  if (expenseCap == null || passThruTotal <= expenseCap) {
    return breakdown ? `(${breakdown})` : undefined;
  }
  const absorbed = passThruTotal - cappedExpenses;
  return `(Actual expenses were $${passThruTotal.toLocaleString()} — ${breakdown} — Cap is $${expenseCap.toLocaleString()}. Venue absorbs the remaining $${absorbed.toLocaleString()} entirely)`;
}

function calculateDoorSettlement(
  deal: Deal,
  grossBoxOffice: number,
  totalFees: number,
  passThruExpenses: Expense[],
): Extract<SettlementCalculation, { supported: true }> {
  const passThruTotal = passThruExpenses.reduce((s, e) => s + e.amount, 0);
  const expenseCap = deal.expenseCap ?? null;
  const cappedExpenses = Math.min(
    passThruTotal,
    expenseCap ?? Infinity,
  );
  const venueAbsorbedExpenses = Math.max(0, passThruTotal - cappedExpenses);

  const parsedBonuses = parseBonusesFromDealNotes(deal.dealNotesFreetext);
  const bonusLines: { label: string; amount: number }[] = [];
  const bonusesNotTriggered: { label: string; amount: number; reason: string }[] =
    [];

  for (const bonus of parsedBonuses) {
    if (bonus.type === "gross_threshold") {
      if (grossBoxOffice >= bonus.threshold) {
        bonusLines.push({ label: bonus.label, amount: bonus.amount });
      } else {
        bonusesNotTriggered.push({
          label: bonus.label,
          amount: bonus.amount,
          reason: `Gross $${grossBoxOffice.toLocaleString()} < $${bonus.threshold.toLocaleString()}`,
        });
      }
    } else if (bonus.type === "walkout") {
      bonusesNotTriggered.push({
        label: bonus.label,
        amount: 0,
        reason: "Walkout pots apply to vs deals — not added on door deals",
      });
    }
  }

  const bonusTotal = bonusLines.reduce((s, b) => s + b.amount, 0);
  const artistDoorShare = Math.max(0, grossBoxOffice - cappedExpenses);
  const totalToArtist = artistDoorShare + bonusTotal;

  const likelyTicketLoss = totalFees + passThruTotal > grossBoxOffice;
  const venueKeepsBarNote = likelyTicketLoss
    ? "This show likely lost the venue money on ticket revenue alone. Bar revenue is what makes it viable."
    : "Bar & F&B revenue stays with the venue — not part of this settlement.";

  const doorWorksheet: DoorWorksheet = {
    totalFees,
    passThruTotal,
    cappedExpenses,
    venueAbsorbedExpenses,
    expenseCap,
    expenseCapNote: buildDoorExpenseCapNote(
      passThruExpenses,
      passThruTotal,
      cappedExpenses,
      expenseCap,
    ),
    bonusLines,
    venueAbsorbedFees: totalFees,
    venueKeepsBarNote,
  };

  return {
    supported: true,
    worksheetLayout: "door",
    grossBoxOffice,
    netBoxOffice: grossBoxOffice - totalFees,
    totalExpenses: passThruTotal,
    totalToArtist,
    steps: [],
    finalFormula: `door gross − capped expenses = ${totalToArtist.toFixed(2)}`,
    bonusesApplied: bonusLines.map((b) => ({
      label: b.label,
      amount: b.amount,
      reason: "From deal notes",
    })),
    bonusesNotTriggered,
    doorWorksheet,
  };
}

function calculateNetOfNetSettlement(
  deal: Deal,
  grossBoxOffice: number,
  totalFees: number,
  netBoxOffice: number,
  passThruExpenses: Expense[],
): Extract<SettlementCalculation, { supported: true }> {
  const pct = deal.percentage ?? 0;
  const passThruTotal = passThruExpenses.reduce((s, e) => s + e.amount, 0);
  const expenseCap = deal.expenseCap ?? null;
  const cappedExpenses = Math.min(
    passThruTotal,
    expenseCap ?? Infinity,
  );
  const venueAbsorbed = Math.max(0, passThruTotal - cappedExpenses);
  const netAfterExpenses = Math.max(0, netBoxOffice - cappedExpenses);
  const percentagePayout = netAfterExpenses * pct;

  const parsedBonuses = parseBonusesFromDealNotes(deal.dealNotesFreetext);
  const bonusLines: { label: string; amount: number }[] = [];
  const bonusesNotTriggered: { label: string; amount: number; reason: string }[] =
    [];

  for (const bonus of parsedBonuses) {
    if (bonus.type === "gross_threshold") {
      if (grossBoxOffice >= bonus.threshold) {
        bonusLines.push({ label: bonus.label, amount: bonus.amount });
      } else {
        bonusesNotTriggered.push({
          label: bonus.label,
          amount: bonus.amount,
          reason: `Gross $${grossBoxOffice.toLocaleString()} < $${bonus.threshold.toLocaleString()}`,
        });
      }
    } else if (bonus.type === "walkout") {
      bonusesNotTriggered.push({
        label: bonus.label,
        amount: 0,
        reason: "Walkout pots apply to vs deals — not added on % of net",
      });
    }
  }

  const bonusTotal = bonusLines.reduce((s, b) => s + b.amount, 0);
  const hasGuarantee =
    deal.guaranteeAmount != null && deal.guaranteeAmount > 0;
  const totalToArtist =
    percentagePayout + bonusTotal;

  const netOfNetWorksheet: NetOfNetWorksheet = {
    totalFees,
    netBoxOffice,
    passThruTotal,
    cappedExpenses,
    venueAbsorbed,
    expenseCap,
    expenseCapNote: buildExpenseCapNote(
      passThruExpenses,
      passThruTotal,
      cappedExpenses,
      expenseCap,
    ),
    netAfterExpenses,
    percentage: pct,
    percentagePayout,
    hasGuarantee,
    bonusLines,
  };

  return {
    supported: true,
    worksheetLayout: "percentage_of_net",
    grossBoxOffice,
    netBoxOffice,
    totalExpenses: passThruTotal,
    totalToArtist,
    steps: [],
    finalFormula: `${(pct * 100).toFixed(0)}% × net after expenses = ${totalToArtist.toFixed(2)}`,
    bonusesApplied: bonusLines.map((b) => ({
      label: b.label,
      amount: b.amount,
      reason: "From deal notes",
    })),
    bonusesNotTriggered,
    netOfNetWorksheet,
  };
}

function calculateVsSettlement(
  deal: Deal,
  grossBoxOffice: number,
  totalFees: number,
  netBoxOffice: number,
  passThruExpenses: Expense[],
  recoups: Recoup[],
): Extract<SettlementCalculation, { supported: true }> {
  const guarantee = deal.guaranteeAmount ?? 0;
  const pct = deal.percentage ?? 0;
  const basis = deal.percentageBasis ?? "net";
  const passThruTotal = passThruExpenses.reduce((s, e) => s + e.amount, 0);
  const cappedExpenses = Math.min(
    passThruTotal,
    deal.expenseCap ?? Infinity,
  );
  const adjustedGross = grossBoxOffice - totalFees;
  const netAfterExpenses = Math.max(0, adjustedGross - cappedExpenses);

  const options: VsSettlementOption[] = [
    {
      number: 1,
      title: "Guarantee",
      amount: guarantee,
    },
  ];

  if (basis === "gross") {
    options.push({
      number: 2,
      title: `${(pct * 100).toFixed(0)}% of gross`,
      amount: grossBoxOffice * pct,
    });
  } else {
    options.push({
      number: 2,
      title: `${(pct * 100).toFixed(0)}% of net`,
      amount: netAfterExpenses * pct,
    });
  }

  const parsedBonuses = parseBonusesFromDealNotes(deal.dealNotesFreetext);
  let nextOption = 3;
  for (const bonus of parsedBonuses) {
    if (bonus.type === "walkout") {
      const amount = Math.max(0, grossBoxOffice - bonus.threshold);
      options.push({
        number: nextOption,
        title: "Walkout pot",
        amount,
        lines: [
          `100% of gross above $${bonus.threshold.toLocaleString()}`,
          `$${grossBoxOffice.toLocaleString()} - $${bonus.threshold.toLocaleString()}`,
        ],
      });
      nextOption++;
    } else if (bonus.type === "gross_threshold") {
      const triggered = grossBoxOffice >= bonus.threshold;
      options.push({
        number: nextOption,
        title: bonus.label,
        amount: triggered ? bonus.amount : 0,
        lines: triggered
          ? [`Gross ${grossBoxOffice.toLocaleString()} > $${bonus.threshold.toLocaleString()}`]
          : [`Gross ${grossBoxOffice.toLocaleString()} ≤ $${bonus.threshold.toLocaleString()}`],
      });
      nextOption++;
    }
  }

  const winningOption = options.reduce((best, o) =>
    o.amount > best.amount ? o : best,
  );
  const highestBeforeRecoup = winningOption.amount;

  const agreedRecoups = recoups.filter((r) => r.status === "agreed");
  const agreedRecoupTotal = agreedRecoups.reduce((s, r) => s + r.amount, 0);
  const totalToArtist = highestBeforeRecoup - agreedRecoupTotal;

  const compareHeading =
    options.length === 2
      ? "Calculate both and compare"
      : "Calculate all three and compare";

  const vsWorksheet: VsWorksheet = {
    adjustedGross,
    totalFees,
    cappedExpenses,
    expenseBreakdown: formatExpenseBreakdown(passThruExpenses),
    netAfterExpenses,
    options,
    winningOption,
    highestBeforeRecoup,
    agreedRecoupTotal,
    recoupLines: agreedRecoups.map((r) => ({
      label: r.label,
      amount: r.amount,
      category: r.category,
    })),
    compareHeading,
  };

  const winnerLabel =
    options.length === 2 ? "Highest of the two" : "Highest of the three";

  return {
    supported: true,
    worksheetLayout: "vs",
    grossBoxOffice,
    netBoxOffice,
    totalExpenses: passThruTotal,
    totalToArtist,
    steps: [],
    finalFormula: `${winnerLabel} → Option ${winningOption.number} − recoups = ${totalToArtist.toFixed(2)}`,
    bonusesApplied: [],
    bonusesNotTriggered: [],
    vsWorksheet,
  };
}

export function calculateSettlement(input: CalcInput): SettlementCalculation {
  const { deal, ticketSales, expenses, recoups = [], venueCapacity, ticketsSold } =
    input;

  const grossBoxOffice = ticketSales.reduce((sum, t) => sum + t.gross, 0);
  const totalFees = ticketSales.reduce((sum, t) => sum + t.fees, 0);
  const netBoxOffice = grossBoxOffice - totalFees;
  const totalExpenses = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  const tickets =
    ticketsSold ?? ticketSales.reduce((sum, t) => sum + (t.qty ?? 0), 0);
  const passThruExpenses = expenses.filter((e) => !e.absorbedByVenue);

  // ---------- vs deal ----------
  if (deal.dealType === "vs") {
    if (deal.guaranteeAmount == null || deal.percentage == null) {
      return {
        supported: false,
        reason: "Vs deal is missing a guarantee or percentage.",
        dealType: deal.dealType,
      };
    }
    return calculateVsSettlement(
      deal,
      grossBoxOffice,
      totalFees,
      netBoxOffice,
      passThruExpenses,
      recoups,
    );
  }

  // ---------- door deal ----------
  if (deal.dealType === "door") {
    return calculateDoorSettlement(
      deal,
      grossBoxOffice,
      totalFees,
      passThruExpenses,
    );
  }

  // ---------- percentage of net ----------
  if (deal.dealType === "percentage_of_net") {
    if (deal.percentage == null) {
      return {
        supported: false,
        reason: "Percentage-of-net deal is missing a percentage.",
        dealType: deal.dealType,
      };
    }
    return calculateNetOfNetSettlement(
      deal,
      grossBoxOffice,
      totalFees,
      netBoxOffice,
      passThruExpenses,
    );
  }

  // ---------- flat guarantee ----------
  if (deal.dealType === "flat") {
    if (deal.guaranteeAmount == null) {
      return {
        supported: false,
        reason: "Flat deal is missing a guarantee amount.",
        dealType: deal.dealType,
      };
    }
    const bonusResult = applyBonuses(parseBonuses(deal), {
      gross: grossBoxOffice,
      tickets,
      capacity: venueCapacity,
    });

    return {
      supported: true,
      worksheetLayout: "standard",
      grossBoxOffice,
      netBoxOffice,
      totalExpenses,
      totalToArtist: deal.guaranteeAmount + bonusResult.totalApplied,
      steps: [
        {
          label: "Flat guarantee",
          value: deal.guaranteeAmount,
          note: "No expense deductions. The guarantee is the floor.",
        },
        ...bonusResult.applied.map((b) => ({
          label: b.label,
          value: b.amount,
          note: b.reason,
        })),
      ],
      finalFormula: bonusResult.applied.length
        ? `flat ${deal.guaranteeAmount} + bonuses ${bonusResult.totalApplied} = ${(deal.guaranteeAmount + bonusResult.totalApplied).toFixed(2)}`
        : `flat guarantee = ${deal.guaranteeAmount}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- percentage of gross ----------
  if (deal.dealType === "percentage_of_gross") {
    if (deal.percentage == null) {
      return {
        supported: false,
        reason: "Percentage-of-gross deal is missing a percentage.",
        dealType: deal.dealType,
      };
    }
    const payout = grossBoxOffice * deal.percentage;
    const bonusResult = applyBonuses(parseBonuses(deal), {
      gross: grossBoxOffice,
      tickets,
      capacity: venueCapacity,
    });

    return {
      supported: true,
      worksheetLayout: "standard",
      grossBoxOffice,
      netBoxOffice,
      totalExpenses,
      totalToArtist: payout + bonusResult.totalApplied,
      steps: [
        { label: "Gross box office", value: grossBoxOffice },
        {
          label: `× ${(deal.percentage * 100).toFixed(0)}%`,
          value: payout,
          note: "Percentage of gross — no expense deductions.",
        },
        ...bonusResult.applied.map((b) => ({
          label: b.label,
          value: b.amount,
          note: b.reason,
        })),
      ],
      finalFormula: bonusResult.applied.length
        ? `gross × ${deal.percentage} + bonuses = ${(payout + bonusResult.totalApplied).toFixed(2)}`
        : `gross × ${deal.percentage} = ${payout.toFixed(2)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- everything else: not supported ----------
  const friendlyName: Record<Deal["dealType"], string> = {
    flat: "Flat guarantee",
    percentage_of_gross: "Percentage of gross",
    percentage_of_net: "Percentage of net",
    vs: "Vs deal (guarantee vs %)",
    door: "Door deal",
  };

  return {
    supported: false,
    dealType: deal.dealType,
    reason:
      `${friendlyName[deal.dealType]} deals aren't supported in the in-app tool yet.`,
  };
}

/** Evaluate a list of bonuses against the show's actual numbers. */
function applyBonuses(
  bonuses: Bonus[],
  ctx: { gross: number; tickets: number; capacity?: number },
) {
  const applied: { label: string; amount: number; reason: string }[] = [];
  const notTriggered: { label: string; amount: number; reason: string }[] = [];

  for (const b of bonuses) {
    if (b.type === "gross_threshold") {
      if (ctx.gross >= b.threshold) {
        applied.push({
          label: b.label,
          amount: b.amount,
          reason: `Gross ${ctx.gross.toLocaleString()} ≥ ${b.threshold.toLocaleString()}`,
        });
      } else {
        notTriggered.push({
          label: b.label,
          amount: b.amount,
          reason: `Gross ${ctx.gross.toLocaleString()} < ${b.threshold.toLocaleString()}`,
        });
      }
    } else if (b.type === "sellout") {
      if (ctx.capacity != null && ctx.tickets >= ctx.capacity * 0.95) {
        applied.push({
          label: b.label,
          amount: b.amount,
          reason: `${ctx.tickets} of ${ctx.capacity} sold`,
        });
      } else {
        notTriggered.push({
          label: b.label,
          amount: b.amount,
          reason:
            ctx.capacity != null
              ? `${ctx.tickets} of ${ctx.capacity} sold (sellout = ≥95%)`
              : `Capacity unknown — can't evaluate`,
        });
      }
    } else if (b.type === "attendance_threshold") {
      if (ctx.tickets >= b.threshold) {
        applied.push({
          label: b.label,
          amount: b.amount,
          reason: `${ctx.tickets} ≥ ${b.threshold}`,
        });
      } else {
        notTriggered.push({
          label: b.label,
          amount: b.amount,
          reason: `${ctx.tickets} < ${b.threshold}`,
        });
      }
    } else if (b.type === "tier_ratchet") {
      // Tier ratchets fundamentally change the percentage structure. The
      // current engine only supports flat % of gross — we can't apply a
      // ratcheting structure on top of it without knowing which deal type
      // it's modifying. Report as not-applicable.
      notTriggered.push({
        label: b.label,
        amount: 0,
        reason: "Tier ratchets need vs-deal or % of net support — not yet handled",
      });
    }
  }

  return {
    applied,
    notTriggered,
    totalApplied: applied.reduce((s, b) => s + b.amount, 0),
  };
}
