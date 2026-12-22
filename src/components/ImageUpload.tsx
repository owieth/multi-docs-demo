import { UploadedImage } from '@/types';
import { useRef } from 'react';
import { UploadIcon } from './icons/UploadIcon';

interface ImageUploadProps {
  image: UploadedImage | null;
  onImageChange: (image: UploadedImage | null) => void;
}

export function ImageUpload({ image, onImageChange }: ImageUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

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
    reader.readAsDataURL(file);
  }

  function removeImage() {
    onImageChange(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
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
            ref={fileInputRef}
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
    </div>
  );
}
