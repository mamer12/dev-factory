import { Fragment, memo, type ReactNode } from 'react';
import { type Block, type Inline, markdown } from '../markdown.ts';

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname : '');

const words = (all: readonly Inline[], isStrange: boolean): ReactNode => all.map((part, i) => {
  switch (part.kind) {
    case 'text': return <Fragment key={i}>{part.text}</Fragment>;
    case 'code': return <code key={i}>{part.text}</code>;
    case 'strong': return <strong key={i}>{words(part.inner, isStrange)}</strong>;
    case 'em': return <em key={i}>{words(part.inner, isStrange)}</em>;
    case 'link': return <a key={i} href={part.url} title={part.url} target="_blank" rel="noopener noreferrer">{part.text}{isStrange && ` (${hostOf(part.url)})`}</a>;
  }
});

function show(block: Block, isStrange: boolean): ReactNode {
  switch (block.kind) {
    case 'paragraph': return <p dir="auto">{words(block.inner, isStrange)}</p>;
    case 'quote': return <blockquote dir="auto">{words(block.inner, isStrange)}</blockquote>;
    case 'heading': return <p className="head" role="heading" aria-level={Math.min(6, block.level + 2)} dir="auto">{words(block.inner, isStrange)}</p>;
    case 'code': return <pre tabIndex={0}><code>{block.text}</code></pre>;
    case 'line': return <hr />;
    case 'list': return <ul>{block.items.map((item, i) => <li key={i} dir="auto" style={{ marginInlineStart: item.depth * 18 }}><i aria-hidden={item.number ? undefined : true}>{item.number || '•'}</i><span>{words(item.inner, isStrange)}</span></li>)}</ul>;
    case 'table': return <div className="wide" tabIndex={0}><table><thead><tr>{block.head.map((c, i) => <th key={i}>{words(c, isStrange)}</th>)}</tr></thead><tbody>{block.rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n}>{words(c, isStrange)}</td>)}</tr>)}</tbody></table></div>;
  }
}

/** What an agent wrote, with its formatting. Built from plain data, so text can never become part of the page itself. */
export const Markdown = memo(({ text, isStrange = false }: { text: string; /** Strangers may have had a say in it, so every link also shows where it goes. */ isStrange?: boolean }) => <div className="md">{markdown(text).map((b, i) => <Fragment key={i}>{show(b, isStrange)}</Fragment>)}</div>);
