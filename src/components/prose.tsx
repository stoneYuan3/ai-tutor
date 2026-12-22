"use client";
import { memo } from "react";
import Markdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";

export const Prose = memo(function Prose({ children, compact }: { children: string; compact?: boolean }) {
  return (
    <div className={compact ? "prose compact" : "prose"}>
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{
        a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
        // Images in generated text would load addresses nobody has checked.
        img: ({ alt }) => <span>{alt}</span>,
      }}>{children}</Markdown>
    </div>
  );
});
