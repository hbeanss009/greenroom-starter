import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  FileWarning,
  Check,
  AlertTriangle,
  Mail,
  Pencil,
  XCircle,
  Wallet,
  UserCheck,
  ClipboardCheck,
  Building2,
} from "lucide-react";
import { showLineHref, type ShowLineTarget } from "@/lib/settlementLinks";
import {
  WorksheetRow as Row,
  WorksheetSubtotalRow as SubtotalRow,
  WorksheetWinnerRow as WinnerRow,
  WorksheetTotalRow as TotalRow,
  WorksheetVsOptionRow as VsOptionRow,
  type WorksheetHref,
} from "@/components/settlement/worksheet-lines";
import {
  lifecycleCurrentIndex,
  lifecycleDisplayStages,
} from "@/lib/settlementStage";
import { getShowById } from "@/lib/queries";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { StatusBadge, DealTypeBadge, PlainBadge } from "@/components/ui/badge";
import {
  calculateSettlement,
  type VsWorksheet,
  type NetOfNetWorksheet,
  type DoorWorksheet,
} from "@/lib/dealMath";
import {
  formatMoney,
  formatShowDateFull,
} from "@/lib/format";
import type { Settlement, Recoup } from "@/db/schema";
const RECOUP_LABELS: Record<Recoup["category"], string> = {
  marketing: "Marketing",
  hospitality_overage: "Hospitality overage",
  production_overage: "Production overage",
  prior_advance: "Prior advance",
  damages: "Damages",
  other: "Other",
};

export default async function SettlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await getShowById(id);
  if (!data) notFound();

  const { show, artist, deal, ticketSales, expenses, settlement, recoups } =
    data;

  if (!deal) {
    return (
      <div className="px-12 py-10 max-w-4xl">
        <BackLink showId={show.id} />
        <div className="text-[13px] text-ink-400">
          No deal entered for this show. Settlement can&apos;t run yet.
        </div>
      </div>
    );
  }

  const calc = calculateSettlement({
    deal,
    ticketSales,
    expenses,
    recoups,
    venueCapacity: data.venue?.capacity ?? undefined,
  });
  const disputedRecoups = recoups.filter((r) => r.status === "disputed");
  const isDisputed = settlement?.status === "disputed" || settlement?.status === "revised" || !!settlement?.disputedAt;
  const disputedRecoupValue = disputedRecoups.reduce((s, r) => s + r.amount, 0);

  return (
    <div className={`px-12 py-10 max-w-7xl ${isDisputed ? "bg-gradient-to-b from-rose-50/30 via-canvas to-canvas" : ""}`}>
      <BackLink showId={show.id} />

      <div className="mb-20">
        <div className="flex items-center gap-1.5 mb-4">
          <StatusBadge status={show.status} />
          <DealTypeBadge type={deal.dealType} />
          {settlement?.status === "disputed" && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-rose-50 text-rose-800 ring-rose-200/80">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
              </span>
              Disputed
            </span>
          )}
          {settlement?.status === "voided" && (
            <PlainBadge variant="default">Voided</PlainBadge>
          )}
        </div>
        <h1 className="font-display text-[48px] font-medium text-ink-900 leading-[1.05]" style={{ letterSpacing: "-0.02em", fontOpticalSizing: "auto" }}>
          Settlement · {artist?.name}
        </h1>
        <div className="text-[14px] text-ink-400 mt-3">
          {formatShowDateFull(show.date)}
        </div>
      </div>

      {/* Disputed callout */}
      {isDisputed && disputedRecoupValue > 0 && (
        <div className="mb-8 rounded-lg border border-rose-200/60 bg-rose-50/40 p-5 flex gap-3">
          <AlertTriangle className="h-4 w-4 text-rose-700 mt-0.5 shrink-0" />
          <div>
            <div className="text-[13px] font-semibold text-rose-800">
              {disputedRecoups.length} recoup{disputedRecoups.length === 1 ? "" : "s"} in dispute · {formatMoney(disputedRecoupValue)} contested
            </div>
            <p className="text-[12.5px] text-ink-600 mt-1 leading-relaxed">
              The artist team has flagged recoup line items. This settlement cannot be finalized until the dispute is resolved.
            </p>
          </div>
        </div>
      )}

      {settlement && (
        <LifecycleBar settlement={settlement} disputedRecoups={disputedRecoups.length} />
      )}

      <div className="space-y-6 mt-6">
        {!calc.supported ? (
          <SettlementUnavailable reason={calc.reason} showId={show.id} />
        ) : (
          <SupportedSettlement
            showId={show.id}
            calc={calc}
            existingSettlement={settlement}
          />
        )}

        {recoups.length > 0 && calc.supported && calc.worksheetLayout !== "vs" && (
          <RecoupsSection showId={show.id} recoups={recoups} />
        )}
        {recoups.some((r) => r.status === "disputed") &&
          calc.supported &&
          calc.worksheetLayout === "vs" && (
            <RecoupsSection
              showId={show.id}
              recoups={recoups.filter((r) => r.status === "disputed")}
            />
          )}

        {settlement && (settlement.signoffText || settlement.notes) && (
          <SignoffSection settlement={settlement} />
        )}
      </div>

    </div>
  );
}

function BackLink({ showId }: { showId: string }) {
  return (
    <Link
      href={`/shows/${showId}`}
      className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-900 mb-8 transition-colors"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Back to show
    </Link>
  );
}

const LIFECYCLE_ICONS: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  draft: Pencil,
  submitted: Mail,
  agent: UserCheck,
  tour_manager: ClipboardCheck,
  owner: Building2,
  paid: Wallet,
};

function LifecycleBar({
  settlement,
  disputedRecoups,
}: {
  settlement: Settlement;
  disputedRecoups: number;
}) {
  if (settlement.status === "voided") {
    return (
      <div className="rounded-lg border border-ink-200/80 bg-white px-5 py-4 flex items-center gap-3">
        <XCircle className="h-4 w-4 text-ink-400" />
        <div>
          <div className="text-[13px] font-medium text-ink-900">
            Settlement voided
          </div>
          <div className="text-[11.5px] text-ink-400 mt-0.5">
            The show was cancelled or the settlement was scrapped.
          </div>
        </div>
      </div>
    );
  }

  const stages = lifecycleDisplayStages(settlement);
  const currentIndex = lifecycleCurrentIndex(settlement);

  const isDisputed =
    settlement.status === "disputed" ||
    settlement.status === "revised" ||
    !!settlement.disputedAt;

  return (
    <Card>
      <CardContent className="py-5">
        <div className="flex items-center justify-between mb-4">
          <div className="eyebrow text-[10px] text-ink-400">
            Settlement lifecycle
          </div>
          {isDisputed && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              {settlement.status === "disputed"
                ? "In dispute"
                : settlement.status === "revised"
                  ? "Revision sent"
                  : "Resolved after dispute"}
              {disputedRecoups > 0 && (
                <span className="text-rose-600">
                  · {disputedRecoups} disputed recoup
                  {disputedRecoups === 1 ? "" : "s"}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-6 gap-0.5 relative">
          <div className="absolute top-3.5 left-[8%] right-[8%] h-px bg-ink-200/60" />

          {stages.map((stage, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isFuture = i > currentIndex;
            const Icon = LIFECYCLE_ICONS[stage.key] ?? Check;

            const stageDot = (() => {
              if (isComplete) {
                return "bg-brand-700 ring-brand-700 text-white";
              }
              if (isCurrent) {
                return isDisputed
                  ? "bg-rose-50 ring-rose-500 text-rose-700"
                  : "bg-brand-50 ring-brand-700 text-brand-700";
              }
              return "bg-white ring-ink-200/80 text-ink-300";
            })();

            return (
              <div
                key={stage.key}
                className="flex flex-col items-center text-center"
              >
                <div
                  className={`relative z-10 w-7 h-7 rounded-full ring-2 flex items-center justify-center ${stageDot}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div
                  className={`mt-2.5 text-[10.5px] font-medium leading-tight px-0.5 ${
                    isFuture ? "text-ink-300" : "text-ink-900"
                  }`}
                >
                  {stage.label}
                  {stage.sublabel && (
                    <span
                      className={`block text-[9.5px] font-normal mt-0.5 ${
                        isFuture ? "text-ink-300" : "text-ink-500"
                      }`}
                    >
                      {stage.sublabel}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-ink-400 mt-0.5 font-mono tabular leading-tight min-h-[12px]">
                  {stage.timestamp
                    ? new Date(stage.timestamp).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })
                    : ""}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function SettlementUnavailable({
  reason,
  showId,
}: {
  reason: string;
  showId: string;
}) {
  return (
    <Card accent="amber">
      <CardContent className="py-12 text-center">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 ring-1 ring-amber-200/80 mb-5">
          <FileWarning className="h-5 w-5 text-amber-700" />
        </div>
        <h2
          className="font-display text-[22px] font-medium text-ink-900 mb-2"
          style={{ letterSpacing: "-0.02em" }}
        >
          Settlement can&apos;t be calculated
        </h2>
        <p className="text-[13px] text-ink-500 max-w-md mx-auto leading-relaxed mb-6">
          {reason}
        </p>
        <Link
          href={`/shows/${showId}#deal-terms`}
          className="text-[13px] font-medium text-brand-700 hover:text-brand-800 hover:underline"
        >
          Review deal terms on the show page
        </Link>
      </CardContent>
    </Card>
  );
}

function SupportedSettlement({
  showId,
  calc,
  existingSettlement,
}: {
  showId: string;
  calc: Extract<
    ReturnType<typeof calculateSettlement>,
    { supported: true }
  >;
  existingSettlement: NonNullable<
    Awaited<ReturnType<typeof getShowById>>
  >["settlement"];
}) {
  const href = (target: ShowLineTarget) => showLineHref(showId, target);
  return (
    <>
      {/* Hero number */}
      <div className="text-center py-10 mb-2">
        <div className="eyebrow text-[10px] text-ink-400 mb-3">Total to artist</div>
        <div
          className="text-[72px] font-mono tabular font-bold text-ink-900 leading-none"
          style={{ letterSpacing: "-0.03em" }}
        >
          {formatMoney(calc.totalToArtist)}
        </div>
        {existingSettlement && (
          <div className="mt-3">
            {existingSettlement.status === "paid" ? (
              <PlainBadge variant="brand">Paid</PlainBadge>
            ) : existingSettlement.status === "signed" ||
              existingSettlement.status === "finalized" ? (
              <PlainBadge variant="brand">Signed</PlainBadge>
            ) : existingSettlement.status === "disputed" ? (
              <PlainBadge variant="rose">Disputed</PlainBadge>
            ) : null}
          </div>
        )}
      </div>

      {/* Worksheet breakdown */}
      <Card accent="brand">
        <CardHeader>
          <div>
            <CardTitle>Settlement worksheet</CardTitle>
            <CardDescription className="font-mono">
              {calc.finalFormula}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y divide-ink-100/80">
          {calc.worksheetLayout === "vs" && calc.vsWorksheet ? (
            <VsSettlementWorksheet
              href={href}
              ws={calc.vsWorksheet}
              grossBoxOffice={calc.grossBoxOffice}
              totalToArtist={calc.totalToArtist}
            />
          ) : calc.worksheetLayout === "percentage_of_net" &&
            calc.netOfNetWorksheet ? (
            <NetOfNetSettlementWorksheet
              href={href}
              ws={calc.netOfNetWorksheet}
              grossBoxOffice={calc.grossBoxOffice}
              totalToArtist={calc.totalToArtist}
            />
          ) : calc.worksheetLayout === "door" && calc.doorWorksheet ? (
            <DoorSettlementWorksheet
              href={href}
              ws={calc.doorWorksheet}
              grossBoxOffice={calc.grossBoxOffice}
              totalToArtist={calc.totalToArtist}
            />
          ) : (
            <>
              <Row
                label="Gross box office"
                value={formatMoney(calc.grossBoxOffice)}
                href={href("box-office")}
              />
              <Row
                label="Net box office"
                value={formatMoney(calc.netBoxOffice)}
                href={href("box-office")}
              />
              <Row
                label="Total expenses (passed through)"
                value={formatMoney(calc.totalExpenses)}
                href={href("expenses")}
              />
              <div className="pt-3" />
              {calc.steps.map((step, i) => (
                <Row
                  key={i}
                  label={step.label}
                  value={formatMoney(step.value)}
                  note={step.note}
                  href={href("deal-terms")}
                />
              ))}
              <div className="pt-3" />
              <TotalRow
                value={formatMoney(calc.totalToArtist)}
                href={href("deal-terms")}
              />
            </>
          )}
        </CardContent>
      </Card>

      {calc.bonusesNotTriggered.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Bonuses not triggered</CardTitle>
            <CardDescription>
              Structured bonuses on this deal that didn&apos;t hit. Shown for
              transparency — useful when the agent asks &quot;what about that
              gross threshold bonus?&quot;
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-ink-100/80">
            {calc.bonusesNotTriggered.map((b, i) => (
              <div
                key={i}
                className="py-3 flex items-baseline justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-[13px] text-ink-600">{b.label}</div>
                  <div className="text-[11.5px] text-ink-400 mt-0.5">
                    {b.reason}
                  </div>
                </div>
                <div className="text-[12.5px] text-ink-300 font-mono tabular line-through">
                  {formatMoney(b.amount)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function RecoupsSection({
  showId,
  recoups,
}: {
  showId: string;
  recoups: Recoup[];
}) {
  const recoupsHref = showLineHref(showId, "recoups");
  const total = recoups.reduce((s, r) => s + r.amount, 0);
  const disputedTotal = recoups
    .filter((r) => r.status === "disputed")
    .reduce((s, r) => s + r.amount, 0);
  const hasDisputed = disputedTotal > 0;

  return (
    <Card accent={hasDisputed ? "rose" : undefined}>
      <CardHeader>
        <div>
          <CardTitle>Recoups</CardTitle>
          <CardDescription>
            Venue costs taken off the top before artist payment. Often the
            disputed line items in a settlement.
          </CardDescription>
        </div>
        <PlainBadge variant={hasDisputed ? "rose" : "default"}>
          {formatMoney(total)} total
        </PlainBadge>
      </CardHeader>
      <CardContent className="divide-y divide-ink-100/80">
        {recoups.map((r) => (
          <Link
            key={r.id}
            href={recoupsHref}
            className="py-3.5 grid grid-cols-[1fr_auto_auto] items-center gap-3 -mx-2 px-2 rounded-md transition-colors hover:bg-brand-50/60 group"
          >
            <div className="min-w-0">
              <div className="text-[13px] text-ink-900 leading-tight group-hover:text-brand-800">
                {r.label}
              </div>
              <div className="text-[11.5px] text-ink-400 mt-0.5">
                {RECOUP_LABELS[r.category]}
              </div>
            </div>
            <div>
              {r.status === "disputed" ? (
                <PlainBadge variant="rose">Disputed</PlainBadge>
              ) : r.status === "withdrawn" ? (
                <PlainBadge variant="default">Withdrawn</PlainBadge>
              ) : (
                <PlainBadge variant="brand">Agreed</PlainBadge>
              )}
            </div>
            <div className="text-[13.5px] font-mono tabular text-ink-900 text-right min-w-[80px]">
              {formatMoney(r.amount)}
            </div>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

function SignoffSection({ settlement }: { settlement: Settlement }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign-off & notes</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {settlement.signoffText && (
          <div>
            <div className="eyebrow text-[10px] text-ink-500 mb-2">
              From the artist team
            </div>
            <div className="text-[13px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed">
              &ldquo;{settlement.signoffText}&rdquo;
            </div>
          </div>
        )}
        {settlement.notes && (
          <div>
            <div className="eyebrow text-[10px] text-ink-500 mb-2">
              Mariana&apos;s settlement notes
            </div>
            <div className="text-[12.5px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed">
              {settlement.notes}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DoorSettlementWorksheet({
  href,
  ws,
  grossBoxOffice,
  totalToArtist,
}: {
  href: WorksheetHref;
  ws: DoorWorksheet;
  grossBoxOffice: number;
  totalToArtist: number;
}) {
  return (
    <div className="-mx-1">
      <Row
        label="Gross box office"
        value={formatMoney(grossBoxOffice)}
        note={
          "Platform fees NOT deducted — venue absorbs fees in a door deal. Artist takes gross ticket revenue."
        }
        href={href("box-office")}
      />
      <Row
        label="Less capped expenses"
        value={formatMoney(ws.cappedExpenses)}
        note={ws.expenseCapNote}
        href={href("expenses")}
      />
      {ws.bonusLines.map((b) => (
        <Row
          key={b.label}
          label={b.label}
          value={formatMoney(b.amount)}
          href={href("deal-terms")}
        />
      ))}
      <div className="pt-3" />
      <TotalRow value={formatMoney(totalToArtist)} href={href("deal-terms")} />

      <div className="mt-6 pt-6 border-t border-ink-200/60">
        <div className="text-[11px] font-medium text-ink-500 tracking-wide mb-4">
          Venue keeps
        </div>
        <Row
          label="Bar revenue"
          value="—"
          note="Not shown in settlement"
          href={href("box-office")}
        />
        <Row
          label="Less absorbed fees"
          value={formatMoney(ws.venueAbsorbedFees)}
          href={href("box-office")}
        />
        <Row
          label="Less absorbed expenses"
          value={formatMoney(ws.venueAbsorbedExpenses)}
          href={href("expenses")}
        />
        <Row
          label="Less capped expenses"
          value={formatMoney(ws.cappedExpenses)}
          note="Passed through to artist per deal terms"
          href={href("expenses")}
        />
        <p className="text-[12px] text-ink-400 mt-4 leading-relaxed italic">
          {ws.venueKeepsBarNote}
        </p>
      </div>
    </div>
  );
}

function NetOfNetSettlementWorksheet({
  href,
  ws,
  grossBoxOffice,
  totalToArtist,
}: {
  href: WorksheetHref;
  ws: NetOfNetWorksheet;
  grossBoxOffice: number;
  totalToArtist: number;
}) {
  return (
    <div className="-mx-1">
      <Row
        label="Gross box office"
        value={formatMoney(grossBoxOffice)}
        href={href("box-office")}
      />
      <Row
        label="Less platform fees"
        value={formatMoney(ws.totalFees)}
        href={href("box-office")}
      />
      <SubtotalRow
        label="Net box office"
        value={formatMoney(ws.netBoxOffice)}
        href={href("box-office")}
      />
      <Row
        label="Less capped expenses"
        value={formatMoney(ws.cappedExpenses)}
        note={ws.expenseCapNote}
        href={href("expenses")}
      />
      <SubtotalRow
        label="Net after expenses"
        value={formatMoney(ws.netAfterExpenses)}
        href={href("expenses")}
      />
      <Row
        label={`${(ws.percentage * 100).toFixed(0)}% of net`}
        value={formatMoney(ws.percentagePayout)}
        href={href("deal-terms")}
      />
      {ws.bonusLines.map((b) => (
        <Row
          key={b.label}
          label={b.label}
          value={formatMoney(b.amount)}
          href={href("deal-terms")}
        />
      ))}
      {!ws.hasGuarantee && (
        <div className="py-2.5 text-[12.5px] text-ink-400 italic">
          No guarantee to compare against
        </div>
      )}
      <div className="pt-3" />
      <TotalRow value={formatMoney(totalToArtist)} href={href("deal-terms")} />
    </div>
  );
}

function VsSettlementWorksheet({
  href,
  ws,
  grossBoxOffice,
  totalToArtist,
}: {
  href: WorksheetHref;
  ws: VsWorksheet;
  grossBoxOffice: number;
  totalToArtist: number;
}) {
  const winnerLabel =
    ws.options.length === 2 ? "Highest of the two" : "Highest of the three";

  return (
    <div className="-mx-1">
      <Row
        label="Gross box office"
        value={formatMoney(grossBoxOffice)}
        href={href("box-office")}
      />
      <Row
        label="Less platform fees"
        value={formatMoney(ws.totalFees)}
        href={href("box-office")}
      />
      <SubtotalRow
        label="Adjusted gross"
        value={formatMoney(ws.adjustedGross)}
        href={href("box-office")}
      />
      <Row
        label="Less capped expenses"
        value={formatMoney(ws.cappedExpenses)}
        note={
          ws.expenseBreakdown
            ? `(${ws.expenseBreakdown})`
            : undefined
        }
        href={href("expenses")}
      />
      <SubtotalRow
        label="Net"
        value={formatMoney(ws.netAfterExpenses)}
        href={href("expenses")}
      />

      <SectionHeading>{ws.compareHeading}</SectionHeading>

      {ws.options.map((opt) => (
        <VsOptionRow
          key={opt.number}
          optionLabel={`Option ${opt.number} · ${opt.title}`}
          amountFormatted={formatMoney(opt.amount)}
          detailLines={opt.lines}
          highlighted={opt.number === ws.winningOption.number}
          href={href("deal-terms")}
        />
      ))}

      <WinnerRow
        label={`${winnerLabel} → Option ${ws.winningOption.number}`}
        value={formatMoney(ws.highestBeforeRecoup)}
        href={href("deal-terms")}
      />

      {ws.agreedRecoupTotal > 0 && (
        <Row
          label="Less agreed recoup"
          value={formatMoney(ws.agreedRecoupTotal)}
          note={ws.recoupLines
            .map((r) => `(${r.label} · ${RECOUP_LABELS[r.category]})`)
            .join("\n")}
          href={href("recoups")}
        />
      )}

      <div className="pt-3" />
      <TotalRow value={formatMoney(totalToArtist)} href={href("deal-terms")} />
    </div>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="py-4">
      <div className="text-[11px] font-medium text-ink-500 tracking-wide">
        ── {children} ──
      </div>
    </div>
  );
}
