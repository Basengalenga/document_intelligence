import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { outputUrl } from "../api";
import { BRACKET, parseCitations, type Citation } from "../citations";

export type { Citation };

interface Props {
  text: string;
  className?: string;
  /** Turn the agent's "[document, chunk N]" citations into clickable chips. */
  citations?: {
    render: (c: Citation, key: number) => React.ReactNode;
  };
}

/** Relative image paths in extracted Markdown point into the output volume. */
const resolveSrc = (src?: string) =>
  !src || /^(https?:|data:|\/)/.test(src) ? src : outputUrl(src.replace(/^\.\//, ""));

export function Markdown({ text, className = "md", citations }: Props) {
  const cites: Citation[] = [];
  let source = text;
  if (citations) {
    source = text.replace(BRACKET, (whole, inside: string) => {
      const found = parseCitations(inside);
      if (!found) return whole;
      return found
        .map((c) => {
          cites.push(c);
          return `[cite](cite:${cites.length - 1})`;
        })
        .join("");
    });
  }

  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        urlTransform={(url) => (url.startsWith("cite:") ? url : defaultUrlTransform(url))}
        components={{
          a: ({ href, children }) => {
            if (citations && href?.startsWith("cite:")) {
              const i = Number(href.slice(5));
              return <>{citations.render(cites[i], i)}</>;
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          img: ({ src, alt }) => <img src={resolveSrc(typeof src === "string" ? src : undefined)} alt={alt ?? ""} loading="lazy" />,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
