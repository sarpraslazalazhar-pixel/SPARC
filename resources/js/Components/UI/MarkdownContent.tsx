import React from 'react';
import { safeExternalHref } from '@/lib/urlSafety';

interface MarkdownContentProps {
    content: string;
    className?: string;
}

type Block =
    | { type: 'heading'; level: number; text: string }
    | { type: 'paragraph'; lines: string[] }
    | { type: 'ul'; items: string[] }
    | { type: 'ol'; start: number; items: string[] }
    | { type: 'code'; lang: string; code: string }
    | { type: 'blockquote'; lines: string[] }
    | { type: 'hr' }
    | { type: 'table'; headers: string[]; rows: string[][] };

function isTableSeparator(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed.includes('|') || !trimmed.includes('-')) {
        return false;
    }

    const cells = splitTableRow(trimmed);

    return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

function splitTableRow(line: string): string[] {
    const stripped = line.trim().replace(/^\|/, '').replace(/\|$/, '');

    return stripped.split('|').map((cell) => cell.trim());
}

function parseBlocks(raw: string): Block[] {
    const lines = raw.replace(/\r\n?/g, '\n').split('\n');
    const blocks: Block[] = [];
    let i = 0;

    while (i < lines.length) {
        const startLine = i;
        const line = lines[i];
        const trimmed = line.trim();

        if (trimmed === '') {
            i++;
            continue;
        }

        // Fenced code block (handles info strings and unclosed blocks gracefully during streaming)
        const fenceMatch = trimmed.match(/^```(.*)$/);
        if (fenceMatch) {
            const lang = (fenceMatch[1] ?? '').trim().split(/\s+/)[0] ?? '';
            const codeLines: string[] = [];
            i++;
            while (i < lines.length && !lines[i].trim().startsWith('```')) {
                codeLines.push(lines[i]);
                i++;
            }
            if (i < lines.length) {
                i++;
            }
            blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
            continue;
        }

        // Horizontal rule
        if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
            blocks.push({ type: 'hr' });
            i++;
            continue;
        }

        // Heading (# .. ####)
        const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (headingMatch) {
            blocks.push({
                type: 'heading',
                level: headingMatch[1].length,
                text: headingMatch[2].trim(),
            });
            i++;
            continue;
        }

        // GFM Table
        if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
            const headers = splitTableRow(trimmed);
            const rows: string[][] = [];
            i += 2;
            while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
                rows.push(splitTableRow(lines[i]));
                i++;
            }
            blocks.push({ type: 'table', headers, rows });
            continue;
        }

        // Blockquote
        if (trimmed.startsWith('>')) {
            const quoteLines: string[] = [];
            while (i < lines.length && lines[i].trim().startsWith('>')) {
                quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
                i++;
            }
            blocks.push({ type: 'blockquote', lines: quoteLines });
            continue;
        }

        // Unordered list
        if (/^[-*+•]\s+(.+)$/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length) {
                const current = lines[i].trim();
                const match = current.match(/^[-*+•]\s+(.+)$/);
                if (match) {
                    items.push(match[1]);
                    i++;
                    continue;
                }
                if (current !== '' && /^\s{2,}\S/.test(lines[i]) && items.length > 0) {
                    items[items.length - 1] += ` ${current}`;
                    i++;
                    continue;
                }
                break;
            }
            if (i === startLine) {
                i++;
            }
            blocks.push({ type: 'ul', items });
            continue;
        }

        // Ordered list
        const olFirst = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
        if (olFirst) {
            const start = Number.parseInt(olFirst[1], 10) || 1;
            const items: string[] = [];
            while (i < lines.length) {
                const current = lines[i].trim();
                const match = current.match(/^\d+[.)]\s+(.+)$/);
                if (match) {
                    items.push(match[1]);
                    i++;
                    continue;
                }
                if (current !== '' && /^\s{2,}\S/.test(lines[i]) && items.length > 0) {
                    items[items.length - 1] += ` ${current}`;
                    i++;
                    continue;
                }
                break;
            }
            blocks.push({ type: 'ol', start, items });
            continue;
        }

        // Paragraph (always advances at least one line to prevent any parser stall)
        const paraLines: string[] = [];
        while (i < lines.length) {
            const current = lines[i].trim();
            if (
                i > startLine &&
                (current === '' ||
                    /^```/.test(current) ||
                    /^#{1,4}\s+/.test(current) ||
                    /^(?:-{3,}|\*{3,}|_{3,})$/.test(current) ||
                    /^>\s?/.test(current) ||
                    /^[-*+•]\s+/.test(current) ||
                    /^\d+[.)]\s+/.test(current) ||
                    (current.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])))
            ) {
                break;
            }
            paraLines.push(lines[i]);
            i++;
        }
        if (i === startLine) {
            paraLines.push(lines[i]);
            i++;
        }
        blocks.push({ type: 'paragraph', lines: paraLines });
    }

    return blocks;
}

const INLINE_PATTERN_SOURCE =
    '(`[^`\\n]+`)|(\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\))|(\\*\\*[^*\\n]+\\*\\*)|(__[^_\\n]+__)|(~~[^~\\n]+~~)|(\\*[^*\\n]+\\*)';

function renderInline(text: string, keyPrefix: string, depth = 0): React.ReactNode[] {
    if (depth > 4 || text === '') {
        return [text];
    }

    // Create a fresh RegExp per call so recursive inline formatting never mutates an outer `lastIndex`.
    const pattern = new RegExp(INLINE_PATTERN_SOURCE, 'g');
    const nodes: React.ReactNode[] = [];
    let lastIndex = 0;
    let matchIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
        if (match.index > lastIndex) {
            nodes.push(text.slice(lastIndex, match.index));
        }

        const key = `${keyPrefix}-${matchIndex++}`;

        if (match[1]) {
            const code = match[1].slice(1, -1);
            nodes.push(
                <code
                    key={key}
                    className="rounded bg-[var(--md-sys-color-surface-container)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--md-sys-color-on-surface)]"
                >
                    {code}
                </code>
            );
        } else if (match[2]) {
            const label = match[3] ?? '';
            const href = safeExternalHref(match[4] ?? '');
            if (href) {
                nodes.push(
                    <a
                        key={key}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-[var(--md-sys-color-primary)] underline decoration-[var(--md-sys-color-primary)]/50 underline-offset-2 hover:decoration-[var(--md-sys-color-primary)]"
                    >
                        {label}
                    </a>
                );
            } else {
                nodes.push(label);
            }
        } else if (match[5] || match[6]) {
            const boldText = (match[5] ?? match[6]).slice(2, -2);
            nodes.push(
                <strong key={key} className="font-semibold text-[var(--md-sys-color-on-surface)]">
                    {renderInline(boldText, `${key}-b`, depth + 1)}
                </strong>
            );
        } else if (match[7]) {
            const strikeText = match[7].slice(2, -2);
            nodes.push(
                <del key={key} className="line-through opacity-75">
                    {renderInline(strikeText, `${key}-s`, depth + 1)}
                </del>
            );
        } else if (match[8]) {
            const italicText = match[8].slice(1, -1);
            nodes.push(
                <em key={key} className="italic">
                    {renderInline(italicText, `${key}-i`, depth + 1)}
                </em>
            );
        }

        if (pattern.lastIndex <= match.index) {
            pattern.lastIndex = match.index + 1;
        }
        lastIndex = pattern.lastIndex;
    }

    if (lastIndex < text.length) {
        nodes.push(text.slice(lastIndex));
    }

    return nodes;
}

export function MarkdownContent({ content, className = '' }: MarkdownContentProps) {
    const blocks = React.useMemo(() => parseBlocks(content), [content]);

    if (blocks.length === 0) {
        return null;
    }

    return (
        <div className={`space-y-2 text-xs leading-relaxed text-[var(--md-sys-color-on-surface)] [overflow-wrap:anywhere] ${className}`}>
            {blocks.map((block, index) => {
                const key = `md-${index}`;

                if (block.type === 'heading') {
                    const headingClass =
                        block.level === 1
                            ? 'text-sm font-bold text-[var(--md-sys-color-on-surface)] pt-1'
                            : block.level === 2
                              ? 'text-[13px] font-bold text-[var(--md-sys-color-on-surface)] pt-1'
                              : 'text-xs font-bold text-[var(--md-sys-color-on-surface)] pt-0.5';

                    return (
                        <p key={key} className={headingClass}>
                            {renderInline(block.text, key)}
                        </p>
                    );
                }

                if (block.type === 'hr') {
                    return <hr key={key} className="border-[var(--md-sys-color-outline-variant)]/70 my-1.5" />;
                }

                if (block.type === 'code') {
                    return (
                        <div
                            key={key}
                            className="overflow-x-auto rounded-xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-2.5"
                        >
                            {block.lang && (
                                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-muted)]">
                                    {block.lang}
                                </p>
                            )}
                            <pre className="font-mono text-[11px] leading-relaxed text-[var(--md-sys-color-on-surface)] whitespace-pre">
                                <code>{block.code}</code>
                            </pre>
                        </div>
                    );
                }

                if (block.type === 'blockquote') {
                    return (
                        <blockquote
                            key={key}
                            className="border-l-2 border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-surface-container-low)] pl-3 pr-2 py-1.5 rounded-r-lg text-[var(--md-sys-color-on-surface-variant)] space-y-1"
                        >
                            {block.lines.map((line, lIdx) => (
                                <p key={`${key}-q-${lIdx}`}>{renderInline(line, `${key}-q-${lIdx}`)}</p>
                            ))}
                        </blockquote>
                    );
                }

                if (block.type === 'ul') {
                    return (
                        <ul key={key} className="list-disc pl-4 space-y-1 marker:text-[var(--md-sys-color-primary)]">
                            {block.items.map((item, itemIdx) => (
                                <li key={`${key}-li-${itemIdx}`} className="pl-0.5">
                                    {renderInline(item, `${key}-li-${itemIdx}`)}
                                </li>
                            ))}
                        </ul>
                    );
                }

                if (block.type === 'ol') {
                    return (
                        <ol
                            key={key}
                            start={block.start}
                            className="list-decimal pl-4 space-y-1 marker:font-semibold marker:text-[var(--md-sys-color-primary)]"
                        >
                            {block.items.map((item, itemIdx) => (
                                <li key={`${key}-oli-${itemIdx}`} className="pl-0.5">
                                    {renderInline(item, `${key}-oli-${itemIdx}`)}
                                </li>
                            ))}
                        </ol>
                    );
                }

                if (block.type === 'table') {
                    return (
                        <div
                            key={key}
                            className="overflow-x-auto rounded-xl border border-[var(--md-sys-color-outline-variant)]/70"
                        >
                            <table className="w-full border-collapse text-[11px]">
                                <thead className="bg-[var(--md-sys-color-surface-container)]">
                                    <tr>
                                        {block.headers.map((header, hIdx) => (
                                            <th
                                                key={`${key}-th-${hIdx}`}
                                                className="border-b border-[var(--md-sys-color-outline-variant)]/70 px-2.5 py-1.5 text-left font-semibold text-[var(--md-sys-color-on-surface)]"
                                            >
                                                {renderInline(header, `${key}-th-${hIdx}`)}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {block.rows.map((row, rIdx) => (
                                        <tr
                                            key={`${key}-tr-${rIdx}`}
                                            className="border-b last:border-b-0 border-[var(--md-sys-color-outline-variant)]/45"
                                        >
                                            {block.headers.map((_, cIdx) => (
                                                <td
                                                    key={`${key}-td-${rIdx}-${cIdx}`}
                                                    className="px-2.5 py-1.5 align-top text-[var(--md-sys-color-on-surface-variant)]"
                                                >
                                                    {renderInline(row[cIdx] ?? '', `${key}-td-${rIdx}-${cIdx}`)}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                }

                return (
                    <p key={key} className="space-y-0.5">
                        {block.lines.map((line, lIdx) => (
                            <React.Fragment key={`${key}-p-${lIdx}`}>
                                {lIdx > 0 && <br />}
                                {renderInline(line, `${key}-p-${lIdx}`)}
                            </React.Fragment>
                        ))}
                    </p>
                );
            })}
        </div>
    );
}

export default MarkdownContent;
