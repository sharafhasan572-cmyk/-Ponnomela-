import { GoogleGenAI, Type } from '@google/genai';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface CatalogSummaryItem {
  id: number;
  title_bn: string;
  title_en: string;
  category_slug: string;
  price: number;
  stock: number;
}

export async function runShoppingAssistant(
  query: string,
  language: 'bn' | 'en',
  catalog: CatalogSummaryItem[]
) {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const catalogContext = catalog
    .slice(0, 40)
    .map(
      (p) =>
        `ID:${p.id} | ${p.title_bn} (${p.title_en}) | Category:${p.category_slug} | ৳${p.price} | Stock:${p.stock}`
    )
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents: `Customer question: ${query}\n\nAvailable Ponnomela Catalog:\n${catalogContext}`,
    config: {
      systemInstruction:
        `You are the helpful Ponnomela (পণ্য মেলা) shopping concierge for Bangladesh customers. ` +
        `Reply concisely in ${language === 'bn' ? 'natural Bengali (with helpful English product terms if needed)' : 'clear English'}. ` +
        `Only recommend products that actually exist in the provided Ponnomela catalog. Never invent prices, phone numbers, or discounts. ` +
        `Return JSON with "reply" (string) and "recommendedProductIds" (array of matching product IDs).`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          recommendedProductIds: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
        },
        required: ['reply', 'recommendedProductIds'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as { reply: string; recommendedProductIds: number[] };
}

export async function generateProductCopy(brief: string, categoryName: string) {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Category: ${categoryName}\nProduct brief: ${brief}`,
    config: {
      systemInstruction:
        'You are a senior e-commerce copywriter for Ponnomela (পণ্য মেলা), a premium Bangladesh marketplace. ' +
        'Write authentic, concise, trustworthy Bengali and English product titles and descriptions suitable for Bangladeshi shoppers. ' +
        'Do not exaggerate or fabricate certifications.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title_bn: { type: Type.STRING },
          title_en: { type: Type.STRING },
          description_bn: { type: Type.STRING },
          description_en: { type: Type.STRING },
          brand: { type: Type.STRING },
        },
        required: ['title_bn', 'title_en', 'description_bn', 'description_en', 'brand'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as {
    title_bn: string;
    title_en: string;
    description_bn: string;
    description_en: string;
    brand: string;
  };
}

export async function generateStudioImage(params: {
  prompt: string;
  model: 'gemini-nano-banana-2.1' | 'gemini-3-pro-image-preview';
  aspectRatio: '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '9:16' | '16:9' | '21:9';
  imageSize: '1K' | '2K' | '4K';
}) {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const response = await ai.models.generateContent({
    model: params.model,
    contents: {
      parts: [
        {
          text: `Studio commercial product photography for Ponnomela Bangladesh marketplace: ${params.prompt}. Clean warm neutral backdrop, refined editorial lighting, crisp detail.`,
        },
      ],
    },
    config: {
      imageConfig: {
        aspectRatio: params.aspectRatio,
        imageSize: params.imageSize,
      },
    },
  });

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      return {
        base64: part.inlineData.data,
        mimeType: part.inlineData.mimeType ?? 'image/png',
      };
    }
  }

  throw new Error('No image was returned by the model.');
}
