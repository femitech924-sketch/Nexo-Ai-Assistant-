import PptxGenJS from 'pptxgenjs';
import type { PresentationDeck, PresentationSlide, PresentationTheme, SlideLayout } from '../types.ts';

interface ThemeColors {
  bg: string;
  surface: string;
  accent: string;
  accentSoft: string;
  textPrimary: string;
  textSecondary: string;
  coverBg: string;
  coverText: string;
  coverSub: string;
}

export const PRESENTATION_THEMES: Record<PresentationTheme, ThemeColors> = {
  midnight: {
    bg: '090E1A',
    surface: '111A2E',
    accent: '3B82F6',
    accentSoft: '6366F1',
    textPrimary: 'F8FAFC',
    textSecondary: 'CBD5E1',
    coverBg: '090E1A',
    coverText: 'FFFFFF',
    coverSub: '93C5FD',
  },
  ocean: {
    bg: 'F8FAFC',
    surface: 'E2E8F0',
    accent: '0284C7',
    accentSoft: '2563EB',
    textPrimary: '0F172A',
    textSecondary: '334155',
    coverBg: '0C4A6E',
    coverText: 'FFFFFF',
    coverSub: 'BAE6FD',
  },
  slate: {
    bg: 'FFFFFF',
    surface: 'F1F5F9',
    accent: '1E293B',
    accentSoft: '3B82F6',
    textPrimary: '0F172A',
    textSecondary: '475569',
    coverBg: '0F172A',
    coverText: 'FFFFFF',
    coverSub: 'CBD5E1',
  },
  violet: {
    bg: '0F0D1F',
    surface: '1C1836',
    accent: '7C3AED',
    accentSoft: '3B82F6',
    textPrimary: 'F8FAFC',
    textSecondary: 'DDD6FE',
    coverBg: '1E1B4B',
    coverText: 'FFFFFF',
    coverSub: 'C4B5FD',
  },
};

export function isValidPresentationTheme(raw: unknown): raw is PresentationTheme {
  return raw === 'midnight' || raw === 'ocean' || raw === 'slate' || raw === 'violet';
}

function normalizeLayout(raw: unknown): SlideLayout {
  if (raw === 'title' || raw === 'bullets' || raw === 'two_column' || raw === 'quote') {
    return raw;
  }
  return 'bullets';
}

export function normalizeDeck(raw: unknown, fallbackTitle = 'Presentation'): PresentationDeck {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const deckTitle =
    typeof obj['deckTitle'] === 'string' && obj['deckTitle'].trim()
      ? obj['deckTitle'].trim().slice(0, 120)
      : fallbackTitle;
  const subtitle =
    typeof obj['subtitle'] === 'string' ? obj['subtitle'].trim().slice(0, 200) : '';
  const audience =
    typeof obj['audience'] === 'string' && obj['audience'].trim()
      ? obj['audience'].trim().slice(0, 80)
      : 'General Audience';
  const theme = isValidPresentationTheme(obj['theme']) ? obj['theme'] : 'midnight';

  const rawSlides = Array.isArray(obj['slides']) ? obj['slides'] : [];
  const slides: PresentationSlide[] = rawSlides
    .map((item): PresentationSlide | null => {
      if (!item || typeof item !== 'object') return null;
      const s = item as Record<string, unknown>;
      const title =
        typeof s['title'] === 'string' && s['title'].trim()
          ? s['title'].trim().slice(0, 120)
          : 'Slide';
      const layout = normalizeLayout(s['layout']);
      const bullets = Array.isArray(s['bullets'])
        ? s['bullets']
            .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
            .map((b) => b.trim().slice(0, 280))
            .slice(0, 8)
        : [];
      const speakerNotes =
        typeof s['speakerNotes'] === 'string' ? s['speakerNotes'].trim().slice(0, 1200) : '';
      return { title, layout, bullets, speakerNotes };
    })
    .filter((s): s is PresentationSlide => s !== null)
    .slice(0, 20);

  if (slides.length === 0) {
    slides.push({
      title: deckTitle,
      layout: 'title',
      bullets: subtitle ? [subtitle] : ['Created with NEXO AI'],
      speakerNotes: '',
    });
  }

  return { deckTitle, subtitle, audience, theme, slides };
}

export function parseDeckJson(rawJson: string, fallbackTitle = 'Presentation'): PresentationDeck | null {
  try {
    const parsed = JSON.parse(rawJson);
    return normalizeDeck(parsed, fallbackTitle);
  } catch {
    return null;
  }
}

export async function buildPptxBuffer(deck: PresentationDeck): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.author = 'NEXO AI — FEMITECH EMPIRE';
  pptx.company = 'FEMITECH EMPIRE';
  pptx.title = deck.deckTitle;
  pptx.subject = deck.audience || 'AI-generated Presentation';

  const colors = PRESENTATION_THEMES[deck.theme] ?? PRESENTATION_THEMES.midnight;
  const totalSlides = deck.slides.length;

  deck.slides.forEach((slideData, index) => {
    const slide = pptx.addSlide();
    const isCover = index === 0 && slideData.layout === 'title';

    if (isCover) {
      slide.background = { color: colors.coverBg };

      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 13.333,
        h: 0.14,
        fill: { color: colors.accent },
      });

      slide.addShape(pptx.ShapeType.rect, {
        x: 0.9,
        y: 1.9,
        w: 1.2,
        h: 0.08,
        fill: { color: colors.accentSoft },
      });

      slide.addText(deck.deckTitle, {
        x: 0.9,
        y: 2.2,
        w: 11.2,
        h: 1.8,
        fontFace: 'Calibri',
        fontSize: 40,
        bold: true,
        color: colors.coverText,
        valign: 'middle',
      });

      const coverSubtitle = deck.subtitle || slideData.bullets[0] || '';
      if (coverSubtitle) {
        slide.addText(coverSubtitle, {
          x: 0.9,
          y: 4.1,
          w: 10.4,
          h: 1.0,
          fontFace: 'Calibri',
          fontSize: 20,
          color: colors.coverSub,
          valign: 'top',
        });
      }

      slide.addText(`NEXO AI · FEMITECH EMPIRE · ${deck.audience}`, {
        x: 0.9,
        y: 6.55,
        w: 10.5,
        h: 0.4,
        fontFace: 'Calibri',
        fontSize: 12,
        color: colors.coverSub,
      });

      if (slideData.speakerNotes) {
        slide.addNotes(slideData.speakerNotes);
      }
      return;
    }

    // Standard content slide
    slide.background = { color: colors.bg };

    // Top accent bar
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.333,
      h: 0.08,
      fill: { color: colors.accent },
    });

    // Slide Title
    slide.addText(slideData.title, {
      x: 0.8,
      y: 0.55,
      w: 11.7,
      h: 0.9,
      fontFace: 'Calibri',
      fontSize: 28,
      bold: true,
      color: colors.textPrimary,
      valign: 'middle',
    });

    // Subtle divider under title
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.8,
      y: 1.5,
      w: 11.7,
      h: 0.025,
      fill: { color: colors.surface },
    });

    if (slideData.layout === 'quote') {
      const quoteText = slideData.bullets[0] ?? slideData.title;
      const attribution = slideData.bullets[1] ?? '';

      slide.addShape(pptx.ShapeType.roundRect, {
        x: 1.1,
        y: 2.2,
        w: 11.1,
        h: 3.4,
        fill: { color: colors.surface },
        rectRadius: 0.12,
      });

      slide.addText(`“${quoteText}”`, {
        x: 1.6,
        y: 2.6,
        w: 10.1,
        h: 2.1,
        fontFace: 'Calibri',
        fontSize: 24,
        italic: true,
        color: colors.textPrimary,
        align: 'center',
        valign: 'middle',
      });

      if (attribution) {
        slide.addText(attribution, {
          x: 1.6,
          y: 4.8,
          w: 10.1,
          h: 0.5,
          fontFace: 'Calibri',
          fontSize: 14,
          color: colors.accent,
          align: 'center',
        });
      }
    } else if (slideData.layout === 'two_column' && slideData.bullets.length >= 2) {
      const mid = Math.ceil(slideData.bullets.length / 2);
      const leftItems = slideData.bullets.slice(0, mid);
      const rightItems = slideData.bullets.slice(mid);

      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.8,
        y: 1.95,
        w: 5.65,
        h: 4.45,
        fill: { color: colors.surface },
        rectRadius: 0.1,
      });
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 6.85,
        y: 1.95,
        w: 5.65,
        h: 4.45,
        fill: { color: colors.surface },
        rectRadius: 0.1,
      });

      slide.addText(
        leftItems.map((text) => ({
          text,
          options: { bullet: true, paraSpaceAfter: 14 },
        })),
        {
          x: 1.15,
          y: 2.3,
          w: 4.95,
          h: 3.8,
          fontFace: 'Calibri',
          fontSize: 17,
          color: colors.textSecondary,
          valign: 'top',
          lineSpacingMultiple: 1.2,
        },
      );

      slide.addText(
        rightItems.map((text) => ({
          text,
          options: { bullet: true, paraSpaceAfter: 14 },
        })),
        {
          x: 7.2,
          y: 2.3,
          w: 4.95,
          h: 3.8,
          fontFace: 'Calibri',
          fontSize: 17,
          color: colors.textSecondary,
          valign: 'top',
          lineSpacingMultiple: 1.2,
        },
      );
    } else {
      const items =
        slideData.bullets.length > 0
          ? slideData.bullets
          : ['Add supporting talking points for this slide.'];

      slide.addText(
        items.map((text) => ({
          text,
          options: { bullet: true, paraSpaceAfter: 16 },
        })),
        {
          x: 0.95,
          y: 1.95,
          w: 11.4,
          h: 4.6,
          fontFace: 'Calibri',
          fontSize: 19,
          color: colors.textSecondary,
          valign: 'top',
          lineSpacingMultiple: 1.25,
        },
      );
    }

    // Footer
    slide.addText(`${deck.deckTitle} · NEXO AI`, {
      x: 0.8,
      y: 6.9,
      w: 8.5,
      h: 0.35,
      fontFace: 'Calibri',
      fontSize: 10,
      color: colors.textSecondary,
    });
    slide.addText(`${index + 1} / ${totalSlides}`, {
      x: 11.0,
      y: 6.9,
      w: 1.5,
      h: 0.35,
      fontFace: 'Calibri',
      fontSize: 10,
      color: colors.textSecondary,
      align: 'right',
    });

    if (slideData.speakerNotes) {
      slide.addNotes(slideData.speakerNotes);
    }
  });

  const out = await pptx.write({ outputType: 'nodebuffer' });
  if (Buffer.isBuffer(out)) return out;
  if (out instanceof Uint8Array) return Buffer.from(out);
  return Buffer.from(out as ArrayBuffer);
}
