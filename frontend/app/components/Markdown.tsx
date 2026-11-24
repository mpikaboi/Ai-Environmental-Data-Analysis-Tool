import type { ReactNode } from "react";

export function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);

  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**"))
      return <strong key={index}>{part.slice(2, -2)}</strong>;

    if (part.startsWith("`") && part.endsWith("`"))
      return <code key={index}>{part.slice(1, -1)}</code>;

    if (part.startsWith("*") && part.endsWith("*"))
      return <em key={index}>{part.slice(1, -1)}</em>;

    return part;
  });
}

/** Turns the AI's markdown-style text into report elements (headings, lists, tables, paragraphs). */
export function renderMarkdownBlocks(content: string): ReactNode[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");

  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let listItems: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(
        <p key={`p-${blocks.length}`}>
          {renderInline(paragraph.join(" "))}
        </p>
      );
      paragraph = [];
    }
  };

  const flushList = () => {
    if (listItems.length && listType) {
      const items = listItems.map((item, index) => (
        <li key={index}>{renderInline(item)}</li>
      ));

      blocks.push(
        listType === "ol" ? (
          <ol key={`ol-${blocks.length}`}>{items}</ol>
        ) : (
          <ul key={`ul-${blocks.length}`}>{items}</ul>
        )
      );
    }

    listItems = [];
    listType = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();

    if (!raw) {
      flushParagraph();
      flushList();
      continue;
    }

    if (
      raw.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])
    ) {
      flushParagraph();
      flushList();

      const cells = (value: string) =>
        value
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((x) => x.trim());

      const headers = cells(raw);
      i++;

      const rows: string[][] = [];

      while (
        i + 1 < lines.length &&
        lines[i + 1].trim().includes("|")
      ) {
        i++;
        rows.push(cells(lines[i].trim()));
      }

      blocks.push(
        <div className="report-table-wrap" key={`table-${blocks.length}`}>
          <table className="report-table">
            <thead>
              <tr>
                {headers.map((value, j) => (
                  <th key={j}>{renderInline(value)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, j) => (
                <tr key={j}>
                  {headers.map((_, k) => (
                    <td key={k}>
                      {renderInline(row[k] || "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

      continue;
    }

    const heading = raw.match(/^(#{1,3})\s+(.+)$/);

    if (heading) {
      flushParagraph();
      flushList();

      const level = heading[1].length;
      const value = renderInline(
        heading[2].replace(/\*\*/g, "")
      );

      if (level === 1) {
        blocks.push(<h2 key={`h-${blocks.length}`}>{value}</h2>);
      } else if (level === 2) {
        blocks.push(<h3 key={`h-${blocks.length}`}>{value}</h3>);
      } else {
        blocks.push(<h4 key={`h-${blocks.length}`}>{value}</h4>);
      }

      continue;
    }

    if (/^[-*•]\s+/.test(raw)) {
      flushParagraph();

      if (listType && listType !== "ul") flushList();

      listType = "ul";
      listItems.push(raw.replace(/^[-*•]\s+/, ""));
      continue;
    }

    if (/^\d+[.)]\s+/.test(raw)) {
      flushParagraph();

      if (listType && listType !== "ol") flushList();

      listType = "ol";
      listItems.push(raw.replace(/^\d+[.)]\s+/, ""));
      continue;
    }

    flushList();
    paragraph.push(raw);
  }

  flushParagraph();
  flushList();

  return blocks;
}
