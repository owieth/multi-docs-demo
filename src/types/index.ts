export interface StyleConfig {
  fontFamily: string;
  primaryColor: string; // H1 color
  secondaryColor: string; // H2 color
}

export interface FontOption {
  name: string;
  value: string;
}

export interface UploadedImage {
  base64: string;
  mimeType: string;
  preview: string;
}

export type ExportFormat = 'pdf' | 'docx';
