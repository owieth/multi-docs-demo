import { UploadedImage } from '@/types';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { UploadIcon } from './icons/UploadIcon';

// Formats that both the PDF and the DOCX export can show
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/gif'];
// Base64 adds a third, and the API accepts requests of up to 5 MB
const MAX_SIZE_MB = 3.5;

function validateImage(file: File): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    return `${file.name} is not a PNG, JPEG or GIF image.`;
  }
  if (file.size > MAX_SIZE_MB * 1024 * 1024) {
    return `${file.name} is larger than ${MAX_SIZE_MB} MB.`;
  }
  return null;
}

function formatFileSize(bytes: number): string {
  const kilobytes = bytes / 1024;
  if (kilobytes < 1) return `${bytes} B`;
  if (kilobytes < 1000) return `${Math.round(kilobytes)} KB`;
  return `${(kilobytes / 1024).toFixed(1)} MB`;
}

interface ImageUploadProps {
  image: UploadedImage | null;
  onImageChange: (image: UploadedImage | null) => void;
}

export function ImageUpload({ image, onImageChange }: ImageUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Clear the input so that picking the same file again triggers a change
    e.target.value = '';
    if (file) readImage(file);
  }

  function handleDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (!file) return;
    e.preventDefault();
    readImage(file);
  }

  function readImage(file: File) {
    const validationError = validateImage(file);
    setError(validationError);
    if (validationError) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      onImageChange({
        base64,
        mimeType: file.type,
        preview: result,
        name: file.name,
        size: file.size,
      });
    };
    reader.onerror = () => {
      setError(`Could not read ${file.name}. Try again or pick another image.`);
    };
    reader.readAsDataURL(file);
  }

  function removeImage() {
    // Render the file input again before moving the focus to it
    flushSync(() => onImageChange(null));
    fileInputRef.current?.focus();
  }

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <label className="mb-2 block text-sm font-medium text-zinc-700">
        Image Upload
      </label>
      <p className="mb-3 text-xs text-zinc-500">
        Use{' '}
        <code className="rounded bg-zinc-100 px-1">[IMAGE_PLACEHOLDER]</code> in
        markdown to place the image
      </p>

      {image ? (
        <div className="space-y-3">
          <img
            src={image.preview}
            alt="Preview"
            className="h-32 w-full rounded-md border border-zinc-200 object-cover"
          />
          <p className="flex justify-between gap-3 text-xs">
            <span className="wrap-anywhere text-zinc-700">{image.name}</span>
            <span className="shrink-0 text-zinc-500 tabular-nums">
              {formatFileSize(image.size)}
            </span>
          </p>
          <button
            onClick={removeImage}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 transition-colors hover:bg-zinc-50"
          >
            Remove Image
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(',')}
            onChange={handleImageUpload}
            className="peer sr-only"
            id="image-upload"
          />
          <label
            htmlFor="image-upload"
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed p-6 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 peer-focus-visible:ring-offset-2 ${
              isDragging
                ? 'border-blue-500 bg-blue-50'
                : 'border-zinc-300 hover:border-zinc-400'
            }`}
          >
            <UploadIcon />
            <span className="mt-2 text-center text-sm text-zinc-600">
              Click to upload or drop an image here
            </span>
            <span className="mt-1 text-center text-xs text-zinc-500">
              PNG, JPEG or GIF, up to {MAX_SIZE_MB} MB
            </span>
          </label>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 text-xs text-pretty wrap-anywhere text-red-700"
        >
          {error}
        </p>
      )}
    </div>
  );
}
