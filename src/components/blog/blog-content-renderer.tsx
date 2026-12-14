'use client';

import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

export interface BlogContentBlock {
  id?: string;
  type: 'paragraph' | 'image' | 'heading' | 'quote' | 'list';
  paragraphText?: string;
  headingText?: string;
  headingLevel?: 'h2' | 'h3';
  imageUrl?: string;
  imageCaption?: string;
  imageAlign?: 'full' | 'wide' | 'center';
  quoteText?: string;
  quoteAuthor?: string;
  listItems?: string[];
  listStyle?: 'bullet' | 'numbered';
}

export function slugifyHeading(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, '-')
    .trim();
}

export function safeMarkdownUrlTransform(url: string): string {
  if (
    url.startsWith('data:image/') ||
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    url.startsWith('/') ||
    url.startsWith('#') ||
    url.startsWith('mailto:')
  ) {
    return url;
  }
  return '';
}

export function compileBlocksToMarkdown(blocks: BlogContentBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading': {
          const text = (block.headingText || '').trim();
          if (!text) return '';
          return block.headingLevel === 'h3' ? `### ${text}` : `## ${text}`;
        }
        case 'paragraph':
          return (block.paragraphText || '').trim();
        case 'image': {
          if (!block.imageUrl) return '';
          const img = `![${block.imageCaption || 'Article image'}](${block.imageUrl})`;
          const caption = block.imageCaption ? `\n*${block.imageCaption}*` : '';
          return `${img}${caption}`;
        }
        case 'quote': {
          const q = (block.quoteText || '').trim();
          if (!q) return '';
          const author = block.quoteAuthor?.trim() ? `\n— ${block.quoteAuthor.trim()}` : '';
          return `> ${q.replace(/\n/g, '\n> ')}${author}`;
        }
        case 'list': {
          const items = (block.listItems || []).map((i) => i.trim()).filter(Boolean);
          if (items.length === 0) return '';
          return items
            .map((item, idx) => (block.listStyle === 'numbered' ? `${idx + 1}. ${item}` : `- ${item}`))
            .join('\n');
        }
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n\n');
}

interface BlogContentRendererProps {
  blocks?: BlogContentBlock[];
  content?: string;
}

export default function BlogContentRenderer({ blocks, content }: BlogContentRendererProps) {
  const hasStructuredBlocks =
    Array.isArray(blocks) &&
    blocks.length > 0 &&
    blocks.some(
      (b) =>
        (b.type === 'paragraph' && b.paragraphText?.trim()) ||
        (b.type === 'heading' && b.headingText?.trim()) ||
        (b.type === 'image' && b.imageUrl?.trim()) ||
        (b.type === 'quote' && b.quoteText?.trim()) ||
        (b.type === 'list' && (b.listItems || []).some((i) => i.trim()))
    );

  if (hasStructuredBlocks && blocks) {
    return (
      <div className="space-y-8">
        {blocks.map((block, index) => {
          const key = block.id || `block-${index}`;

          if (block.type === 'heading' && block.headingText?.trim()) {
            const id = slugifyHeading(block.headingText);
            if (block.headingLevel === 'h3') {
              return (
                <h3
                  key={key}
                  id={id}
                  className="text-xl md:text-2xl font-bold tracking-tight text-slate-900 pt-2 scroll-mt-32"
                >
                  {block.headingText}
                </h3>
              );
            }
            return (
              <h2
                key={key}
                id={id}
                className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900 pt-4 scroll-mt-32 border-b border-slate-100 pb-2"
              >
                {block.headingText}
              </h2>
            );
          }

          if (block.type === 'image' && block.imageUrl?.trim()) {
            const alignClass =
              block.imageAlign === 'center'
                ? 'max-w-lg mx-auto'
                : block.imageAlign === 'wide'
                ? 'max-w-2xl mx-auto'
                : 'w-full';

            return (
              <figure key={key} className={cn('my-8', alignClass)}>
                <div className="overflow-hidden rounded-3xl border border-slate-100 shadow-sm bg-slate-50">
                  <img
                    src={block.imageUrl}
                    alt={block.imageCaption || 'Article illustration'}
                    className="w-full h-auto max-h-[540px] object-cover"
                    loading="lazy"
                  />
                </div>
                {block.imageCaption?.trim() && (
                  <figcaption className="mt-3 text-center text-sm italic text-slate-500">
                    {block.imageCaption}
                  </figcaption>
                )}
              </figure>
            );
          }

          if (block.type === 'quote' && block.quoteText?.trim()) {
            return (
              <blockquote
                key={key}
                className="my-8 rounded-2xl border-l-4 border-orange-500 bg-orange-50/50 px-6 py-5 text-slate-700"
              >
                <p className="text-lg italic leading-relaxed font-medium text-slate-800">
                  &ldquo;{block.quoteText}&rdquo;
                </p>
                {block.quoteAuthor?.trim() && (
                  <footer className="mt-2 text-xs font-bold uppercase tracking-wider text-orange-700">
                    — {block.quoteAuthor}
                  </footer>
                )}
              </blockquote>
            );
          }

          if (block.type === 'list') {
            const items = (block.listItems || []).map((i) => i.trim()).filter(Boolean);
            if (items.length === 0) return null;
            if (block.listStyle === 'numbered') {
              return (
                <ol key={key} className="list-decimal pl-6 space-y-2.5 text-lg text-slate-600 leading-relaxed">
                  {items.map((item, i) => (
                    <li key={i} className="pl-1">
                      {item}
                    </li>
                  ))}
                </ol>
              );
            }
            return (
              <ul key={key} className="list-disc pl-6 space-y-2.5 text-lg text-slate-600 leading-relaxed">
                {items.map((item, i) => (
                  <li key={i} className="pl-1">
                    {item}
                  </li>
                ))}
              </ul>
            );
          }

          if (block.type === 'paragraph' && block.paragraphText?.trim()) {
            return (
              <div
                key={key}
                className="prose prose-slate max-w-none
                  prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-slate-900
                  prose-p:text-slate-600 prose-p:text-lg prose-p:leading-relaxed prose-p:mb-4 last:prose-p:mb-0
                  prose-strong:text-slate-900 prose-strong:font-bold
                  prose-a:text-orange-600 prose-a:no-underline hover:prose-a:underline
                  prose-img:rounded-3xl prose-img:shadow-sm"
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={safeMarkdownUrlTransform}>
                  {block.paragraphText}
                </ReactMarkdown>
              </div>
            );
          }

          return null;
        })}
      </div>
    );
  }

  return (
    <div
      className="prose prose-slate max-w-none
        prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-slate-900
        prose-p:text-slate-600 prose-p:text-lg prose-p:leading-relaxed prose-p:mb-8
        prose-strong:text-slate-900 prose-strong:font-bold
        prose-a:text-orange-600 prose-a:no-underline hover:prose-a:underline prose-a:transition-all
        prose-blockquote:border-l-2 prose-blockquote:border-slate-200 prose-blockquote:pl-6 prose-blockquote:italic prose-blockquote:text-slate-500
        prose-img:rounded-3xl prose-img:shadow-sm
        prose-hr:border-slate-100 prose-hr:my-16
        prose-table:border-collapse prose-th:text-left prose-th:font-bold prose-th:text-slate-900 prose-th:pb-4 prose-td:py-4 prose-td:border-t prose-td:border-slate-100"
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={safeMarkdownUrlTransform}
        components={{
          h1: () => null,
          h2: ({ children, ...props }) => {
            const id = slugifyHeading(String(children));
            return (
              <h2 id={id} {...props}>
                {children}
              </h2>
            );
          },
        }}
      >
        {content || ''}
      </ReactMarkdown>
    </div>
  );
}
