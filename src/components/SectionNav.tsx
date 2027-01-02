"use client";

import { useEffect, useRef, useState } from "react";

interface SectionNavProps {
  sections: { id: string; title: string }[];
  /** Nothing is above it in the column, so a long list has more room */
  alone: boolean;
}

/** How far below the top of the window a section counts as being read. Below the sticky navigation. */
const READING_LINE = 130;

/** Lists the sections of a post, and marks the one being read. */
export default function SectionNav({ sections, alone }: SectionNavProps) {
  const [active, setActive] = useState("");
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const passed = sections.filter(({ id }) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        return top !== undefined && top <= (atEnd ? window.innerHeight : READING_LINE);
      });
      setActive(passed.at(-1)?.id ?? "");
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [sections]);

  // Keep the marked one in view in a long list. scrollIntoView could move the page as well.
  useEffect(() => {
    const box = list.current;
    const link = box?.querySelector<HTMLElement>("[aria-current]");
    if (!box || !link) return;
    const offset = link.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (offset < 0 || offset + link.offsetHeight > box.clientHeight) {
      box.scrollTop += offset - (box.clientHeight - link.offsetHeight) / 2;
    }
  }, [active]);

  return (
    <nav aria-label="Sections" className="bg-dr-surface rounded-lg border border-dr-border">
      <details open className="group">
        <summary className="flex items-center justify-between cursor-pointer list-none [&::-webkit-details-marker]:hidden rounded-lg px-6 py-4 text-xl font-bold text-dr-text">
          Sections
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-5 h-5 transition-transform group-open:rotate-180">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
          </svg>
        </summary>
        <ol ref={list} className={`overflow-y-auto px-3 pb-4 ${alone ? "max-h-[max(10rem,calc(100vh-12rem))]" : "max-h-[max(10rem,calc(100vh-30rem))]"}`}>
          {sections.map(({ id, title }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={active === id ? "location" : undefined}
                className="block rounded-md px-3 py-1.5 text-sm leading-snug text-dr-text-muted hover:bg-dr-hover hover:text-dr-text aria-[current]:bg-dr-hover aria-[current]:font-semibold aria-[current]:text-dr-text transition-colors"
              >
                {title}
              </a>
            </li>
          ))}
        </ol>
      </details>
    </nav>
  );
}
