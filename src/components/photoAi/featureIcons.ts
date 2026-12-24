import { BookOpen, MessageSquareQuote, Search, ShieldCheck, Star, type LucideIcon } from 'lucide-react';
import type { PhotoAiFeature } from '../../lib/photoAi/spec';

export const FEATURE_ICON: Record<PhotoAiFeature, LucideIcon> = {
  safety: ShieldCheck,
  search: Search,
  highlights: Star,
  captions: MessageSquareQuote,
  story: BookOpen,
};
