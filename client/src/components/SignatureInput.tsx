import React, { useRef, useState } from 'react';
import { Eraser, PenTool, Type, Upload } from 'lucide-react';
import { api } from '../lib/api';

interface SignatureInputProps {
  label: string;
  value: string;
  defaultTemplateImage?: string;
  onChange: (val: string) => void;
}

export const SignatureInput: React.FC<SignatureInputProps> = ({
  label,
  value,
  defaultTemplateImage,
  onChange,
}) => {
  const [mode, setMode] = useState<'upload' | 'draw' | 'type'>('upload');
  const [uploading, setUploading] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const effectivePreview = value || defaultTemplateImage || '';
  const isImage =
    effectivePreview.startsWith('/uploads/') || effectivePreview.startsWith('data:image/');

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    onChange(canvasRef.current.toDataURL('image/png'));
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange('');
  };

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-slate-700">{label}</label>
        <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
              mode === 'upload' ? 'bg-indigo-600 text-white' : 'text-slate-600'
            }`}
          >
            <Upload className="h-3 w-3" /> Upload
          </button>
          <button
            type="button"
            onClick={() => setMode('draw')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
              mode === 'draw' ? 'bg-indigo-600 text-white' : 'text-slate-600'
            }`}
          >
            <PenTool className="h-3 w-3" /> Draw
          </button>
          <button
            type="button"
            onClick={() => setMode('type')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
              mode === 'type' ? 'bg-indigo-600 text-white' : 'text-slate-600'
            }`}
          >
            <Type className="h-3 w-3" /> Type
          </button>
        </div>
      </div>

      {mode === 'upload' && (
        <div className="space-y-2">
          {isImage && (
            <div className="flex items-center justify-between rounded border border-slate-200 bg-white px-2.5 py-1.5">
              <img src={effectivePreview} alt="Signature" className="h-9 max-w-[160px] object-contain" />
              {value ? (
                <button
                  type="button"
                  onClick={() => onChange('')}
                  className="text-xs text-red-600 hover:underline"
                >
                  Clear
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">From template</span>
              )}
            </div>
          )}
          <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-indigo-400">
            <Upload className="h-3.5 w-3.5 text-indigo-600" />
            {uploading ? 'Uploading...' : 'Upload Signature PNG / JPG'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setUploading(true);
                try {
                  const res = await api.templates.uploadAsset(f);
                  onChange(res.url);
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
        </div>
      )}

      {mode === 'draw' && (
        <div className="space-y-1.5">
          <canvas
            ref={canvasRef}
            width={480}
            height={140}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="w-full h-24 rounded-lg border border-slate-300 bg-white touch-none cursor-crosshair"
          />
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Draw your signature above</span>
            <button
              type="button"
              onClick={clearPad}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-red-600"
            >
              <Eraser className="h-3 w-3" /> Clear
            </button>
          </div>
        </div>
      )}

      {mode === 'type' && (
        <input
          type="text"
          value={isImage ? '' : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type signatory name (e.g. Dr. A. Sharma)"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm italic font-serif focus:border-indigo-500 focus:outline-none"
        />
      )}
    </div>
  );
};
