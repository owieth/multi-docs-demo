import { UploadedImage } from '@/types';
import { useState } from 'react';
import { UploadIcon } from './icons/UploadIcon';

interface ImageUploadProps {
  image: UploadedImage | null;
  onImageChange: (image: UploadedImage | null) => void;
}

export function ImageUpload({ image, onImageChange }: ImageUploadProps) {
  const [error, setError] = useState<string | null>(null);

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Clear the input so that picking the same file again triggers a change
    e.target.value = '';
    if (!file) return;

    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      onImageChange({
        base64,
        mimeType: file.type,
        preview: result,
      });
    };
    reader.onerror = () => {
      setError(`Could not read ${file.name}. Try again or pick another image.`);
    };
    reader.readAsDataURL(file);
  }

  function removeImage() {
    onImageChange(null);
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
          <button
            onClick={removeImage}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 transition-colors hover:bg-zinc-50"
          >
            Remove Image
          </button>
        </div>
      ) : (
        <div>
          <input
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
            id="image-upload"
          />
          <label
            htmlFor="image-upload"
            className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-zinc-300 p-6 transition-colors hover:border-zinc-400"
          >
            <UploadIcon />
            <span className="mt-2 text-sm text-zinc-600">Click to upload</span>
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
