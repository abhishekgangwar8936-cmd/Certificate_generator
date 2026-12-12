import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { CustomFont, Template, TemplateField } from '../types';
import {
  ensureCustomFontsLoaded,
  resolveCssFontFamily,
  resolvePreviewFieldValue,
} from '../lib/templateAsset';
import { getCertificateIconPath } from '../lib/certificateIcons';

interface CertificatePreviewProps {
  template: Pick<Template, 'width' | 'height' | 'fileUrl' | 'renderImageUrl' | 'fields'>;
  previewImageSrc?: string;
  values: {
    certificateId?: string;
    recipientName?: string;
    issueDate?: string;
    fields?: Record<string, string>;
  };
  verificationUrl?: string;
  customFonts?: CustomFont[];
  className?: string;
}

export const CertificatePreview: React.FC<CertificatePreviewProps> = ({
  template,
  previewImageSrc,
  values,
  verificationUrl = 'https://verify.example/demo',
  customFonts = [],
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(800);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (customFonts.length > 0) {
      ensureCustomFontsLoaded(customFonts);
    }
  }, [customFonts]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setContainerWidth(w);
    };
    updateWidth();
    const obs = new ResizeObserver(updateWidth);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    const qrField = template.fields.find((f) => f.type === 'qr_code');
    if (!qrField) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(verificationUrl, {
      width: 256,
      margin: 1,
      errorCorrectionLevel: 'L',
      color: {
        dark: qrField.color || '#0f172a',
        light: qrField.qrBackground === 'transparent' ? '#00000000' : '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [template.fields, verificationUrl]);

  const bgSrc = previewImageSrc || template.renderImageUrl || template.fileUrl;
  const aspectRatio = `${template.width || 1200} / ${template.height || 850}`;

  return (
    <div
      ref={containerRef}
      style={{ aspectRatio }}
      className={`relative w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm select-none ${className}`}
    >
      <img
        src={bgSrc}
        alt="Certificate Template"
        className="h-full w-full object-fill pointer-events-none"
      />

      {template.fields.map((field: TemplateField) => {
        const boxStyle: React.CSSProperties = {
          left: `${field.x * 100}%`,
          top: `${field.y * 100}%`,
          width: `${field.width * 100}%`,
          height: `${field.height * 100}%`,
        };

        if (field.type === 'line') {
          return (
            <div key={field.id} style={boxStyle} className="absolute flex items-center">
              <div
                style={{
                  backgroundColor: field.color || '#1E293B',
                  height: `${Math.max(1, field.strokeWidth || 2)}px`,
                }}
                className="w-full"
              />
            </div>
          );
        }

        if (field.type === 'icon') {
          return (
            <div
              key={field.id}
              style={boxStyle}
              className="absolute flex items-center justify-center"
            >
              <svg viewBox="0 0 24 24" className="max-h-full max-w-full h-full w-full">
                <path
                  d={getCertificateIconPath(field.iconName)}
                  fill={field.color || '#1A73E8'}
                />
              </svg>
            </div>
          );
        }

        if (field.type === 'image') {
          return (
            <div
              key={field.id}
              style={boxStyle}
              className="absolute flex items-center justify-center"
            >
              {field.signatureImageUrl && (
                <img
                  src={field.signatureImageUrl}
                  alt={field.label}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
          );
        }

        if (field.type === 'qr_code') {
          const captionPx = Math.max(6, Math.min(11, containerWidth * 0.011));
          return (
            <div
              key={field.id}
              style={boxStyle}
              className="absolute flex flex-col items-center justify-center"
            >
              {qrDataUrl && (
                <>
                  <img
                    src={qrDataUrl}
                    alt="QR Code"
                    className="min-h-0 flex-1 max-w-full aspect-square object-contain"
                  />
                  <span
                    style={{ fontSize: `${captionPx}px` }}
                    className="mt-0.5 shrink-0 font-semibold leading-none tracking-tight text-slate-600 whitespace-nowrap"
                  >
                    Scan this to verify
                  </span>
                </>
              )}
            </div>
          );
        }

        if (field.type === 'signature') {
          const sigSource = String(
            values.fields?.[field.key] || field.signatureImageUrl || ''
          ).trim();
          const isImage = sigSource.startsWith('/uploads/') || sigSource.startsWith('data:image/');
          const sigFontPx = Math.max(8, (field.fontSizeRatio || 0.03) * containerWidth);

          return (
            <div
              key={field.id}
              style={{
                ...boxStyle,
                fontFamily: resolveCssFontFamily({ ...field, fontFamily: field.fontFamily || 'serif' }),
                fontSize: `${sigFontPx}px`,
                fontStyle: 'italic',
                fontWeight: field.fontWeight,
                color: field.color,
                justifyContent:
                  field.align === 'left'
                    ? 'flex-start'
                    : field.align === 'right'
                      ? 'flex-end'
                      : 'center',
              }}
              className="absolute flex items-center overflow-hidden"
            >
              {isImage ? (
                <img
                  src={sigSource}
                  alt="Signature"
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="w-full truncate" style={{ textAlign: field.align }}>
                  {sigSource}
                </span>
              )}
            </div>
          );
        }

        const text = resolvePreviewFieldValue(field, values);
        const fontSizePx = Math.max(7, (field.fontSizeRatio || 0.03) * containerWidth);

        return (
          <div
            key={field.id}
            style={{
              ...boxStyle,
              backgroundColor: field.maskColor || undefined,
              fontFamily: resolveCssFontFamily(field),
              fontSize: `${fontSizePx}px`,
              fontWeight: field.fontWeight,
              fontStyle: field.fontStyle,
              color: field.color,
              textAlign: field.align,
              justifyContent:
                field.align === 'left'
                  ? 'flex-start'
                  : field.align === 'right'
                    ? 'flex-end'
                    : 'center',
              textTransform: field.uppercase ? 'uppercase' : 'none',
              lineHeight: 1.2,
            }}
            className="absolute flex items-center overflow-hidden whitespace-pre-wrap break-words"
          >
            <span className="w-full">{text}</span>
          </div>
        );
      })}
    </div>
  );
};
