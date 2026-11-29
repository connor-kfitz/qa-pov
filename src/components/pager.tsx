import Link from "next/link";

import { Chevron } from "@/components/icons";
import type { PagerLink } from "@/types/dashboard.types";

const arrowClass = "inline-flex items-center gap-1 px-2.5 py-1 text-sm";

export function Pager({ label, position, total, previous, next }: { label: string; position: number; total: number; previous: PagerLink | null; next: PagerLink | null }) {
  return (
    <nav aria-label={`${label} pages`} className="flex items-center divide-x rounded-md border text-muted">
      {previous ? (
        <Link href={previous.href} title={previous.title} className={`${arrowClass} hover:bg-hover hover:text-foreground`}>
          <Chevron className="rotate-180"/>
          Prev
        </Link>
      ) : (
        <span aria-disabled className={`${arrowClass} opacity-40`}>
          <Chevron className="rotate-180"/>
          Prev
        </span>
      )}
      <span className="px-3 py-1 text-sm tabular-nums">
        {label} {position} of {total}
      </span>
      {next ? (
        <Link href={next.href} title={next.title} className={`${arrowClass} hover:bg-hover hover:text-foreground`}>
          Next
          <Chevron className=""/>
        </Link>
      ) : (
        <span aria-disabled className={`${arrowClass} opacity-40`}>
          Next
          <Chevron className=""/>
        </span>
      )}
    </nav>
  );
}
