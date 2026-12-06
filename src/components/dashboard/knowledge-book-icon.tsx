import * as React from 'react';

/**
 * Knowledge base tab icon (9/14 install-verification feedback: "add a new tab for the knowledge base; draw the icon in SVG in a
 * harmonious, fitting style, like the artifacts one, draw a book"). The other sidebar icons are all lucide line style:
 * 24×24 viewBox, stroke=2, round linecap/linejoin, no fill. This icon is hand-drawn to the same spec:
 * an open book (spine + left and right pages + page edges), meaning = knowledge base. Unlike lucide's ready-made
 * Book (a closed book, leaning to "books/reading") and BookOpen (the official open book: single spine line,
 * pages without columns), this is an open book with two columned pages: steadier visual weight, more "library"-like.
 *
 * props aligned with lucide icons (SVGProps + size); usable directly as a LucideIcon.
 */
export const KnowledgeBookIcon = React.forwardRef<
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
    {/* Left page (outer edge + inner column line) */}
    <path d="M12 6.5C10.5 5 8.3 4.2 4 4.2v13.6c4.3 0 6.5.8 8 2.2" />
    <path d="M12 6.5V20" />
    {/* Right page (mirror of the left) */}
    <path d="M12 6.5C13.5 5 15.7 4.2 20 4.2v13.6c-4.3 0-6.5.8-8 2.2" />
    {/* Two lines on the left page (suggesting text) */}
    <path d="M6.5 8.5c1.5.2 2.7.6 3.5 1.2" />
    <path d="M6.5 11.5c1.5.2 2.7.6 3.5 1.2" />
    {/* Two lines on the right page */}
    <path d="M17.5 8.5c-1.5.2-2.7.6-3.5 1.2" />
    <path d="M17.5 11.5c-1.5.2-2.7.6-3.5 1.2" />
  </svg>
));

KnowledgeBookIcon.displayName = 'KnowledgeBookIcon';
