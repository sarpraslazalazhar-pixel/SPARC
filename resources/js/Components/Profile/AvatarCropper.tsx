import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Check,
    ImagePlus,
    Move,
    RotateCcw,
    RotateCw,
    X,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { Button } from '@/Components/UI/Button';

export const CROP_VIEWPORT_SIZE = 272;
export const OUTPUT_AVATAR_SIZE = 512;
export const MAX_AVATAR_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_AVATAR_SOURCE_BYTES = 15 * 1024 * 1024;

interface AvatarCropperProps {
    file: File;
    isUploading?: boolean;
    onCancel: () => void;
    onPickAnother: () => void;
    onConfirm: (croppedFile: File) => void;
    onError?: (title: string, message: string) => void;
}

interface ImageSize {
    width: number;
    height: number;
}

export const AvatarCropper: React.FC<AvatarCropperProps> = ({
    file,
    isUploading = false,
    onCancel,
    onPickAnother,
    onConfirm,
    onError,
}) => {
    const viewportRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const dragRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        origOffsetX: number;
        origOffsetY: number;
    } | null>(null);

    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [naturalSize, setNaturalSize] = useState<ImageSize | null>(null);
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState(0);
    const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isExporting, setIsExporting] = useState(false);

    useEffect(() => {
        const objectUrl = URL.createObjectURL(file);
        setPreviewUrl(objectUrl);
        setNaturalSize(null);
        setZoom(1);
        setRotation(0);
        setOffset({ x: 0, y: 0 });

        return () => {
            URL.revokeObjectURL(objectUrl);
        };
    }, [file]);

    const getEffectiveBounds = useCallback(
        (size: ImageSize | null, nextZoom: number, nextRotation: number) => {
            if (!size || size.width <= 0 || size.height <= 0) {
                return { baseScale: 1, scale: 1, maxOffsetX: 0, maxOffsetY: 0 };
            }
            const normalizedRot = ((nextRotation % 360) + 360) % 360;
            const rotW = normalizedRot % 180 === 0 ? size.width : size.height;
            const rotH = normalizedRot % 180 === 0 ? size.height : size.width;
            const baseScale = Math.max(CROP_VIEWPORT_SIZE / rotW, CROP_VIEWPORT_SIZE / rotH);
            const scale = baseScale * nextZoom;
            const dispW = rotW * scale;
            const dispH = rotH * scale;
            const maxOffsetX = Math.max(0, (dispW - CROP_VIEWPORT_SIZE) / 2);
            const maxOffsetY = Math.max(0, (dispH - CROP_VIEWPORT_SIZE) / 2);

            return { baseScale, scale, maxOffsetX, maxOffsetY };
        },
        []
    );

    const clampOffset = useCallback(
        (
            nextX: number,
            nextY: number,
            nextZoom: number = zoom,
            nextRotation: number = rotation,
            size: ImageSize | null = naturalSize
        ) => {
            const { maxOffsetX, maxOffsetY } = getEffectiveBounds(size, nextZoom, nextRotation);
            return {
                x: Math.min(maxOffsetX, Math.max(-maxOffsetX, nextX)),
                y: Math.min(maxOffsetY, Math.max(-maxOffsetY, nextY)),
            };
        },
        [getEffectiveBounds, naturalSize, rotation, zoom]
    );

    const applyZoom = useCallback(
        (rawZoom: number) => {
            const nextZoom = Math.min(3, Math.max(1, Number(rawZoom.toFixed(2))));
            setZoom(nextZoom);
            setOffset((curr) => clampOffset(curr.x, curr.y, nextZoom, rotation));
        },
        [clampOffset, rotation]
    );

    useEffect(() => {
        const el = viewportRef.current;
        if (!el) {
            return;
        }
        const handleWheel = (e: WheelEvent) => {
            e.preventDefault();
            const delta = -e.deltaY * 0.0015;
            setZoom((prevZoom) => {
                const nextZoom = Math.min(3, Math.max(1, Number((prevZoom + delta).toFixed(2))));
                setOffset((curr) => clampOffset(curr.x, curr.y, nextZoom, rotation));
                return nextZoom;
            });
        };
        el.addEventListener('wheel', handleWheel, { passive: false });

        return () => {
            el.removeEventListener('wheel', handleWheel);
        };
    }, [clampOffset, rotation]);

    const handleRotate = () => {
        const nextRotation = (rotation + 90) % 360;
        setRotation(nextRotation);
        setOffset((curr) => clampOffset(curr.x, curr.y, zoom, nextRotation));
    };

    const handleResetFraming = () => {
        setZoom(1);
        setRotation(0);
        setOffset({ x: 0, y: 0 });
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!naturalSize || isExporting || isUploading) {
            return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            origOffsetX: offset.x,
            origOffsetY: offset.y,
        };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) {
            return;
        }
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        setOffset(clampOffset(drag.origOffsetX + dx, drag.origOffsetY + dy));
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        if (dragRef.current?.pointerId === e.pointerId) {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
            }
            dragRef.current = null;
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        const step = 8;
        if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setOffset((curr) => clampOffset(curr.x - step, curr.y));
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setOffset((curr) => clampOffset(curr.x + step, curr.y));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setOffset((curr) => clampOffset(curr.x, curr.y - step));
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOffset((curr) => clampOffset(curr.x, curr.y + step));
        } else if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            applyZoom(zoom + 0.1);
        } else if (e.key === '-') {
            e.preventDefault();
            applyZoom(zoom - 0.1);
        }
    };

    const handleConfirmCrop = async () => {
        const img = imgRef.current;
        if (!img || !naturalSize) {
            return;
        }
        setIsExporting(true);

        try {
            const canvas = document.createElement('canvas');
            canvas.width = OUTPUT_AVATAR_SIZE;
            canvas.height = OUTPUT_AVATAR_SIZE;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                throw new Error('Canvas tidak tersedia di browser ini.');
            }

            const keepPng = file.type === 'image/png';
            if (!keepPng) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, OUTPUT_AVATAR_SIZE, OUTPUT_AVATAR_SIZE);
            }

            const { scale } = getEffectiveBounds(naturalSize, zoom, rotation);
            const ratio = OUTPUT_AVATAR_SIZE / CROP_VIEWPORT_SIZE;
            const drawW = naturalSize.width * scale * ratio;
            const drawH = naturalSize.height * scale * ratio;

            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.translate(
                OUTPUT_AVATAR_SIZE / 2 + offset.x * ratio,
                OUTPUT_AVATAR_SIZE / 2 + offset.y * ratio
            );
            ctx.rotate((rotation * Math.PI) / 180);
            ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
            ctx.restore();

            const toBlob = (mime: string, quality?: number) =>
                new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

            let mime = keepPng ? 'image/png' : 'image/jpeg';
            let ext = keepPng ? 'png' : 'jpg';
            let blob = await toBlob(mime, keepPng ? undefined : 0.92);

            // If transparent PNG is close to/over 3 MB, re-encode cleanly as JPEG
            if (keepPng && blob && blob.size > 2.6 * 1024 * 1024) {
                const jpgCanvas = document.createElement('canvas');
                jpgCanvas.width = OUTPUT_AVATAR_SIZE;
                jpgCanvas.height = OUTPUT_AVATAR_SIZE;
                const jpgCtx = jpgCanvas.getContext('2d');
                if (jpgCtx) {
                    jpgCtx.fillStyle = '#ffffff';
                    jpgCtx.fillRect(0, 0, OUTPUT_AVATAR_SIZE, OUTPUT_AVATAR_SIZE);
                    jpgCtx.drawImage(canvas, 0, 0);
                    const jpgBlob = await new Promise<Blob | null>((resolve) =>
                        jpgCanvas.toBlob(resolve, 'image/jpeg', 0.92)
                    );
                    if (jpgBlob) {
                        blob = jpgBlob;
                        mime = 'image/jpeg';
                        ext = 'jpg';
                    }
                }
            }

            if (!blob) {
                throw new Error('Gagal memproses hasil potongan foto.');
            }
            if (blob.size > MAX_AVATAR_UPLOAD_BYTES) {
                onError?.('Ukuran Terlalu Besar', 'Hasil potongan foto masih melebihi batas 3 MB.');
                setIsExporting(false);
                return;
            }

            const baseName = file.name.replace(/\.[^.]+$/, '') || 'avatar';
            const croppedFile = new File([blob], `${baseName}-crop.${ext}`, {
                type: mime,
                lastModified: Date.now(),
            });

            onConfirm(croppedFile);
        } catch (err) {
            onError?.(
                'Gagal Memotong Foto',
                err instanceof Error ? err.message : 'Silakan pilih file gambar lain yang valid.'
            );
        } finally {
            setIsExporting(false);
        }
    };

    const { scale } = getEffectiveBounds(naturalSize, zoom, rotation);
    const miniScale = 44 / CROP_VIEWPORT_SIZE;
    const busy = isExporting || isUploading;

    return (
        <div className="flex flex-col min-h-0 flex-1">
            {/* Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-[var(--md-sys-color-outline-variant)]/80 bg-[var(--md-sys-color-surface-container-low)]/75 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                    {/* Live 44px Circular Mini Preview */}
                    <div
                        aria-hidden="true"
                        className="w-11 h-11 rounded-full overflow-hidden border-2 border-[var(--md-sys-color-primary)]/40 bg-[#14171f] relative shrink-0"
                    >
                        {previewUrl && naturalSize && (
                            <img
                                src={previewUrl}
                                alt=""
                                draggable={false}
                                style={{
                                    position: 'absolute',
                                    left: '50%',
                                    top: '50%',
                                    maxWidth: 'none',
                                    width: `${naturalSize.width * scale * miniScale}px`,
                                    height: `${naturalSize.height * scale * miniScale}px`,
                                    transform: `translate(calc(-50% + ${offset.x * miniScale}px), calc(-50% + ${offset.y * miniScale}px)) rotate(${rotation}deg)`,
                                }}
                            />
                        )}
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-[var(--md-sys-color-on-surface)] truncate">
                            Atur Area Foto Profil
                        </h3>
                        <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] truncate">
                            Geser dan perbesar gambar agar pas di dalam bingkai lingkaran
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={onCancel}
                    disabled={busy}
                    aria-label="Batalkan pemotongan foto"
                    className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:opacity-50"
                >
                    <X className="w-4 h-4" aria-hidden="true" />
                </button>
            </div>

            {/* Interactive Crop Canvas Area */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
                <div className="flex flex-col items-center gap-3">
                    <div
                        ref={viewportRef}
                        tabIndex={0}
                        role="application"
                        aria-label="Area pemotongan foto profil bulat. Seret atau gunakan tombol panah untuk menggeser, +/- untuk memperbesar."
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        onKeyDown={handleKeyDown}
                        className="relative overflow-hidden rounded-2xl bg-[#11141b] border border-[var(--md-sys-color-outline-variant)] shadow-[var(--md-elevation-2)] cursor-grab active:cursor-grabbing touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                        style={{
                            width: `${CROP_VIEWPORT_SIZE}px`,
                            height: `${CROP_VIEWPORT_SIZE}px`,
                        }}
                    >
                        {previewUrl && (
                            <img
                                ref={imgRef}
                                src={previewUrl}
                                alt="Pratinjau foto profil yang akan dipotong"
                                draggable={false}
                                onLoad={(e) => {
                                    const img = e.currentTarget;
                                    const size = {
                                        width: img.naturalWidth,
                                        height: img.naturalHeight,
                                    };
                                    setNaturalSize(size);
                                    setOffset({ x: 0, y: 0 });
                                }}
                                onError={() => {
                                    onError?.(
                                        'Berkas Tidak Dapat Dibaca',
                                        'Pastikan file berupa gambar JPG, PNG, WebP, atau GIF yang valid.'
                                    );
                                    onCancel();
                                }}
                                style={
                                    naturalSize
                                        ? {
                                              position: 'absolute',
                                              left: '50%',
                                              top: '50%',
                                              maxWidth: 'none',
                                              width: `${naturalSize.width * scale}px`,
                                              height: `${naturalSize.height * scale}px`,
                                              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) rotate(${rotation}deg)`,
                                          }
                                        : {
                                              opacity: 0,
                                          }
                                }
                            />
                        )}

                        {/* Circular Mask Cutout */}
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/90"
                            style={{
                                boxShadow: '0 0 0 9999px rgba(10, 12, 18, 0.58)',
                            }}
                        />

                        {/* Subtle Drag Hint */}
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/60 text-white/90 text-[10px] font-medium backdrop-blur-xs whitespace-nowrap"
                        >
                            <Move className="w-3 h-3" />
                            <span>Geser &amp; Zoom</span>
                        </div>
                    </div>

                    {/* Zoom & Transform Controls */}
                    <div className="w-full max-w-xs space-y-2.5">
                        <div className="flex items-center gap-2.5">
                            <button
                                type="button"
                                onClick={() => applyZoom(zoom - 0.15)}
                                disabled={busy || zoom <= 1}
                                aria-label="Perkecil foto"
                                className="w-8 h-8 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-40 cursor-pointer"
                            >
                                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>

                            <input
                                type="range"
                                aria-label="Tingkat perbesaran foto profil"
                                min={1}
                                max={3}
                                step={0.01}
                                value={zoom}
                                disabled={busy}
                                onChange={(e) => applyZoom(Number(e.target.value))}
                                className="flex-1 accent-[var(--md-sys-color-primary)] cursor-pointer h-1.5"
                            />

                            <button
                                type="button"
                                onClick={() => applyZoom(zoom + 0.15)}
                                disabled={busy || zoom >= 3}
                                aria-label="Perbesar foto"
                                className="w-8 h-8 rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] inline-flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-40 cursor-pointer"
                            >
                                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>

                            <span className="w-11 text-right sparc-code-id tabular-nums text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                                {Math.round(zoom * 100)}%
                            </span>
                        </div>

                        <div className="flex items-center justify-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                icon={<RotateCw className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={handleRotate}
                            >
                                Putar 90°
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy || (zoom === 1 && rotation === 0 && offset.x === 0 && offset.y === 0)}
                                icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                                onClick={handleResetFraming}
                            >
                                Reset Posisi
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Action Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-[var(--md-sys-color-outline-variant)]/80 bg-[var(--md-sys-color-surface-container-low)]/65 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    icon={<ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={onPickAnother}
                >
                    Ganti File
                </Button>

                <div className="flex items-center gap-2 ml-auto">
                    <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={busy}
                        onClick={onCancel}
                    >
                        Batal
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        size="md"
                        isLoading={busy}
                        disabled={busy || !naturalSize}
                        icon={<Check className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => void handleConfirmCrop()}
                    >
                        Simpan Foto
                    </Button>
                </div>
            </div>
        </div>
    );
};
