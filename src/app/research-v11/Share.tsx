'use client';

import { useRef, useState } from 'react';
import type { ResearchFigure } from './contract';
import { shareCard } from './charts/share';

type CopyLabels = { label: string; done: string; manual: string };

function CopyAction({ label, done, manual, context, getText }: CopyLabels & { context: string; getText: () => string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState('');
  async function copy() {
    const text = getText();
    try {
      await navigator.clipboard.writeText(text);
      setFallback('');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setFallback(text);
      field.current?.focus();
      field.current?.select();
    }
  }
  return <>
    <button type="button" onClick={copy} aria-label={`${copied ? done : label} — ${context}`} aria-live="polite">{copied ? done : label}</button>
    {fallback && <label>{manual}<textarea ref={field} autoFocus readOnly value={fallback} onFocus={e => e.target.select()} /></label>}
  </>;
}

export function CopyStat({ text, url, ...labels }: CopyLabels & { text: string; url: string }) {
  return <div className="rs-share" data-lf-chrome=""><CopyAction {...labels} context={text} getText={() => `${text}\nLoudFace Research — ${url}`} /></div>;
}

export interface ShareProps {
  url: string;
  slug: string;
  logoHref: string;
  labels: { png: string; embed: string; error: string; done: string; manual: string };
}

export function FigureActions({ figure, url, slug, logoHref, labels }: ShareProps & { figure: ResearchFigure & { n: number } }) {
  const context = `${figure.n}. ${figure.title}`;
  const [failed, setFailed] = useState(false);
  async function download() {
    setFailed(false);
    try {
      const { svg, height } = shareCard(figure, url, logoHref);
      const image = new Image();
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 1680;
      canvas.height = height * 2;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const link = document.createElement('a');
      link.download = `${slug}-figure-${figure.n}.png`;
      link.href = canvas.toDataURL('image/png');
      if (link.href === 'data:,') throw new Error('PNG encoding failed');
      link.click();
    } catch {
      setFailed(true);
    }
  }
  return <div className="rs-share" data-lf-chrome="">
    <button type="button" onClick={download} aria-label={`${labels.png} — ${context}`}>{labels.png}</button>
    <CopyAction context={context} label={labels.embed} done={labels.done} manual={labels.manual} getText={() => shareCard(figure, url, logoHref).embed} />
    {failed && <span role="alert">{labels.error}</span>}
  </div>;
}
