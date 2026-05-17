import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { showLineHref, type ShowLineTarget } from "@/lib/settlementLinks";

export type WorksheetHref = (target: ShowLineTarget) => string;

const lineLinkClass =
  "flex items-baseline justify-between gap-3 py-2.5 -mx-2 px-2 rounded-md transition-colors hover:bg-brand-50/60 group";

function ClickableLine({
  href,
  children,
  className = lineLinkClass,
}: {
  href?: string;
  children: React.ReactNode;
  className?: string;
}) {
  if (!href) {
    return <div className={className}>{children}</div>;
  }
  return (
    <Link href={href} className={className}>
      {children}
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-300 opacity-0 group-hover:opacity-100 group-hover:text-brand-700 transition-opacity" />
    </Link>
  );
}

export function WorksheetRow({
  label,
  value,
  note,
  href,
}: {
  label: string;
  value: string;
  note?: string;
  href?: string;
}) {
  return (
    <ClickableLine href={href}>
      <div className="flex flex-1 min-w-0 items-baseline justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] text-ink-600 group-hover:text-brand-800">
            {label}
          </div>
          {note && (
            <div className="text-[11.5px] text-ink-400 mt-0.5 max-w-md leading-snug">
              {note}
            </div>
          )}
        </div>
        <div className="text-[13.5px] text-ink-900 font-mono tabular shrink-0">
          {value}
        </div>
      </div>
    </ClickableLine>
  );
}

export function WorksheetSubtotalRow({
  label,
  value,
  href,
}: {
  label: string;
  value: string;
  href?: string;
}) {
  return (
    <ClickableLine
      href={href}
      className={`${lineLinkClass} border-t border-ink-100/80 mt-0.5`}
    >
      <span className="text-[13px] font-medium text-ink-800 group-hover:text-brand-800">
        {label}
      </span>
      <span className="text-[13.5px] font-mono tabular font-medium text-ink-900">
        {value}
      </span>
    </ClickableLine>
  );
}

export function WorksheetWinnerRow({
  label,
  value,
  href,
}: {
  label: string;
  value: string;
  href?: string;
}) {
  return (
    <ClickableLine
      href={href}
      className={`${lineLinkClass} py-3 border-t border-ink-200/60 mt-1 font-semibold`}
    >
      <span className="text-[13px] text-ink-900 group-hover:text-brand-800">
        {label}
      </span>
      <span className="text-[13.5px] font-mono tabular text-ink-900">{value}</span>
    </ClickableLine>
  );
}

export function WorksheetTotalRow({
  value,
  href,
}: {
  value: string;
  href?: string;
}) {
  return (
    <ClickableLine
      href={href}
      className={`${lineLinkClass} py-3 font-semibold border-t border-ink-100/80 mt-1`}
    >
      <span className="text-[13px] text-ink-900 group-hover:text-brand-800">
        Total to artist
      </span>
      <span className="text-[18px] font-mono tabular text-ink-900">{value}</span>
    </ClickableLine>
  );
}

export function WorksheetVsOptionRow({
  optionLabel,
  amountFormatted,
  detailLines,
  highlighted,
  href,
}: {
  optionLabel: string;
  amountFormatted: string;
  detailLines?: string[];
  highlighted?: boolean;
  href?: string;
}) {
  const inner = (
    <div className="flex flex-1 min-w-0 items-start justify-between gap-4">
      <div className="min-w-0">
        <div
          className={`text-[13px] ${highlighted ? "font-medium text-ink-900" : "text-ink-600"} group-hover:text-brand-800`}
        >
          {optionLabel}
        </div>
        {detailLines?.map((line, i) => (
          <div
            key={i}
            className="text-[11.5px] text-ink-400 mt-0.5 font-mono tabular leading-snug"
          >
            {line}
          </div>
        ))}
      </div>
      <div
        className={`text-[13.5px] font-mono tabular shrink-0 ${highlighted ? "font-semibold text-ink-900" : "text-ink-900"}`}
      >
        {amountFormatted}
      </div>
    </div>
  );

  return (
    <div
      className={highlighted ? "bg-brand-50/40 -mx-4 px-4 rounded-md" : ""}
    >
      {href ? (
        <Link
          href={href}
          className={`${lineLinkClass} items-start hover:bg-brand-50/80`}
        >
          {inner}
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-300 opacity-0 group-hover:opacity-100 group-hover:text-brand-700 transition-opacity mt-0.5" />
        </Link>
      ) : (
        <div className="py-3">{inner}</div>
      )}
    </div>
  );
}

export function makeWorksheetHref(showId: string): WorksheetHref {
  return (target) => showLineHref(showId, target);
}
