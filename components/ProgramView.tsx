"use client";
import { Fragment, useEffect, useRef } from "react";

const TOKEN = /("(?:[^"\\]|\\.)*"?)|(\$[A-Za-z_]\w*)|(@[A-Za-z_]\w*)|\b(Query|Mutation)\b|\b([A-Z][A-Za-z0-9_]*)(?=\()|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g;

function highlight(line: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const cls = m[1] ? "t-str" : m[2] ? "t-state" : m[3] ? "t-fn" : m[4] ? "t-tool" : m[5] ? "t-part" : m[6] ? "t-kw" : "t-num";
    out.push(
      <span key={m.index} className={cls}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

/** The OpenUI Lang program behind the screen, with the statements a follow-up changed marked. */
export function ProgramView({ id, program, changed, onClose, streaming }: { id: string; program: string; changed: Set<string>; onClose: () => void; streaming: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (streaming && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [program, streaming]);
  let current = "";
  const lines = program.split("\n");
  return (
    <aside className="program" id={id} aria-label="OpenUI Lang program">
      <div className="program-head">
        <span>OpenUI Lang</span>
        <span className="program-count">{lines.filter((l) => /^\s*\$?[A-Za-z_]\w*\s*=/.test(l)).length} statements</span>
        <button className="iconbtn" onClick={onClose} aria-label="Close program">
          ×
        </button>
      </div>
      <pre ref={ref} className="program-code">
        {lines.map((l, i) => {
          const head = /^\s*(\$?[A-Za-z_]\w*)\s*=/.exec(l);
          if (head) current = head[1];
          const isChanged = changed.has(current);
          return (
            <Fragment key={i}>
              <span className={`pline ${isChanged ? "changed" : ""}`}>{highlight(l) }</span>
              {"\n"}
            </Fragment>
          );
        })}
        {streaming && <span className="caret" aria-hidden />}
      </pre>
    </aside>
  );
}
