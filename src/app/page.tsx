import { DocumentConverter } from '@/components/DocumentConverter';
import { FONTS } from '@/lib/constants';

export default function Home() {
  return <DocumentConverter fonts={FONTS} />;
}
