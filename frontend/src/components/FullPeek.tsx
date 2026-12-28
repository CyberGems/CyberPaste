import React, { useEffect } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { ClipboardItem } from '../types';
import { formatNumber } from '../utils/numberFormat';

interface FullPeekProps {
  clip: ClipboardItem | null;
  anchorRect: { x: number; y: number; width: number; height: number } | null;
  resolveImageSrc: (content: string) => string;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 20;

export const FullPeek: React.FC<FullPeekProps> = ({
  clip,
  anchorRect,
  resolveImageSrc,
  onClose,
}) => {
  const { t, i18n } = useTranslation();
  const visible = Boolean(clip && anchorRect);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    if (visible) {
      window.addEventListener('keydown', handleEsc, true);
      return () => window.removeEventListener('keydown', handleEsc, true);
    }
  }, [visible, onClose]);

  if (!clip || !anchorRect) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const titleBarBottom = Math.max(
    0,
    document.querySelector('[data-el="full-titlebar"]')?.getBoundingClientRect().bottom ?? 0
  );
  const viewportTop = Math.max(VIEWPORT_MARGIN, titleBarBottom + VIEWPORT_MARGIN);

  const isImage = clip.clip_type === 'image';
  const textToShow = clip.content || clip.preview || '';
  const imageSrc = isImage ? resolveImageSrc(clip.content || clip.image_path || '') : '';

  // Parse image metadata
  const imageMeta = (() => {
    if (clip.clip_type !== 'image' || !clip.metadata) return null;
    try {
      return JSON.parse(clip.metadata) as {
        size_bytes?: number;
        width?: number;
        height?: number;
      };
    } catch {
      return null;
    }
  })();

  const maxAvailableW = Math.min(1280, vw - VIEWPORT_MARGIN * 2);
  const maxAvailableH = Math.min(800, vh - viewportTop - VIEWPORT_MARGIN);

  let width = Math.min(720, maxAvailableW);
  const listRect = document.querySelector('[data-clip-list="true"]')?.getBoundingClientRect();
  const textTop = Math.max(viewportTop, listRect?.top ?? viewportTop);
  const textBottom = Math.min(vh - VIEWPORT_MARGIN, listRect?.bottom ?? vh - VIEWPORT_MARGIN);
  let calculatedMaxHeight = isImage
    ? Math.min(500, maxAvailableH)
    : Math.max(80, textBottom - textTop);

  if (isImage && imageMeta?.width && imageMeta?.height) {
    const rawW = imageMeta.width;
    const rawH = imageMeta.height;
    const headerHeight = 38;
    const padding = 16;
    const maxImgW = maxAvailableW - padding;
    const maxImgH = maxAvailableH - headerHeight - padding;

    // Calculate proportional fit without massive empty letterboxing
    const scale = Math.min(maxImgW / rawW, maxImgH / rawH, 1.0);
    const fitW = Math.round(rawW * scale);
    const fitH = Math.round(rawH * scale);

    // Expand width and height to fit the image naturally
    width = Math.max(340, Math.min(maxAvailableW, fitW + padding));
    calculatedMaxHeight = Math.max(220, Math.min(maxAvailableH, fitH + headerHeight + padding));
  }

  // Centering on card with strict 4-sided viewport bounds clamping
  const cardCenterX = anchorRect.x + anchorRect.width / 2;
  const cardCenterY = anchorRect.y + anchorRect.height / 2;

  let left = cardCenterX - width / 2;
  if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
  if (left + width > vw - VIEWPORT_MARGIN) left = vw - VIEWPORT_MARGIN - width;

  let top = isImage ? cardCenterY - calculatedMaxHeight / 2 : textTop;
  if (top < viewportTop) top = viewportTop;
  if (top + calculatedMaxHeight > vh - VIEWPORT_MARGIN)
    top = vh - VIEWPORT_MARGIN - calculatedMaxHeight;

  const style: React.CSSProperties = {
    position: 'fixed',
    left,
    top,
    width,
    maxHeight: calculatedMaxHeight,
  };

  const infoLabel = (() => {
    if (clip.clip_type === 'image') {
      if (imageMeta) {
        const sizeKB = imageMeta.size_bytes ? Number((imageMeta.size_bytes / 1024).toFixed(1)) : 0;
        return t('clipList.imageSize', {
          width: formatNumber(imageMeta.width || 0, i18n.language),
          height: formatNumber(imageMeta.height || 0, i18n.language),
          size: formatNumber(sizeKB, i18n.language),
        });
      }
      return t('common.image');
    }
    const len = clip.content_length || clip.content?.length || 0;
    return t('clipList.textLength', { count: len });
  })();

  return (
    <AnimatePresence>
      {visible && (
        <>
          {/* Subtle dimming backdrop overlay */}
          <motion.div
            data-el="full-peek-backdrop"
            key="full-peek-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.1, ease: 'easeOut' }}
            className="pointer-events-none fixed inset-x-0 bottom-0 z-[90] bg-background/35 backdrop-blur-[3px]"
            style={{ top: titleBarBottom }}
          />

          {/* Peek Popover Container */}
          <motion.div
            data-el="full-peek"
            onWheel={(event) => {
              if (!isImage) event.stopPropagation();
            }}
            key={`full-peek-${clip.id}`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.09, ease: 'easeOut' }}
            className="fixed z-[100]"
            style={style}
          >
            <div
              className="flex w-full flex-col overflow-hidden rounded-2xl border border-primary/25 bg-popover shadow-[0_0_16px_rgba(var(--primary-rgb),0.10),0_20px_50px_rgba(0,0,0,0.7)]"
              style={{
                maxHeight: calculatedMaxHeight,
              }}
            >
              {/* Header Info Bar */}
              <div className="flex h-9 flex-shrink-0 items-center justify-between border-b border-primary/20 bg-muted/70 px-4 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="rounded-md border border-primary/35 bg-primary/10 px-2 py-0.5 text-[9.5px] font-semibold tracking-widest text-primary">
                    {t(`clipType.${clip.clip_type}`)}
                  </span>
                  <span className="truncate font-mono text-[10px] text-foreground/80">
                    {infoLabel}
                  </span>
                  {clip.source_app && (
                    <span className="truncate text-[9.5px] text-muted-foreground/75 opacity-90">
                      • {clip.source_app}
                    </span>
                  )}
                </div>
              </div>

              {/* Content Preview */}
              {isImage ? (
                imageSrc ? (
                  <div
                    className="checkerboard-bg relative flex w-full items-center justify-center overflow-hidden p-2"
                    style={{ maxHeight: calculatedMaxHeight - 38 }}
                  >
                    <img
                      src={imageSrc}
                      alt={t('a11y.preview')}
                      className="block max-h-full max-w-full rounded-lg object-contain shadow-md"
                      style={{ maxHeight: calculatedMaxHeight - 54 }}
                    />
                  </div>
                ) : (
                  <div className="p-4">
                    <p className="text-[12px] italic text-muted-foreground">{t('common.image')}</p>
                  </div>
                )
              ) : (
                <div
                  data-el="full-peek-text"
                  className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-4"
                >
                  {textToShow ? (
                    <pre
                      className={clsx(
                        'select-text whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground/95',
                        clip.clip_type === 'text' || clip.clip_type === 'rtf'
                          ? 'clip-text-font font-medium'
                          : 'font-mono'
                      )}
                    >
                      {textToShow}
                    </pre>
                  ) : (
                    <p className="text-[12px] italic text-muted-foreground">
                      {t('common.loading')}
                    </p>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
