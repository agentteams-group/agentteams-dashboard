import * as React from 'react';

/**
 * Artifacts tab icon (9/14 install-verification feedback: "see what style the other icons are, then draw something
 * like a box in SVG"). The other sidebar icons are all lucide line style: 24×24 viewBox,
 * stroke=2, round linecap/linejoin, no fill.
 *
 * Redrawn 9/16 (verify-98a7109 install-verification feedback: "that icon could look more like a box,
 * right now it looks like a book"): the first version's open box with two slanted flaps read as an open book, changed to a closed
 * cube (top rhombus + body + front seam): box semantics recognizable at a glance, distinct from the knowledge base open-book
 * icon (knowledge-book-icon).
 *
 * props aligned with lucide icons (SVGProps + size); usable directly as a LucideIcon.
 */
export const ArtifactsBoxIcon = React.forwardRef<
  SVGSVGElement,
  React.SVGProps<SVGSVGElement> & {
    size?: string | number;
    /** Same prop as lucide (NavItem.icon type compatible; this icon's stroke is always 2). */
    absoluteStrokeWidth?: boolean;
  }
>(({ size = 24, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }, ref) => (
  <svg
    ref={ref}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    {/* Top face (rhombus) */}
    <path d="M12 3.5 3 8.5l9 5 9-5-9-5" />
    {/* Box body */}
    <path d="M3 8.5v8l9 5 9-5v-8" />
    {/* Front seam */}
    <path d="M12 13.5v8" />
  </svg>
));

ArtifactsBoxIcon.displayName = 'ArtifactsBoxIcon';
